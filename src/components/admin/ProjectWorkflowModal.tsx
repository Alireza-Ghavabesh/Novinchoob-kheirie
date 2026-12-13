import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Check,
  CheckCircle,
  Clock,
  ExternalLink,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
  XCircle,
  Edit3,
} from 'lucide-react';
import {
  Program,
  ProgramAttachment,
  ProgramLog,
  StaffUser,
} from '../../types';
import {
  PROJECT_STAGE_COLORS,
  ProjectStageDef,
  parseProjectStages,
} from '../../utils/programFormConfig';
import {
  formatBytesCompact,
  formatEntityRowSummary,
  getSubmittedFiles,
  parseSubmittedCustomFields,
} from '../../utils/publicFormConfig';
import {
  formatToman,
  numberToPersianWords,
  toPersianDigits,
} from '../../utils/persian';
import { api } from '../../services/api';
import { hasPermission, isProgramOwner } from '../../utils/permissions';
import { MediaGallery } from '../MediaGallery';
import { countByMediaKind, isGalleryMedia } from '../../utils/media';
import { ProjectStagesEditor } from './ProjectStagesEditor';

interface ProjectWorkflowModalProps {
  program: Program;
  defaultStages: ProjectStageDef[];
  maxFileSizeMB?: number;
  currentUser: StaffUser;
  canSubmitReport: boolean;
  canReviewReports: boolean;
  canEditStages: boolean;
  onClose: () => void;
  onProgramUpdated: (updated: Program) => void;
  /** Render embedded inside the page (accordion) instead of a full-screen modal. */
  inline?: boolean;
}

type TimelineFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'STAGE_CHANGE';

function parseLogAttachments(raw: ProgramLog['attachments']): ProgramAttachment[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((a) => a && a.fileUrl);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((a) => a && a.fileUrl) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export const ProjectWorkflowModal: React.FC<ProjectWorkflowModalProps> = ({
  program,
  defaultStages,
  maxFileSizeMB = 5,
  currentUser,
  canSubmitReport,
  canReviewReports,
  canEditStages,
  onClose,
  onProgramUpdated,
  inline = false,
}) => {
  const stages = useMemo(
    () => parseProjectStages(program.pipelineStages, defaultStages),
    [program.pipelineStages, defaultStages]
  );

  const canEditOwnPendingReport = useMemo(() => {
    if (hasPermission(currentUser, 'reviewProgramReports')) return false; // مدیر از دکمه‌های بررسی استفاده می‌کند
    if (!hasPermission(currentUser, 'editOwnReportUntilApproved')) return false;
    if (!isProgramOwner(program, currentUser)) return false;
    return true;
  }, [currentUser, program]);

  const currentStageIndex = Math.max(
    0,
    stages.findIndex((s) => s.id === program.pipelineStage)
  );
  const currentStage = stages[currentStageIndex] || stages[0];
  const currentPalette =
    PROJECT_STAGE_COLORS[currentStage?.color || 'emerald'] || PROJECT_STAGE_COLORS.emerald;

  // Stage transition states (Manager)
  const [pendingTargetStage, setPendingTargetStage] = useState<ProjectStageDef | null>(null);
  const [stageNote, setStageNote] = useState('');
  const [stageBudget, setStageBudget] = useState<number>(
    program.approvedBudget || program.requestedBudget || 0
  );
  const [stageProgress, setStageProgress] = useState<number>(program.progressPercent || 0);
  const [changingStage, setChangingStage] = useState(false);

  // Inline stage editor toggle
  const [editingStagesOpen, setEditingStagesOpen] = useState(false);
  const [draftStages, setDraftStages] = useState<ProjectStageDef[]>(stages);
  const [savingStages, setSavingStages] = useState(false);

  // Executor report submission form
  const [reportNote, setReportNote] = useState('');
  // ویرایش گزارش شخصی تا قبل از تایید مدیر
  const [editingLogId, setEditingLogId] = useState<number | null>(null);
  const [editNote, setEditNote] = useState('');
  const [editProgress, setEditProgress] = useState('');
  const [savingEditLogId, setSavingEditLogId] = useState<number | null>(null);
  const [includeProgress, setIncludeProgress] = useState(false);
  const [reportProgress, setReportProgress] = useState<number>(program.progressPercent || 0);
  const [attachments, setAttachments] = useState<ProgramAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [autoApproveReport, setAutoApproveReport] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);

  // Manager per-log review states
  const [reviewingLogId, setReviewingLogId] = useState<number | null>(null);
  const [reviewNotesByLogId, setReviewNotesByLogId] = useState<Record<number, string>>({});
  const [savingReviewId, setSavingReviewId] = useState<number | null>(null);

  // Timeline filters & order
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('ALL');
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    setStageBudget(program.approvedBudget || program.requestedBudget || 0);
    setStageProgress(program.progressPercent || 0);
    setReportProgress(program.progressPercent || 0);
    setDraftStages(parseProjectStages(program.pipelineStages, defaultStages));
  }, [program, defaultStages]);

  const showSuccessBanner = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(''), 3500);
  };

  // Upload multiple documentation files
  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setActionError('');
    const maxBytes = Math.max(1, maxFileSizeMB) * 1024 * 1024;
    for (const f of files) {
      if (f.size > maxBytes) {
        setActionError(
          `حجم فایل «${f.name}» از سقف مجاز (${toPersianDigits(maxFileSizeMB)} مگابایت) بیشتر است.`
        );
        return;
      }
    }

    setUploadingFiles(true);
    try {
      const uploaded: ProgramAttachment[] = [];
      for (const file of files) {
        const res = await api.uploadFile(file, { source: 'program_report' });
        uploaded.push({
          fileUrl: res.url,
          fileName: res.name || file.name,
          fileSize: res.size || file.size,
          mimeType: res.mimeType || file.type,
        });
      }
      setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err: any) {
      setActionError(err?.message || 'خطا در بارگذاری فایل مستندات');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    if (!reportNote.trim()) {
      setActionError('لطفاً شرح گزارش پیشرفت و اقدامات انجام‌شده را وارد نمایید.');
      return;
    }

    setSubmittingReport(true);
    try {
      const res = await api.addProgramReport(program.id, {
        note: reportNote.trim(),
        progressPercent: includeProgress ? reportProgress : null,
        attachments,
        autoApprove: canReviewReports ? autoApproveReport : false,
      });
      if (res?.program) {
        onProgramUpdated(res.program);
      }
      setReportNote('');
      setAttachments([]);
      setIncludeProgress(false);
      setAutoApproveReport(false);
      showSuccessBanner(
        canReviewReports && autoApproveReport
          ? 'گزارش شما در زنجیره پروژه ثبت و تایید شد.'
          : 'گزارش و مستندات با موفقیت در زنجیره پروژه ثبت و جهت بررسی مدیر ارسال شد.'
      );
    } catch (err: any) {
      setActionError(err?.message || 'خطا در ثبت گزارش روند پیشرفت');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleStartEditLog = (log: ProgramLog) => {
    setActionError('');
    setEditingLogId(log.id);
    setEditNote(log.note || '');
    setEditProgress(
      log.progressPercent === undefined || log.progressPercent === null
        ? ''
        : String(log.progressPercent)
    );
  };

  const handleSaveEditLog = async (log: ProgramLog) => {
    if (!editNote.trim()) {
      setActionError('متن گزارش نمی‌تواند خالی باشد.');
      return;
    }
    setActionError('');
    setSavingEditLogId(log.id);
    try {
      const res = await api.editProgramLog(program.id, log.id, {
        note: editNote.trim(),
        progressPercent: editProgress === '' ? null : Number(editProgress),
      });
      if (res?.program) {
        onProgramUpdated(res.program);
      }
      setEditingLogId(null);
      showSuccessBanner('گزارش شما ویرایش شد و مجدداً در انتظار بررسی مدیر قرار گرفت.');
    } catch (err: any) {
      setActionError(err?.message || 'خطا در ویرایش گزارش');
    } finally {
      setSavingEditLogId(null);
    }
  };

  const handleReviewLog = async (
    log: ProgramLog,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    setActionError('');
    setSavingReviewId(log.id);
    try {
      const reviewNote = (reviewNotesByLogId[log.id] || '').trim();
      const res = await api.reviewProgramReport(program.id, log.id, {
        reviewStatus: decision,
        reviewNote: reviewNote || undefined,
      });
      if (res?.program) {
        onProgramUpdated(res.program);
      }
      setReviewingLogId(null);
      showSuccessBanner(
        decision === 'APPROVED'
          ? `گزارش شماره ${toPersianDigits(log.seqNumber || log.id)} تایید شد.`
          : `گزارش شماره ${toPersianDigits(log.seqNumber || log.id)} نیازمند اصلاح علامت‌گذاری شد.`
      );
    } catch (err: any) {
      setActionError(err?.message || 'خطا در ثبت نظر مدیر روی گزارش');
    } finally {
      setSavingReviewId(null);
    }
  };

  const handleConfirmStageChange = async () => {
    if (!pendingTargetStage) return;
    setActionError('');
    setChangingStage(true);
    try {
      const updated = await api.changeProgramStage(program.id, {
        stageId: pendingTargetStage.id,
        note: stageNote.trim() || undefined,
        approvedBudget: stageBudget,
        progressPercent: stageProgress,
      });
      onProgramUpdated(updated);
      showSuccessBanner(
        `وضعیت پروژه با موفقیت به «${pendingTargetStage.title}» تغییر یافت و در زنجیره ثبت شد.`
      );
      setPendingTargetStage(null);
      setStageNote('');
    } catch (err: any) {
      setActionError(err?.message || 'خطا در تغییر استیت پروژه');
    } finally {
      setChangingStage(false);
    }
  };

  const handleSaveInlineStages = async () => {
    const cleanStages = draftStages.filter((s) => s.title.trim());
    if (cleanStages.length === 0) {
      setActionError('حداقل یک استیت با عنوان معتبر باید وجود داشته باشد.');
      return;
    }
    setActionError('');
    setSavingStages(true);
    try {
      const currentStillExists = cleanStages.some((s) => s.id === program.pipelineStage);
      const updated = await api.updateProgram(program.id, {
        pipelineStages: JSON.stringify(cleanStages),
        ...(currentStillExists ? {} : { pipelineStage: cleanStages[0].id }),
      });
      onProgramUpdated(updated);
      setEditingStagesOpen(false);
      showSuccessBanner('استیت‌های این پروژه با موفقیت به‌روزرسانی شد.');
    } catch (err: any) {
      setActionError(err?.message || 'خطا در ذخیره استیت‌های پروژه');
    } finally {
      setSavingStages(false);
    }
  };

  const allLogs = useMemo(() => {
    const list = Array.isArray(program.logs) ? [...program.logs] : [];
    list.sort((a, b) => {
      const sDiff = (Number(a.seqNumber) || 0) - (Number(b.seqNumber) || 0);
      if (sDiff !== 0) return sDiff;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    });
    return list;
  }, [program.logs]);

  const mediaTotals = useMemo(() => {
    const all: ProgramAttachment[] = [];
    for (const log of allLogs) {
      for (const att of parseLogAttachments(log.attachments)) all.push(att);
    }
    return countByMediaKind(all);
  }, [allLogs]);

  const pendingReportsCount = useMemo(
    () =>
      allLogs.filter(
        (l) => l.entryType !== 'STAGE_CHANGE' && (l.reviewStatus || 'APPROVED') === 'PENDING'
      ).length,
    [allLogs]
  );

  const displayedLogs = useMemo(() => {
    const filtered = allLogs.filter((l) => {
      if (timelineFilter === 'ALL') return true;
      if (timelineFilter === 'STAGE_CHANGE') return l.entryType === 'STAGE_CHANGE';
      const st = l.reviewStatus || 'APPROVED';
      return l.entryType !== 'STAGE_CHANGE' && st === timelineFilter;
    });
    return sortAsc ? filtered : [...filtered].reverse();
  }, [allLogs, timelineFilter, sortAsc]);

  const customItems = useMemo(
    () => parseSubmittedCustomFields(program.customFields),
    [program.customFields]
  );

  const panel = (
    <div
      className={
        inline
          ? 'bg-white rounded-2xl border border-slate-200 shadow-sm w-full flex flex-col overflow-hidden'
          : 'bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden'
      }
    >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 bg-gradient-to-l from-emerald-50/70 via-white to-white flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {program.cat && (
                <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100/80 px-2.5 py-0.5 rounded-full">
                  {program.cat}
                </span>
              )}
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${currentPalette.badge}`}
              >
                <span className={`w-2 h-2 rounded-full ${currentPalette.dot}`} />
                <span>وضعیت فعلی: {currentStage?.title}</span>
              </span>
              {pendingReportsCount > 0 && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                  {toPersianDigits(pendingReportsCount)} گزارش در انتظار تایید مدیر
                </span>
              )}
            </div>
            <h3
              className={`font-black text-slate-900 leading-snug truncate ${
                inline ? 'text-xs sm:text-sm text-slate-600 font-bold' : 'text-base sm:text-lg'
              }`}
            >
              {inline ? (
                <span className="inline-flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-emerald-600" />
                  پرونده، روند اجرا و زنجیره گزارشات
                </span>
              ) : (
                <>پرونده و زنجیره روند پروژه: {program.title}</>
              )}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition cursor-pointer shrink-0"
            title={inline ? 'جمع کردن این ردیف' : 'بستن پنجره'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body (scrolls internally in modal mode, flows in inline mode) */}
        <div
          className={
            inline
              ? 'p-4 sm:p-5 space-y-5'
              : 'flex-1 overflow-y-auto p-5 sm:p-6 space-y-6'
          }
        >
          {actionSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {actionError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          {/* 1. Overview Metrics + State Journey Map */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <span className="text-[10px] text-slate-500 block mb-0.5">پیشرفت فیزیکی:</span>
                <span className="font-black text-sm text-emerald-700">
                  {toPersianDigits(program.progressPercent || 0)}٪
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <span className="text-[10px] text-slate-500 block mb-0.5">بودجه برآوردی اولیه:</span>
                <span className="font-bold text-slate-800">
                  {program.requestedBudget > 0 ? `${formatToman(program.requestedBudget)} تومان` : '—'}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <span className="text-[10px] text-slate-500 block mb-0.5">بودجه مصوب / تأمین‌شده:</span>
                <span className="font-black text-emerald-800">
                  {program.approvedBudget > 0 ? `${formatToman(program.approvedBudget)} تومان` : 'در انتظار'}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                <span className="text-[10px] text-slate-500 block mb-0.5">طول زنجیره گزارشات:</span>
                <span className="font-bold text-slate-800">
                  {toPersianDigits(allLogs.length)} رویداد و گزارش
                </span>
              </div>
            </div>

            {mediaTotals.media > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white/80 border border-slate-200/80 rounded-xl px-3 py-2">
                <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                  آرشیو رسانه‌ای مستندات پروژه:
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  {mediaTotals.images > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800">
                      {toPersianDigits(mediaTotals.images)} تصویر
                    </span>
                  )}
                  {mediaTotals.videos > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-violet-800">
                      {toPersianDigits(mediaTotals.videos)} ویدیو
                    </span>
                  )}
                  {mediaTotals.documents > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700">
                      {toPersianDigits(mediaTotals.documents)} سند
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Visual Horizontal State Journey */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-emerald-600" />
                  <span>نقشه وضعیت و استیت‌های پروژه (از ابتدا تا وضعیت فعلی):</span>
                </span>
                {canEditStages && (
                  <button
                    type="button"
                    onClick={() => setEditingStagesOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{editingStagesOpen ? 'بستن ویرایشگر استیت‌ها' : 'ویرایش استیت‌های این پروژه'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {stages.map((st, idx) => {
                  const palette = PROJECT_STAGE_COLORS[st.color] || PROJECT_STAGE_COLORS.emerald;
                  const isActive = st.id === currentStage?.id;
                  const isPassed = idx < currentStageIndex;
                  return (
                    <React.Fragment key={st.id}>
                      <div
                        className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1.5 transition ${
                          isActive
                            ? `${palette.activeBtn} font-black`
                            : isPassed
                            ? `${palette.stepDone}`
                            : 'bg-white border-slate-200 text-slate-400'
                        }`}
                      >
                        {isPassed ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isActive ? 'bg-white' : palette.dot
                            }`}
                          />
                        )}
                        <span>
                          {toPersianDigits(idx + 1)}. {st.title}
                        </span>
                      </div>
                      {idx < stages.length - 1 && (
                        <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              {editingStagesOpen && canEditStages && (
                <div className="pt-2 space-y-2.5">
                  <ProjectStagesEditor
                    stages={draftStages}
                    onChange={setDraftStages}
                    compact
                    title="ویرایش استیت‌های اختصاصی این پروژه"
                    subtitle="نام، رنگ یا ترتیب مراحل این پروژه را تغییر دهید یا استیت جدید اضافه کنید."
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftStages(stages);
                        setEditingStagesOpen(false);
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      disabled={savingStages}
                      onClick={handleSaveInlineStages}
                      className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingStages ? 'در حال ذخیره...' : 'ذخیره استیت‌های پروژه'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 2. Manager Stage Decision Bar */}
          {canReviewReports ? (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0" />
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-indigo-950">
                      تصمیم‌گیری مدیر و تغییر استیت پروژه
                    </h4>
                    <p className="text-[11px] text-indigo-800/80">
                      پس از بررسی و تایید گزارشات مجری، هر زمان که صلاح دانستید روی دکمه استیت مورد نظر (مانند «تأمین بودجه» یا مرحله بعدی) کلیک کنید تا در زنجیره ثبت شود.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {stages.map((st, idx) => {
                  const palette = PROJECT_STAGE_COLORS[st.color] || PROJECT_STAGE_COLORS.emerald;
                  const isCurrent = st.id === currentStage?.id;
                  const isSelectedTarget = pendingTargetStage?.id === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        if (isSelectedTarget) {
                          setPendingTargetStage(null);
                        } else {
                          setPendingTargetStage(st);
                          setStageNote('');
                        }
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                        isSelectedTarget
                          ? 'ring-2 ring-indigo-500 border-indigo-600 bg-indigo-600 text-white shadow-sm'
                          : isCurrent
                          ? `${palette.badge} ring-1 ring-slate-400`
                          : 'bg-white border-slate-300 text-slate-700 hover:border-indigo-400 hover:bg-indigo-50'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isSelectedTarget ? 'bg-white' : palette.dot
                        }`}
                      />
                      <span>
                        {toPersianDigits(idx + 1)}. {st.title}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] opacity-80">(وضعیت فعلی)</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {pendingTargetStage && (
                <div className="bg-white rounded-2xl border border-indigo-200 p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-indigo-600" />
                      <span>
                        تغییر وضعیت از «{currentStage?.title}» به «{pendingTargetStage.title}»
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingTargetStage(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        بودجه مصوب / تأمین‌شده (تومان)
                      </label>
                      <input
                        type="number"
                        step={500000}
                        min={0}
                        value={stageBudget}
                        onChange={(e) => setStageBudget(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {stageBudget > 0 && (
                        <p className="text-[10px] text-emerald-700 mt-1">
                          {numberToPersianWords(stageBudget)}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex justify-between font-semibold text-slate-700 mb-1">
                        <span>درصد پیشرفت فیزیکی جدید:</span>
                        <span className="text-indigo-700 font-mono font-bold">
                          {toPersianDigits(stageProgress)}٪
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={stageProgress}
                        onChange={(e) => setStageProgress(Number(e.target.value))}
                        className="w-full accent-indigo-600 mt-2"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      یادداشت یا دستور مدیر برای این مرحله (اختیاری)
                    </label>
                    <textarea
                      rows={2}
                      value={stageNote}
                      onChange={(e) => setStageNote(e.target.value)}
                      placeholder={`مثال: با توجه به گزارشات تاییدشده مجری، پروژه وارد فاز «${pendingTargetStage.title}» شد...`}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingTargetStage(null)}
                      className="px-3.5 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      disabled={changingStage}
                      onClick={handleConfirmStageChange}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow transition cursor-pointer disabled:opacity-50"
                    >
                      {changingStage
                        ? 'در حال ثبت انتقال...'
                        : `تأیید و انتقال به «${pendingTargetStage.title}»`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                تغییر استیت پروژه (مانند امکان‌سنجی، تأمین بودجه و...) و تایید گزارشات صرفاً بر عهده مدیر پروژه است.
              </span>
            </div>
          )}

          {/* 3. Custom Fields Summary (collapsible look) */}
          {customItems.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <span className="text-xs font-bold text-slate-800 block">
                اطلاعات فیلدهای سفارشی پروژه:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {customItems.map((item, idx) => {
                  const files = item.type === 'file' ? getSubmittedFiles(item) : [];
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      className={`bg-white p-2.5 rounded-xl border border-slate-200 ${
                        item.type === 'textarea' || item.type === 'entity_list' || item.type === 'file'
                          ? 'sm:col-span-2'
                          : ''
                      }`}
                    >
                      <span className="text-[11px] text-slate-500 block mb-0.5">
                        {item.label}:
                      </span>
                      {item.type === 'file' && files.length > 0 ? (
                        <div className="space-y-1.5 mt-1">
                          {files.map((f, fIdx) => (
                            <div
                              key={`${f.fileUrl}-${fIdx}`}
                              className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-lg"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span className="font-bold text-slate-800 truncate">
                                  {f.fileName || 'فایل پیوست'}
                                </span>
                                {f.fileSize ? (
                                  <span className="text-[10px] text-slate-400 shrink-0">
                                    ({formatBytesCompact(f.fileSize)})
                                  </span>
                                ) : null}
                              </div>
                              <a
                                href={f.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-bold shrink-0"
                              >
                                <span>مشاهده</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          ))}
                        </div>
                      ) : item.type === 'entity_list' && Array.isArray(item.items) ? (
                        <div className="space-y-1">
                          {item.items.map((r, rIdx) => (
                            <p
                              key={rIdx}
                              className="text-slate-800 bg-slate-50 px-2 py-1 rounded-lg text-[11px]"
                            >
                              {formatEntityRowSummary(r, rIdx)}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="font-semibold text-slate-800 whitespace-pre-wrap">
                          {item.value || '—'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Executor / Staff Progress Report Submission Box */}
          {canSubmitReport && (
            <form
              onSubmit={handleSubmitReport}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4 text-emerald-700 shrink-0" />
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-slate-900">
                      ثبت گزارش روند کار و مستندات جدید (در استیت «{currentStage?.title}»)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      شماره ترتیب، تاریخ و ساعت شمسی و نام شما ({currentUser.name}) به‌صورت خودکار در زنجیره ثبت می‌شود.
                    </p>
                  </div>
                </div>
              </div>

              <textarea
                rows={3}
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                placeholder="شرح کامل اقدامات انجام‌شده، نتیجه بازدید یا مستندسازی پیشرفت پروژه را بنویسید..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs outline-none focus:ring-2 focus:ring-emerald-500 leading-relaxed"
              />

              {/* Optional Progress Update + Multi-file Attachments */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold cursor-pointer transition w-fit">
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>
                      {uploadingFiles
                        ? 'در حال بارگذاری مستندات...'
                        : `پیوست تصویر، ویدیو و مستندات (حداکثر ${toPersianDigits(maxFileSizeMB)} مگابایت)`}
                    </span>
                    <input
                      type="file"
                      multiple
                      disabled={uploadingFiles}
                      onChange={handleFilesSelected}
                      className="hidden"
                    />
                  </label>
                  {attachments.length === 0 && (
                    <span className="text-[10px] text-slate-500">
                      عکس و فیلم‌های پیشرفت پروژه را انتخاب کنید؛ پس از ثبت، در گالری اسلایدری گزارش نمایش داده می‌شوند.
                    </span>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeProgress}
                    onChange={(e) => setIncludeProgress(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>اعلام درصد پیشرفت فیزیکی با این گزارش</span>
                </label>
              </div>

              {includeProgress && (
                <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
                  <div className="flex justify-between text-xs font-bold text-slate-700">
                    <span>درصد پیشرفت اعلامی:</span>
                    <span className="text-emerald-700 font-mono">
                      {toPersianDigits(reportProgress)}٪
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={reportProgress}
                    onChange={(e) => setReportProgress(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
              )}

              {/* Attachment preview: rich slider gallery + removable list */}
              {attachments.length > 0 && (
                <div className="bg-white rounded-2xl border border-emerald-200 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-emerald-600" />
                      پیش‌نمایش مستندات آماده پیوست ({toPersianDigits(attachments.length)} فایل)
                    </span>
                    <span className="text-[10px] text-slate-500">
                      با کلیک روی هر تصویر / ویدیو در گالری بزرگ و اسلایدی مرور کنید
                    </span>
                  </div>
                  <MediaGallery items={attachments} compact />
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                    {attachments.map((att, idx) => (
                      <div
                        key={`${att.fileUrl}-${idx}`}
                        className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg text-[11px]"
                      >
                        {isGalleryMedia(att) ? (
                          <ImageIcon className="w-3 h-3 text-emerald-600 shrink-0" />
                        ) : (
                          <FileText className="w-3 h-3 text-slate-500 shrink-0" />
                        )}
                        <span className="font-semibold text-slate-800 max-w-[150px] truncate">
                          {att.fileName}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAttachments((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          title="حذف فایل از پیوست"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/60">
                {canReviewReports ? (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoApproveReport}
                      onChange={(e) => setAutoApproveReport(e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <span>تأیید خودکار گزارش همزمان با ثبت (به عنوان مدیر)</span>
                  </label>
                ) : (
                  <span className="text-[11px] text-amber-800 font-medium">
                    پس از ثبت، وضعیت این گزارش «در انتظار بررسی و تایید مدیر» خواهد بود.
                  </span>
                )}

                <button
                  type="submit"
                  disabled={submittingReport || uploadingFiles || !reportNote.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow transition cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {submittingReport
                      ? 'در حال ثبت گزارش...'
                      : canReviewReports
                      ? 'ثبت گزارش در زنجیره پروژه'
                      : 'ارسال گزارش و مستندات جهت تایید مدیر'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* 5. Chained Audit Timeline */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h4 className="font-black text-sm text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-600" />
                  <span>زنجیره زمانی گزارشات، مستندات و تغییر استیت‌ها ({toPersianDigits(allLogs.length)})</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  سیر کامل پیشرفت پروژه از لحظه تعریف تا وضعیت فعلی با شماره ترتیب، تاریخ و ساعت دقیق
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSortAsc((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer self-start sm:self-center"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                <span>{sortAsc ? 'ترتیب: از ابتدا (#۱ تا آخر)' : 'ترتیب: جدیدترین در بالا'}</span>
              </button>
            </div>

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'ALL', label: `همه (${toPersianDigits(allLogs.length)})` },
                  {
                    id: 'PENDING',
                    label: `منتظر تایید مدیر (${toPersianDigits(pendingReportsCount)})`,
                  },
                  { id: 'APPROVED', label: 'گزارش‌های تاییدشده' },
                  { id: 'REJECTED', label: 'نیازمند اصلاح / رد' },
                  { id: 'STAGE_CHANGE', label: 'فقط تغییرات استیت' },
                ] as Array<{ id: TimelineFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTimelineFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                    timelineFilter === tab.id
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {displayedLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                موردی در این فیلد برای نمایش در زنجیره وجود ندارد.
              </div>
            ) : (
              <div className="relative space-y-4 pr-4 sm:pr-5">
                {/* Vertical Chain Connector Line */}
                <div className="absolute top-3 bottom-3 right-3 sm:right-3.5 w-0.5 bg-slate-200" />

                {displayedLogs.map((log, idx) => {
                  const seqNum = log.seqNumber || idx + 1;
                  const isStageChange = log.entryType === 'STAGE_CHANGE';
                  const reviewStatus = log.reviewStatus || (isStageChange ? 'APPROVED' : 'APPROVED');
                  const logAttachments = parseLogAttachments(log.attachments);
                  const isReviewingThis = reviewingLogId === log.id;

                  return (
                    <div key={log.id} className="relative pr-6 sm:pr-7">
                      {/* Numbered Chain Node */}
                      <div
                        className={`absolute right-0 top-2 w-7 h-7 sm:w-8 sm:h-8 -translate-x-1/2 rounded-full flex items-center justify-center text-[11px] font-black border-2 shadow-xs z-10 ${
                          isStageChange
                            ? 'bg-indigo-600 text-white border-indigo-200'
                            : reviewStatus === 'PENDING'
                            ? 'bg-amber-500 text-white border-amber-200'
                            : reviewStatus === 'REJECTED'
                            ? 'bg-rose-600 text-white border-rose-200'
                            : 'bg-emerald-600 text-white border-emerald-200'
                        }`}
                      >
                        {toPersianDigits(seqNum)}
                      </div>

                      {/* Chain Card */}
                      <div
                        className={`rounded-2xl border p-4 space-y-2.5 transition ${
                          isStageChange
                            ? 'bg-indigo-50/40 border-indigo-200'
                            : reviewStatus === 'PENDING'
                            ? 'bg-amber-50/30 border-amber-200'
                            : reviewStatus === 'REJECTED'
                            ? 'bg-rose-50/30 border-rose-200'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        {/* Top Meta Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold border ${
                                isStageChange
                                  ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                                  : 'bg-slate-100 text-slate-800 border-slate-300'
                              }`}
                            >
                              {isStageChange ? 'تغییر استیت پروژه' : 'گزارش روند کار'}
                            </span>

                            {isStageChange && log.toStageTitle ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-900 font-bold">
                                {log.stageTitle && log.stageId !== log.toStageId ? (
                                  <>
                                    <span className="text-slate-500">{log.stageTitle}</span>
                                    <ArrowLeft className="w-3 h-3 text-indigo-600" />
                                    <span>{log.toStageTitle}</span>
                                  </>
                                ) : (
                                  <span>استیت: {log.toStageTitle}</span>
                                )}
                              </span>
                            ) : (
                              log.stageTitle && (
                                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 font-semibold">
                                  در مرحله: {log.stageTitle}
                                </span>
                              )
                            )}

                            {typeof log.progressPercent === 'number' && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                                پیشرفت: {toPersianDigits(log.progressPercent)}٪
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-slate-500 font-mono text-[11px]">
                            <span>{toPersianDigits(log.date)}</span>
                            {log.time && (
                              <>
                                <span>•</span>
                                <span className="font-bold text-slate-700">
                                  ساعت {toPersianDigits(log.time)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Author */}
                        {log.authorName && (
                          <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>
                              ثبت‌کننده:{' '}
                              <strong className="text-slate-800">{log.authorName}</strong>
                              {log.authorRole ? ` (${log.authorRole})` : ''}
                            </span>
                          </div>
                        )}

                        {/* Note Content — editable by the author while still pending */}
                        {editingLogId === log.id ? (
                          <div className="bg-white border border-amber-300 rounded-xl p-3 space-y-2">
                            <div className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>ویرایش گزارش (تا قبل از تایید مدیر)</span>
                            </div>
                            <textarea
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              rows={4}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-amber-500"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="text-[11px] text-slate-600 font-semibold">
                                درصد پیشرفت:
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={editProgress}
                                onChange={(e) => setEditProgress(e.target.value)}
                                className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <div className="flex-1" />
                              <button
                                type="button"
                                onClick={() => setEditingLogId(null)}
                                className="px-2.5 py-1 text-[11px] text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                              >
                                انصراف
                              </button>
                              <button
                                type="button"
                                disabled={savingEditLogId === log.id}
                                onClick={() => handleSaveEditLog(log)}
                                className="inline-flex items-center gap-1 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{savingEditLogId === log.id ? 'در حال ذخیره...' : 'ذخیره ویرایش'}</span>
                              </button>
                            </div>
                            <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                              پس از ذخیره، این گزارش مجدداً در وضعیت «در انتظار بررسی مدیر» قرار می‌گیرد.
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-white/80 p-3 rounded-xl border border-slate-200/70">
                            {log.note}
                          </p>
                        )}

                        {/* Attachments: rich slider gallery (images / videos) + document chips */}
                        {logAttachments.length > 0 && (
                          <div className="rounded-2xl bg-slate-50/70 border border-slate-200/80 p-2.5 sm:p-3">
                            <MediaGallery
                              items={logAttachments}
                              caption={`گزارش شماره ${toPersianDigits(seqNum)} — ${log.date}${
                                log.authorName ? ` — ${log.authorName}` : ''
                              }`}
                            />
                          </div>
                        )}

                        {/* Review Status & Inline Manager Actions */}
                        {!isStageChange && (
                          <div className="pt-1.5 border-t border-slate-200/70 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {reviewStatus === 'PENDING' ? (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-100/80 px-2.5 py-1 rounded-lg border border-amber-300">
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>در انتظار بررسی و تایید مدیر</span>
                                </span>
                              ) : reviewStatus === 'APPROVED' ? (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-100/70 px-2.5 py-1 rounded-lg border border-emerald-200">
                                  <CheckCircle className="w-3.5 h-3.5" />
                                  <span>
                                    تایید شده
                                    {log.reviewedBy ? ` توسط ${log.reviewedBy}` : ''}
                                    {log.reviewedAt ? ` (${toPersianDigits(log.reviewedAt)})` : ''}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-800 bg-rose-100/70 px-2.5 py-1 rounded-lg border border-rose-200">
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>
                                    نیازمند اصلاح / رد شده
                                    {log.reviewedBy ? ` توسط ${log.reviewedBy}` : ''}
                                    {log.reviewedAt ? ` (${toPersianDigits(log.reviewedAt)})` : ''}
                                  </span>
                                </span>
                              )}

                              {canEditOwnPendingReport &&
                                reviewStatus === 'PENDING' &&
                                !isStageChange &&
                                editingLogId !== log.id && (
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditLog(log)}
                                    className="inline-flex items-center gap-1 px-3 py-1 bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 text-[11px] font-bold rounded-lg transition cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>ویرایش گزارش من</span>
                                  </button>
                                )}

                              {canReviewReports && reviewStatus === 'PENDING' && !isReviewingThis && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={savingReviewId === log.id}
                                    onClick={() => handleReviewLog(log, 'APPROVED')}
                                    className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition cursor-pointer disabled:opacity-50"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>تایید گزارش</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingReviewId === log.id}
                                    onClick={() => setReviewingLogId(log.id)}
                                    className="inline-flex items-center gap-1 px-3 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 text-[11px] font-bold rounded-lg transition cursor-pointer disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>بررسی با یادداشت / رد</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {log.reviewNote && (
                              <p className="text-[11px] text-slate-700 bg-slate-100/80 px-2.5 py-1.5 rounded-lg">
                                <strong>نظر مدیر:</strong> {log.reviewNote}
                              </p>
                            )}

                            {canReviewReports && isReviewingThis && (
                              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                                <input
                                  type="text"
                                  value={reviewNotesByLogId[log.id] || ''}
                                  onChange={(e) =>
                                    setReviewNotesByLogId((prev) => ({
                                      ...prev,
                                      [log.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="یادداشت یا توضیح مدیر درباره این گزارش (مثلاً نواقص یا تذکر اجرایی)..."
                                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setReviewingLogId(null)}
                                    className="px-2.5 py-1 text-[11px] text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                                  >
                                    انصراف
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingReviewId === log.id}
                                    onClick={() => handleReviewLog(log, 'REJECTED')}
                                    className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold rounded-lg cursor-pointer disabled:opacity-50"
                                  >
                                    رد و درخواست اصلاح
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingReviewId === log.id}
                                    onClick={() => handleReviewLog(log, 'APPROVED')}
                                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg cursor-pointer disabled:opacity-50"
                                  >
                                    تایید گزارش با یادداشت
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
    </div>
  );

  if (inline) return panel;

  return createPortal(
    <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      {panel}
    </div>,
    document.body
  );
};
