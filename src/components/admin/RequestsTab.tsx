import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AppConfig,
  BeneficiaryRequest,
  Category,
  CustomForm,
  SmsTemplate,
  StaffUser,
} from '../../types';
import {
  formatToman,
  numberToPersianWords,
  toPersianDigits,
  getTodayShamsi,
} from '../../utils/persian';
import {
  EntityDefinition,
  formatBytesCompact,
  formatEntityRowSummary,
  getSubmittedFiles,
  parsePublicFormSchema,
  parseSubmittedCustomFields,
} from '../../utils/publicFormConfig';
import {
  DynamicFieldRenderer,
  DynamicFormValuesMap,
  validateAndExtractCustomFields,
} from '../DynamicFieldRenderer';
import {
  Search,
  Plus,
  CheckCircle,
  AlertTriangle,
  XCircle,
  RotateCcw,
  Printer,
  Trash2,
  Eye,
  FileSpreadsheet,
  Calendar,
  Phone,
  User,
  Home,
  Users,
  CreditCard,
  Building,
  ExternalLink,
  Bell,
  MessageSquare,
  Smartphone,
  Send,
  ClipboardList,
  FileText,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../services/api';
import { hasPermission, renderSmsTemplatePreview } from '../../utils/permissions';
import { CustomFormApplicantsPanel } from './CustomFormApplicantsPanel';

interface RequestsTabProps {
  requests: BeneficiaryRequest[];
  needCategories: Category[];
  currentUser: StaffUser;
  config?: AppConfig | null;
  entities?: EntityDefinition[];
  onRefresh: () => void;
}

export const RequestsTab: React.FC<RequestsTabProps> = ({
  requests,
  needCategories,
  currentUser,
  config,
  entities = [],
  onRefresh,
}) => {
  const formSchema = useMemo(
    () => parsePublicFormSchema(config?.publicFormConfig),
    [config?.publicFormConfig]
  );

  // Form Switcher State ('PUBLIC' or customForm.id)
  const [activeFormId, setActiveFormId] = useState<string>('PUBLIC');
  const [customForms, setCustomForms] = useState<CustomForm[]>([]);
  const [loadingForms, setLoadingForms] = useState<boolean>(false);
  const [smsTemplates, setSmsTemplates] = useState<SmsTemplate[]>([]);

  const activeSmsTemplates = useMemo(
    () => smsTemplates.filter((t) => t.isActive),
    [smsTemplates]
  );

  const loadFormsAndTemplates = useCallback(async () => {
    setLoadingForms(true);
    try {
      const [formsRes, tplRes] = await Promise.all([
        api.getForms().catch(() => [] as CustomForm[]),
        api.getSmsTemplates(false).catch(() => [] as SmsTemplate[]),
      ]);
      setCustomForms(formsRes);
      setSmsTemplates(tplRes);
    } finally {
      setLoadingForms(false);
    }
  }, []);

  useEffect(() => {
    loadFormsAndTemplates();
  }, [loadFormsAndTemplates]);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [catFilter, setCatFilter] = useState('ALL');

  // Approval Modal State
  const [approveModalReq, setApproveModalReq] = useState<BeneficiaryRequest | null>(null);
  const [approvedAmountInput, setApprovedAmountInput] = useState<number>(0);
  const [approveNote, setApproveNote] = useState('');
  const [approveSubmitting, setApproveSubmitting] = useState(false);

  // Needs Info Modal State
  const [needsInfoReq, setNeedsInfoReq] = useState<BeneficiaryRequest | null>(null);
  const [needsInfoNote, setNeedsInfoNote] = useState('');
  const [needsInfoSendInApp, setNeedsInfoSendInApp] = useState(true);
  const [needsInfoSendSms, setNeedsInfoSendSms] = useState(false);
  const [needsInfoSmsTemplateId, setNeedsInfoSmsTemplateId] = useState<number | null>(null);
  const [needsInfoSendPush, setNeedsInfoSendPush] = useState(true);
  const [needsInfoError, setNeedsInfoError] = useState('');
  const [needsInfoSubmitting, setNeedsInfoSubmitting] = useState(false);

  // Direct Notify Modal State (Bell + Approved SMS Template + Push)
  const [notifyReq, setNotifyReq] = useState<BeneficiaryRequest | null>(null);
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyMessage, setNotifyMessage] = useState('');
  const [notifySendInApp, setNotifySendInApp] = useState(true);
  const [notifySendSms, setNotifySendSms] = useState(false);
  const [notifySmsTemplateId, setNotifySmsTemplateId] = useState<number | null>(null);
  const [notifySendPush, setNotifySendPush] = useState(true);
  const [notifyAlsoSaveNote, setNotifyAlsoSaveNote] = useState(true);
  const [notifySubmitting, setNotifySubmitting] = useState(false);
  const [notifyResultMsg, setNotifyResultMsg] = useState('');
  const [notifyErrorMsg, setNotifyErrorMsg] = useState('');

  // Details & Printable Voucher Modal
  const [viewDetailsReq, setViewDetailsReq] = useState<BeneficiaryRequest | null>(null);

  // Create Manual Request Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newReqName, setNewReqName] = useState('');
  const [newReqNid, setNewReqNid] = useState('');
  const [newReqPhone, setNewReqPhone] = useState('');
  const [newReqGuardian, setNewReqGuardian] = useState(
    () => formSchema.guardianOptions[0] || 'زن سرپرست خانوار'
  );
  const [newReqDependents, setNewReqDependents] = useState(2);
  const [newReqHousing, setNewReqHousing] = useState(
    () => formSchema.housingOptions[0] || 'استیجاری'
  );
  const [newReqCat, setNewReqCat] = useState('');
  const [newReqAmount, setNewReqAmount] = useState<number>(10000000);
  const [newReqDesc, setNewReqDesc] = useState('');
  const [newReqAddress, setNewReqAddress] = useState('');
  const [newCustomValues, setNewCustomValues] = useState<DynamicFormValuesMap>({});
  const [createSubmitting, setCreateSubmitting] = useState(false);

  useEffect(() => {
    if (formSchema.guardianOptions.length > 0 && !formSchema.guardianOptions.includes(newReqGuardian)) {
      setNewReqGuardian(formSchema.guardianOptions[0]);
    }
    if (formSchema.housingOptions.length > 0 && !formSchema.housingOptions.includes(newReqHousing)) {
      setNewReqHousing(formSchema.housingOptions[0]);
    }
  }, [formSchema.guardianOptions, formSchema.housingOptions, newReqGuardian, newReqHousing]);

  // Granular Permissions
  const canCreate = hasPermission(currentUser, 'createRequest');
  const canDecide = hasPermission(currentUser, 'decideInbox');
  const canDelete = hasPermission(currentUser, 'deleteInbox');
  const canExport = hasPermission(currentUser, 'exportInbox');
  const canSendBell = hasPermission(currentUser, 'sendBeneficiaryBell');
  const canSendSms = hasPermission(currentUser, 'sendBeneficiarySms');
  const canSendPush = hasPermission(currentUser, 'sendBeneficiaryPush');
  const canSendAnyNotify = canSendBell || canSendSms || canSendPush;

  const selectedCustomForm = useMemo(
    () => customForms.find((f) => f.id === activeFormId) || null,
    [customForms, activeFormId]
  );

  const handleSubmissionCountChange = useCallback((formId: string, count: number) => {
    setCustomForms((prev) =>
      prev.map((f) => (f.id === formId ? { ...f, submissionsCount: count } : f))
    );
  }, []);

  // KPIs
  const totalCount = requests.length;
  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;
  const approvedCount = requests.filter((r) => r.status === 'APPROVED').length;
  const needsInfoCount = requests.filter((r) => r.status === 'NEEDS_INFO').length;
  const rejectedCount = requests.filter((r) => r.status === 'REJECTED').length;

  const totalRequested = requests.reduce((sum, r) => sum + r.requestedAmount, 0);
  const totalApproved = requests
    .filter((r) => r.status === 'APPROVED')
    .reduce((sum, r) => sum + r.approvedAmount, 0);

  // Filtered requests
  const filteredRequests = requests.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    if (catFilter !== 'ALL' && r.cat !== catFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const match =
        r.name.toLowerCase().includes(q) ||
        r.nid.includes(q) ||
        r.phone.includes(q) ||
        r.trackingCode.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  // Actions
  const handleOpenApprove = (req: BeneficiaryRequest) => {
    setApproveModalReq(req);
    setApprovedAmountInput(req.requestedAmount || 0);
    setApproveNote('تأیید در کمیسیون مددکاری مؤسسه');
  };

  const handleConfirmApprove = async () => {
    if (!approveModalReq) return;
    setApproveSubmitting(true);
    try {
      const today = getTodayShamsi();
      await api.updateRequest(approveModalReq.id, {
        status: 'APPROVED',
        approvedAmount: Number(approvedAmountInput) || 0,
        note: approveNote,
        approvedDate: today.formatted,
        approvedBy: currentUser.name,
      });
      setApproveModalReq(null);
      onRefresh();
    } catch (err) {
      alert('خطا در تصویب پرونده');
    } finally {
      setApproveSubmitting(false);
    }
  };

  const openNotifyModal = (req: BeneficiaryRequest) => {
    setNotifyReq(req);
    setNotifyTitle(`پیام کارشناس درباره پرونده ${req.trackingCode}`);
    setNotifyMessage(req.note || '');
    setNotifySendInApp(canSendBell);
    setNotifySendSms(canSendSms && activeSmsTemplates.length > 0);
    setNotifySmsTemplateId(activeSmsTemplates[0]?.id ?? null);
    setNotifySendPush(canSendPush);
    setNotifyAlsoSaveNote(true);
    setNotifyResultMsg('');
    setNotifyErrorMsg('');
  };

  const openNeedsInfoModal = (req: BeneficiaryRequest) => {
    setNeedsInfoReq(req);
    setNeedsInfoNote(req.note || '');
    setNeedsInfoSendInApp(canSendBell);
    setNeedsInfoSendSms(false);
    setNeedsInfoSmsTemplateId(activeSmsTemplates[0]?.id ?? null);
    setNeedsInfoSendPush(canSendPush);
    setNeedsInfoError('');
  };

  const handleSendDirectNotification = async () => {
    if (!notifyReq) return;
    const effectiveInApp = canSendBell && notifySendInApp;
    const effectiveSms = canSendSms && notifySendSms;
    const effectivePush = canSendPush && notifySendPush;

    if (!effectiveInApp && !effectiveSms && !effectivePush) {
      setNotifyErrorMsg('حداقل یکی از کانال‌های مجاز ارسال (زنگوله پروفایل، پیامک یا پوش نوتیفیکیشن) را انتخاب کنید.');
      return;
    }
    if ((effectiveInApp || effectivePush) && !notifyMessage.trim()) {
      setNotifyErrorMsg('لطفاً متن پیام برای نمایش در زنگوله یا پوش نوتیفیکیشن را وارد کنید.');
      return;
    }
    if (effectiveSms && !notifySmsTemplateId) {
      setNotifyErrorMsg('برای ارسال پیامک، انتخاب یکی از متن‌های مجاز ثبت‌شده توسط ادمین الزامی است.');
      return;
    }

    const chosenTpl = activeSmsTemplates.find((t) => t.id === notifySmsTemplateId);
    const effectiveMessage =
      notifyMessage.trim() ||
      (chosenTpl
        ? renderSmsTemplatePreview(chosenTpl.body, {
            name: notifyReq.name,
            trackingCode: notifyReq.trackingCode,
            instName: config?.instName,
            formTitle: formSchema.title,
          })
        : '');

    setNotifySubmitting(true);
    setNotifyErrorMsg('');
    setNotifyResultMsg('');
    try {
      const { result } = await api.sendBeneficiaryNotification({
        requestId: notifyReq.id,
        beneficiaryId: notifyReq.beneficiaryId || null,
        beneficiaryName: notifyReq.name,
        phone: notifyReq.phone,
        title: notifyTitle.trim() || `پیام کارشناس درباره پرونده ${notifyReq.trackingCode}`,
        message: effectiveMessage,
        formId: 'PUBLIC_REQUEST',
        formTitle: formSchema.title,
        trackingCode: notifyReq.trackingCode,
        sendInApp: effectiveInApp,
        sendSms: effectiveSms,
        smsTemplateId: effectiveSms ? notifySmsTemplateId : null,
        sendPush: effectivePush,
        alsoSaveNote: notifyAlsoSaveNote,
      });

      const parts: string[] = [];
      if (result.inApp.created) parts.push('در زنگوله پروفایل مددجو ثبت شد');
      if (result.sms.attempted) {
        parts.push(
          result.sms.sent
            ? `پیامک به ${result.sms.receptor || notifyReq.phone} ارسال شد`
            : `پیامک ارسال نشد (${result.sms.error || 'خطا'})`
        );
      }
      if (result.push.attempted) {
        parts.push(
          result.push.sentCount > 0
            ? `پوش نوتیفیکیشن به ${toPersianDigits(result.push.sentCount)} دستگاه ارسال شد`
            : `پوش: ${result.push.error || 'دستگاه فعالی یافت نشد'}`
        );
      }
      setNotifyResultMsg(parts.join(' • '));
      if (notifyAlsoSaveNote) onRefresh();
    } catch (err: any) {
      setNotifyErrorMsg(err.message || 'خطا در ارسال پیام به مددجو');
    } finally {
      setNotifySubmitting(false);
    }
  };

  const handleConfirmNeedsInfo = async () => {
    if (!needsInfoReq) return;
    const effectiveInApp = canSendBell && needsInfoSendInApp;
    const effectiveSms = canSendSms && needsInfoSendSms;
    const effectivePush = canSendPush && needsInfoSendPush;

    if (effectiveSms && !needsInfoSmsTemplateId) {
      setNeedsInfoError('برای ارسال پیامک نقص مدارک، انتخاب یک متن مجاز از لیست الزامی است.');
      return;
    }

    const msg = needsInfoNote.trim() || 'نیازمند ارائه مدارک تکمیلی و فاکتورها';
    setNeedsInfoError('');
    setNeedsInfoSubmitting(true);
    try {
      await api.updateRequest(needsInfoReq.id, {
        status: 'NEEDS_INFO',
        note: msg,
      });

      if (effectiveInApp || effectiveSms || effectivePush) {
        await api
          .sendBeneficiaryNotification({
            requestId: needsInfoReq.id,
            beneficiaryId: needsInfoReq.beneficiaryId || null,
            beneficiaryName: needsInfoReq.name,
            phone: needsInfoReq.phone,
            title: `درخواست تکمیل مدارک (${needsInfoReq.trackingCode})`,
            message: msg,
            formId: 'PUBLIC_REQUEST',
            formTitle: formSchema.title,
            trackingCode: needsInfoReq.trackingCode,
            sendInApp: effectiveInApp,
            sendSms: effectiveSms,
            smsTemplateId: effectiveSms ? needsInfoSmsTemplateId : null,
            sendPush: effectivePush,
          })
          .catch(() => undefined);
      }

      setNeedsInfoReq(null);
      onRefresh();
    } catch {
      alert('خطا در ثبت نقص مدارک');
    } finally {
      setNeedsInfoSubmitting(false);
    }
  };

  const handleReject = async (req: BeneficiaryRequest) => {
    const reason = prompt('علت عدم احراز شرایط و رد پرونده را وارد نمایید:', 'عدم تطابق با شرایط مندرج در اساسنامه');
    if (reason === null) return;
    try {
      await api.updateRequest(req.id, {
        status: 'REJECTED',
        note: reason,
      });
      onRefresh();
    } catch {
      alert('خطا در رد پرونده');
    }
  };

  const handleResetToPending = async (req: BeneficiaryRequest) => {
    if (!confirm('آیا پرونده مجدداً به وضعیت «در حال بررسی» بازگردد؟')) return;
    try {
      await api.updateRequest(req.id, {
        status: 'PENDING',
        approvedAmount: 0,
        note: null,
        approvedDate: null,
        approvedBy: null,
      });
      onRefresh();
    } catch {
      alert('خطا در بازگردانی');
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('آیا از حذف کامل این پرونده از دیتابیس اطمینان دارید؟')) return;
    try {
      await api.deleteRequest(id);
      onRefresh();
    } catch {
      alert('خطا در حذف پرونده');
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = validateAndExtractCustomFields(
      formSchema.customFields,
      newCustomValues,
      entities
    );
    if (extracted.error) {
      alert(extracted.error);
      return;
    }

    setCreateSubmitting(true);
    try {
      const today = getTodayShamsi();
      const selectedCat = newReqCat || (needCategories[0]?.name || 'درمان و هزینه‌های پزشکی');

      await api.createRequest({
        name: newReqName,
        nid: newReqNid,
        phone: newReqPhone,
        birthDate: today.formatted,
        guardian: formSchema.builtin.showGuardian ? newReqGuardian : '-',
        dependents: formSchema.builtin.showDependents ? newReqDependents : 0,
        housing: formSchema.builtin.showHousing ? newReqHousing : '-',
        cat: selectedCat,
        requestedAmount: formSchema.builtin.showRequestedAmount ? newReqAmount : 0,
        desc: newReqDesc.trim() || '-',
        address: newReqAddress.trim() || '-',
        customFields: extracted.values,
      });
      setShowCreateModal(false);
      // Reset form
      setNewReqName('');
      setNewReqNid('');
      setNewReqPhone('');
      setNewReqDesc('');
      setNewReqAddress('');
      setNewCustomValues({});
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'خطا در ثبت پرونده');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const escapeCsvCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const exportCSV = () => {
    const headers = [
      'کد رهگیری',
      'نام متقاضی',
      'کد ملی',
      'شماره تماس',
      'سرپرستی',
      'عائله',
      'مسکن',
      'موضوع نیاز',
      'مبلغ درخواستی',
      'مبلغ مصوب',
      'وضعیت',
      'تاریخ مصوبه',
      'تاییدکننده',
      'فیلدهای تکمیلی',
    ];
    const rows = filteredRequests.map((r) => {
      const extras = parseSubmittedCustomFields(r.customFields)
        .map((cf) => {
          if (cf.type === 'entity_list' && Array.isArray(cf.items)) {
            const subRows = cf.items.map((it, idx) => formatEntityRowSummary(it, idx)).join(' // ');
            return `${cf.label}: [${subRows}]`;
          }
          if (cf.type === 'file') {
            const files = getSubmittedFiles(cf);
            if (files.length > 0) {
              return `${cf.label}: ${files.map((f) => `${f.fileName || 'فایل'} (${f.fileUrl})`).join(' | ')}`;
            }
          }
          return `${cf.label}: ${cf.value}`;
        })
        .join(' | ');
      return [
        r.trackingCode,
        r.name,
        r.nid,
        r.phone,
        r.guardian,
        r.dependents,
        r.housing,
        r.cat,
        r.requestedAmount,
        r.approvedAmount,
        r.status,
        r.approvedDate || '',
        r.approvedBy || '',
        extras,
      ].map(escapeCsvCell);
    });

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.map(escapeCsvCell).join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `beneficiaries-report-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const printVoucher = (req: BeneficiaryRequest) => {
    setViewDetailsReq(req);
    setTimeout(() => {
      window.print();
    }, 300);
  };

  const selectedNotifySmsTpl = useMemo(
    () => activeSmsTemplates.find((t) => t.id === notifySmsTemplateId) || null,
    [activeSmsTemplates, notifySmsTemplateId]
  );

  const selectedNeedsInfoSmsTpl = useMemo(
    () => activeSmsTemplates.find((t) => t.id === needsInfoSmsTemplateId) || null,
    [activeSmsTemplates, needsInfoSmsTemplateId]
  );

  return (
    <div className="space-y-6">
      {/* Per-Form Applicants Switcher Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-emerald-700" />
            <span className="text-xs font-extrabold text-slate-800">
              فهرست متقاضیان بر اساس فرم‌های سامانه
            </span>
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              ({toPersianDigits(customForms.length + 1)} فهرست مجزا)
            </span>
          </div>
          <button
            type="button"
            onClick={loadFormsAndTemplates}
            disabled={loadingForms}
            title="بروزرسانی فهرست فرم‌ها"
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-emerald-700 px-2 py-1 rounded-lg hover:bg-emerald-50 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingForms ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">بروزرسانی فرم‌ها</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Main Public Request Form Tab */}
          <button
            type="button"
            onClick={() => setActiveFormId('PUBLIC')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              activeFormId === 'PUBLIC'
                ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>{formSchema.title || 'فرم درخواست عمومی (اصلی)'}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                activeFormId === 'PUBLIC'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {toPersianDigits(requests.length)}
            </span>
          </button>

          {/* Dynamic Tabs for Every Custom Form Built in Form Builder */}
          {customForms.map((cf) => {
            const isSelected = activeFormId === cf.id;
            return (
              <button
                key={cf.id}
                type="button"
                onClick={() => setActiveFormId(cf.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-700 text-white border-indigo-700 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-900'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[190px] truncate">{cf.title}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-indigo-100 text-indigo-800'
                  }`}
                >
                  {toPersianDigits(cf.submissionsCount ?? 0)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Render Custom Form Applicants List if a Custom Form is Selected */}
      {activeFormId !== 'PUBLIC' && selectedCustomForm ? (
        <CustomFormApplicantsPanel
          key={selectedCustomForm.id}
          form={selectedCustomForm}
          currentUser={currentUser}
          config={config}
          smsTemplates={smsTemplates}
          onSubmissionCountChange={handleSubmissionCountChange}
        />
      ) : (
        <>
      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 block mb-1">کل مراجعین</span>
          <span className="text-xl font-bold text-slate-800">{toPersianDigits(totalCount)}</span>
          <span className="text-[10px] text-slate-400 block mt-1">پرونده در دیتابیس</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-sm bg-gradient-to-br from-white to-amber-50/50">
          <span className="text-[11px] font-medium text-amber-700 block mb-1">در حال بررسی</span>
          <span className="text-xl font-bold text-amber-700">{toPersianDigits(pendingCount)}</span>
          <span className="text-[10px] text-amber-600 block mt-1">منتظر کمیسیون</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/50">
          <span className="text-[11px] font-medium text-emerald-700 block mb-1">تأیید و مصوب</span>
          <span className="text-xl font-bold text-emerald-700">{toPersianDigits(approvedCount)}</span>
          <span className="text-[10px] text-emerald-600 block mt-1">دارای اعتبار مالی</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-blue-200 shadow-sm bg-gradient-to-br from-white to-blue-50/50">
          <span className="text-[11px] font-medium text-blue-700 block mb-1">نقص مدارک</span>
          <span className="text-xl font-bold text-blue-700">{toPersianDigits(needsInfoCount)}</span>
          <span className="text-[10px] text-blue-600 block mt-1">نیاز به پیگیری</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-sm bg-gradient-to-br from-white to-rose-50/50">
          <span className="text-[11px] font-medium text-rose-700 block mb-1">عدم احراز / رد</span>
          <span className="text-xl font-bold text-rose-700">{toPersianDigits(rejectedCount)}</span>
          <span className="text-[10px] text-rose-600 block mt-1">خارج از اولویت</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-teal-200 shadow-sm bg-gradient-to-br from-white to-teal-50/50">
          <span className="text-[11px] font-medium text-teal-700 block mb-1">مجموع مصوبات</span>
          <span className="text-sm font-black text-teal-800 leading-tight block truncate">
            {formatToman(totalApproved)} تومان
          </span>
          <span className="text-[10px] text-teal-600 block mt-1">کمک بلاعوض</span>
        </div>
      </div>

      {/* Filter and Action Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Search */}
        <div className="relative w-full md:w-80">
          <input
            type="text"
            placeholder="جستجوی نام، کد ملی، شماره یا کد رهگیری..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
          >
            <option value="ALL">همه وضعیت‌ها</option>
            <option value="PENDING">در حال بررسی (PENDING)</option>
            <option value="APPROVED">تأیید و مصوب شده (APPROVED)</option>
            <option value="NEEDS_INFO">نقص مدارک (NEEDS_INFO)</option>
            <option value="REJECTED">رد شده (REJECTED)</option>
          </select>

          {/* Category Filter */}
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white max-w-[180px] truncate"
          >
            <option value="ALL">همه دسته‌بندی‌ها</option>
            {needCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Export CSV */}
          {canExport && (
            <button
              onClick={exportCSV}
              title="خروجی فایل اکسل / CSV"
              className="p-2 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-xl border border-slate-300 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>
          )}

          {/* Add Manual Request */}
          {canCreate && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت پرونده دستی</span>
            </button>
          )}
        </div>
      </div>

      {/* Requests Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-4">کد رهگیری</th>
                <th className="py-3.5 px-4">مشخصات متقاضی</th>
                <th className="py-3.5 px-4">سرپرستی و مسکن</th>
                <th className="py-3.5 px-4">موضوع نیاز</th>
                <th className="py-3.5 px-4">مبلغ درخواستی / مصوب</th>
                <th className="py-3.5 px-4">وضعیت</th>
                <th className="py-3.5 px-4 text-center">عملیات کمیسیون</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    پرونده‌ای مطابق با فیلترهای انتخابی یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                      {req.trackingCode}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{req.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        کد ملی: {toPersianDigits(req.nid)} | تلفن: {toPersianDigits(req.phone)}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] bg-slate-100 text-slate-700 mb-0.5">
                        {req.guardian}
                      </span>
                      <div className="text-[10px] text-slate-500">
                        عائله: {toPersianDigits(req.dependents)} نفر | {req.housing}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="font-medium text-slate-800">{req.cat}</span>
                      <p className="text-[11px] text-slate-500 line-clamp-1 max-w-xs">
                        {req.desc}
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="text-slate-500 text-[11px]">
                        درخواستی: {formatToman(req.requestedAmount)}
                      </div>
                      {req.status === 'APPROVED' ? (
                        <div className="text-emerald-700 font-bold">
                          مصوب: {formatToman(req.approvedAmount)} تومان
                        </div>
                      ) : (
                        <div className="text-slate-400 text-[10px]">در انتظار تعیین</div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {req.status === 'APPROVED' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle className="w-3.5 h-3.5" />
                          تأیید و مصوب
                        </span>
                      )}
                      {req.status === 'PENDING' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          در حال بررسی
                        </span>
                      )}
                      {req.status === 'NEEDS_INFO' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800">
                          نقص مدارک
                        </span>
                      )}
                      {req.status === 'REJECTED' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                          <XCircle className="w-3.5 h-3.5" />
                          عدم احراز
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-center gap-1">
                        {/* View & Print */}
                        <button
                          onClick={() => setViewDetailsReq(req)}
                          title="مشاهده جزئیات و چاپ حواله"
                          className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-slate-100 rounded-lg transition"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {/* Send Message / Notification (Bell + Approved SMS + Push) */}
                        {canSendAnyNotify && (
                          <button
                            onClick={() => openNotifyModal(req)}
                            title="ارسال پیام و اعلان به مددجو (زنگوله / پیامک مجاز / پوش)"
                            className="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                          >
                            <Bell className="w-4 h-4" />
                          </button>
                        )}

                        {/* Approval (Requires permission) */}
                        {canDecide && req.status !== 'APPROVED' && (
                          <button
                            onClick={() => handleOpenApprove(req)}
                            title="تصویب و تعیین مبلغ کمک"
                            className="p-1.5 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </button>
                        )}

                        {/* Needs Info */}
                        {canDecide && req.status !== 'NEEDS_INFO' && (
                          <button
                            onClick={() => openNeedsInfoModal(req)}
                            title="درخواست تکمیل مدارک"
                            className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                          >
                            <AlertTriangle className="w-4 h-4" />
                          </button>
                        )}

                        {/* Reject */}
                        {canDecide && req.status !== 'REJECTED' && (
                          <button
                            onClick={() => handleReject(req)}
                            title="عدم تأیید / رد پرونده"
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}

                        {/* Reset status */}
                        {canDecide && req.status !== 'PENDING' && (
                          <button
                            onClick={() => handleResetToPending(req)}
                            title="بازنشانی به در حال بررسی"
                            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Delete */}
                        {canDelete && (
                          <button
                            onClick={() => handleDelete(req.id)}
                            title="حذف پرونده"
                            className="p-1.5 text-rose-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Approval Modal */}
      {approveModalReq && (
        <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center gap-2 text-emerald-800 border-b border-slate-100 pb-3">
              <CheckCircle className="w-6 h-6 text-emerald-600" />
              <div>
                <h3 className="font-bold text-base">تصویب اعتبار و تعیین مبلغ مصوب</h3>
                <p className="text-xs text-slate-500">
                  پرونده متقاضی: {approveModalReq.name} ({approveModalReq.trackingCode})
                </p>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1.5 border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">موضوع نیاز:</span>
                <span className="font-semibold text-slate-800">{approveModalReq.cat}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">مبلغ درخواستی متقاضی:</span>
                <span className="font-bold text-slate-800">
                  {formatToman(approveModalReq.requestedAmount)} تومان
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  مبلغ مصوب کمیسیون (تومان)
                </label>
                <input
                  type="number"
                  step={500000}
                  value={approvedAmountInput}
                  onChange={(e) => setApprovedAmountInput(Number(e.target.value) || 0)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 outline-none font-mono"
                />
                <p className="text-[11px] text-emerald-700 font-medium mt-1">
                  معادل: {numberToPersianWords(approvedAmountInput)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  شرح و یادداشت رسمی مصوبه
                </label>
                <textarea
                  rows={2}
                  value={approveNote}
                  onChange={(e) => setApproveNote(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setApproveModalReq(null)}
                className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={approveSubmitting}
                onClick={handleConfirmApprove}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow transition"
              >
                {approveSubmitting ? 'در حال ثبت...' : 'تأیید و ابلاغ مالی'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Needs Info Modal */}
      {needsInfoReq && (
        <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center gap-2 text-blue-800 border-b border-slate-100 pb-3">
              <AlertTriangle className="w-6 h-6 text-blue-600" />
              <div>
                <h3 className="font-bold text-base">درخواست تکمیل مدارک</h3>
                <p className="text-xs text-slate-500">
                  برای پرونده: {needsInfoReq.name} ({needsInfoReq.trackingCode})
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                توضیحات مدارک یا استعلام مورد نیاز (به متقاضی نمایش و ارسال می‌شود):
              </label>
              <textarea
                rows={3}
                value={needsInfoNote}
                onChange={(e) => setNeedsInfoNote(e.target.value)}
                placeholder="مثال: لطفاً تصویر اجاره‌نامه دارای کد رهگیری و فیش حقوقی یا استشهاد محلی را ارائه فرمایید..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
              />
            </div>

            {canSendAnyNotify && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2 text-[11px]">
                <span className="font-bold text-blue-950 block">کانال‌های اطلاع‌رسانی این پیام به مددجو:</span>
                {canSendBell && (
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                    <input
                      type="checkbox"
                      checked={needsInfoSendInApp}
                      onChange={(e) => setNeedsInfoSendInApp(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <Bell className="w-3.5 h-3.5 text-amber-600" />
                    <span>ثبت در زنگوله اعلانات پروفایل مددجو</span>
                  </label>
                )}
                {canSendPush && (
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                    <input
                      type="checkbox"
                      checked={needsInfoSendPush}
                      onChange={(e) => setNeedsInfoSendPush(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                    <span>ارسال پوش نوتیفیکیشن به گوشی/مرورگر مددجو</span>
                  </label>
                )}
                {canSendSms && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                      <input
                        type="checkbox"
                        checked={needsInfoSendSms}
                        onChange={(e) => setNeedsInfoSendSms(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span>ارسال پیامک (SMS) از میان متن‌های مجاز ثبت‌شده</span>
                    </label>

                    {needsInfoSendSms && (
                      <div className="p-2.5 rounded-xl bg-white border border-emerald-200 space-y-2">
                        {activeSmsTemplates.length === 0 ? (
                          <div className="text-rose-700 text-[11px] flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>هیچ متن پیامک مجاز فعالی ثبت نشده است (ثبت متن فقط توسط ادمین در بخش پیامک).</span>
                          </div>
                        ) : (
                          <>
                            <select
                              value={needsInfoSmsTemplateId ?? ''}
                              onChange={(e) =>
                                setNeedsInfoSmsTemplateId(e.target.value ? Number(e.target.value) : null)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                              {activeSmsTemplates.map((tpl) => (
                                <option key={tpl.id} value={tpl.id}>
                                  {tpl.title}
                                </option>
                              ))}
                            </select>
                            {selectedNeedsInfoSmsTpl && (
                              <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-100 text-[11px] text-emerald-950 whitespace-pre-wrap leading-relaxed">
                                <span className="font-bold block text-[10px] text-emerald-700 mb-0.5">
                                  پیش‌نمایش متن پیامک ارسالی (غیرقابل تغییر دستی):
                                </span>
                                {renderSmsTemplatePreview(selectedNeedsInfoSmsTpl.body, {
                                  name: needsInfoReq.name,
                                  trackingCode: needsInfoReq.trackingCode,
                                  instName: config?.instName,
                                  formTitle: formSchema.title,
                                })}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {needsInfoError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {needsInfoError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setNeedsInfoReq(null)}
                className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={needsInfoSubmitting}
                onClick={handleConfirmNeedsInfo}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow transition disabled:opacity-50 cursor-pointer"
              >
                {needsInfoSubmitting ? 'در حال ثبت و ارسال...' : 'ثبت وضعیت نقص مدارک و ارسال پیام'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Beneficiary Message & Notification Modal */}
      {notifyReq && (
        <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center gap-2.5 text-amber-900 border-b border-slate-100 pb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  ارسال پیام و اعلان به مددجو
                </h3>
                <p className="text-xs text-slate-500">
                  {notifyReq.name} • کد پرونده: <span className="font-mono">{notifyReq.trackingCode}</span> •{' '}
                  <span className="font-mono dir-ltr">{notifyReq.phone}</span>
                </p>
              </div>
            </div>

            {(canSendBell || canSendPush) && (
              <>
                {/* Quick Presets for Bell / Push */}
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {[
                    'مدارک پرونده شما ناقص است؛ لطفاً وارد پروفایل خود شده و مدارک مورد نیاز را تکمیل فرمایید.',
                    'درخواست شما توسط کارشناس بررسی شد و در نوبت کمیسیون مددکاری قرار گرفت.',
                    'لطفاً جهت تکمیل اطلاعات پرونده با واحد مددکاری مؤسسه تماس بگیرید.',
                  ].map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setNotifyMessage(preset)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-50 hover:text-amber-900 text-slate-700 border border-slate-200 transition cursor-pointer"
                    >
                      {i === 0 ? 'الگو: نقص مدارک' : i === 1 ? 'الگو: در نوبت کمیسیون' : 'الگو: درخواست تماس'}
                    </button>
                  ))}
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">عنوان اعلان (زنگوله و پوش)</label>
                    <input
                      type="text"
                      value={notifyTitle}
                      onChange={(e) => setNotifyTitle(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      متن اعلان در زنگوله پروفایل / پوش نوتیفیکیشن
                    </label>
                    <textarea
                      rows={3}
                      value={notifyMessage}
                      onChange={(e) => setNotifyMessage(e.target.value)}
                      placeholder="متن پیام برای نمایش در زنگوله پروفایل یا پوش نوتیفیکیشن را بنویسید..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5 text-xs">
              <span className="font-bold text-amber-950 block">نحوه ارسال این پیام:</span>

              {canSendBell && (
                <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-semibold">
                  <input
                    type="checkbox"
                    checked={notifySendInApp}
                    onChange={(e) => setNotifySendInApp(e.target.checked)}
                    className="rounded text-amber-600"
                  />
                  <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>ثبت به عنوان اعلان در زنگوله پروفایل مددجو</span>
                </label>
              )}

              {canSendPush && (
                <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-semibold">
                  <input
                    type="checkbox"
                    checked={notifySendPush}
                    onChange={(e) => setNotifySendPush(e.target.checked)}
                    className="rounded text-indigo-600"
                  />
                  <Smartphone className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>ارسال پوش نوتیفیکیشن به گوشی/مرورگر مددجو</span>
                </label>
              )}

              {canSendSms && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-semibold">
                    <input
                      type="checkbox"
                      checked={notifySendSms}
                      onChange={(e) => setNotifySendSms(e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>ارسال پیامک (SMS) به {notifyReq.phone} — فقط از متن‌های مجاز ادمین</span>
                  </label>

                  {notifySendSms && (
                    <div className="p-3 rounded-xl bg-white border border-emerald-200 space-y-2">
                      {activeSmsTemplates.length === 0 ? (
                        <div className="text-rose-700 text-[11px] flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 shrink-0" />
                          <span>هیچ متن پیامک مجاز فعالی در سیستم ثبت نشده است. ادمین باید ابتدا در بخش «پیامک ← بانک متن‌های مجاز» متن تعریف کند.</span>
                        </div>
                      ) : (
                        <>
                          <label className="block text-[11px] font-bold text-slate-700">
                            انتخاب متن مجاز پیامک <span className="text-rose-500">*</span>
                          </label>
                          <select
                            value={notifySmsTemplateId ?? ''}
                            onChange={(e) =>
                              setNotifySmsTemplateId(e.target.value ? Number(e.target.value) : null)
                            }
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            {activeSmsTemplates.map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                {tpl.title}
                              </option>
                            ))}
                          </select>

                          {selectedNotifySmsTpl && (
                            <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100 text-[11px] text-emerald-950 whitespace-pre-wrap leading-relaxed">
                              <span className="font-bold block text-[10px] text-emerald-700 mb-1">
                                پیش‌نمایش پیامک ارسالی (ارسال پیامک دلخواه غیرفعال است):
                              </span>
                              {renderSmsTemplatePreview(selectedNotifySmsTpl.body, {
                                name: notifyReq.name,
                                trackingCode: notifyReq.trackingCode,
                                instName: config?.instName,
                                formTitle: formSchema.title,
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-2 mt-1 border-t border-amber-200/70">
                <label className="flex items-center gap-2 cursor-pointer text-slate-600 text-[11px]">
                  <input
                    type="checkbox"
                    checked={notifyAlsoSaveNote}
                    onChange={(e) => setNotifyAlsoSaveNote(e.target.checked)}
                    className="rounded text-slate-600"
                  />
                  <span>این متن در یادداشت پرونده نیز ذخیره شود</span>
                </label>
              </div>
            </div>

            {notifyErrorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {notifyErrorMsg}
              </div>
            )}

            {notifyResultMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{notifyResultMsg}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setNotifyReq(null)}
                className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                بستن
              </button>
              <button
                type="button"
                disabled={notifySubmitting}
                onClick={handleSendDirectNotification}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold rounded-xl shadow transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{notifySubmitting ? 'در حال ارسال...' : 'ارسال پیام به مددجو'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details & Printable Voucher Modal */}
      {viewDetailsReq && (
        <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 max-h-[88vh] flex flex-col overflow-hidden printable-area">
            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
            {/* Header Voucher */}
            <div className="border-b-2 border-slate-800 pb-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-800 text-white flex items-center justify-center font-bold">
                  <Building className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    مؤسسه خیریه حضرت ام‌البنین (س)
                  </h2>
                  <p className="text-xs text-slate-600">
                    برگ مصوبه رسمی کمیسیون مددکاری و حواله پرداخت
                  </p>
                </div>
              </div>

              <div className="text-left font-mono text-xs">
                <div>کد پرونده: {viewDetailsReq.trackingCode}</div>
                <div>تاریخ: {viewDetailsReq.approvedDate || 'در حال رسیدگی'}</div>
              </div>
            </div>

            {/* Grid of Details */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <span className="text-slate-500 block">نام متقاضی:</span>
                <span className="font-bold text-slate-900">{viewDetailsReq.name}</span>
              </div>
              <div>
                <span className="text-slate-500 block">کد ملی:</span>
                <span className="font-bold text-slate-900 font-mono">
                  {toPersianDigits(viewDetailsReq.nid)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">شماره همراه:</span>
                <span className="font-bold text-slate-900 font-mono">
                  {toPersianDigits(viewDetailsReq.phone)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">وضعیت سرپرستی:</span>
                <span className="font-bold text-slate-900">{viewDetailsReq.guardian}</span>
              </div>
              <div>
                <span className="text-slate-500 block">تعداد افراد عائله:</span>
                <span className="font-bold text-slate-900">
                  {toPersianDigits(viewDetailsReq.dependents)} نفر
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">وضعیت مسکن:</span>
                <span className="font-bold text-slate-900">{viewDetailsReq.housing}</span>
              </div>
            </div>

            {/* Need & Financials */}
            <div className="space-y-3 text-xs">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                <div className="flex justify-between items-center mb-1">
                  <span className="font-bold text-emerald-900">موضوع نیاز و سرفصل مصوب:</span>
                  <span className="text-emerald-800 font-semibold">{viewDetailsReq.cat}</span>
                </div>
                <div className="flex justify-between items-center text-sm font-black text-emerald-950 pt-2 border-t border-emerald-200/60">
                  <span>مبلغ مصوب قابل پرداخت:</span>
                  <span>{formatToman(viewDetailsReq.approvedAmount)} تومان</span>
                </div>
                {viewDetailsReq.approvedAmount > 0 && (
                  <p className="text-[11px] text-emerald-800 mt-1">
                    حروف: {numberToPersianWords(viewDetailsReq.approvedAmount)}
                  </p>
                )}
              </div>

              {viewDetailsReq.desc && viewDetailsReq.desc !== '-' && (
                <div>
                  <span className="font-semibold text-slate-700 block mb-1">شرح وضعیت و نیاز:</span>
                  <p className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 leading-relaxed">
                    {viewDetailsReq.desc}
                  </p>
                </div>
              )}

              {viewDetailsReq.address && viewDetailsReq.address !== '-' && (
                <div>
                  <span className="font-semibold text-slate-700 block mb-1">آدرس سکونت:</span>
                  <p className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800">
                    {viewDetailsReq.address}
                  </p>
                </div>
              )}

              {(() => {
                const customItems = parseSubmittedCustomFields(viewDetailsReq.customFields);
                if (customItems.length === 0) return null;
                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <span className="font-bold text-slate-800 block text-xs border-b border-slate-200 pb-1.5">
                      اطلاعات تکمیلی و موجودیت‌های ثبت‌شده در فرم
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {customItems.map((item) => {
                        const files = item.type === 'file' ? getSubmittedFiles(item) : [];
                        return item.type === 'entity_list' && Array.isArray(item.items) ? (
                          <div
                            key={item.id}
                            className="sm:col-span-2 bg-white p-3 rounded-xl border border-emerald-200 space-y-2"
                          >
                            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                              <span className="font-bold text-emerald-900">{item.label}</span>
                              <span className="text-[11px] text-emerald-700 font-semibold">
                                {toPersianDigits(item.items.length)} مورد
                              </span>
                            </div>
                            {item.items.length === 0 ? (
                              <span className="text-slate-400 text-[11px]">موردی ثبت نشده</span>
                            ) : (
                              <div className="space-y-2">
                                {item.items.map((row, rIdx) => (
                                  <div
                                    key={rIdx}
                                    className="p-2.5 rounded-lg bg-emerald-50/40 border border-emerald-100 grid grid-cols-1 sm:grid-cols-3 gap-2"
                                  >
                                    {Object.entries(row).map(([k, v]) => (
                                      <div key={k}>
                                        <span className="text-[10px] text-slate-500 block">
                                          {k}:
                                        </span>
                                        <span className="font-bold text-slate-900">{v || '-'}</span>
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : item.type === 'file' && files.length > 0 ? (
                          <div
                            key={item.id}
                            className={`bg-white p-2.5 rounded-xl border border-indigo-200 space-y-2 ${
                              files.length > 1 ? 'sm:col-span-2' : ''
                            }`}
                          >
                            <span className="text-slate-500 block text-[11px]">{item.label}:</span>
                            <div className="space-y-1.5">
                              {files.map((f, fIdx) => (
                                <div
                                  key={`${f.fileUrl}-${fIdx}`}
                                  className="flex items-center justify-between gap-2 bg-indigo-50/50 border border-indigo-100 px-2.5 py-1.5 rounded-lg"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-900 truncate block">
                                      {f.fileName || 'فایل پیوست'}
                                    </span>
                                    {f.fileSize ? (
                                      <span className="text-[10px] text-slate-500">
                                        {formatBytesCompact(f.fileSize)}
                                      </span>
                                    ) : null}
                                  </div>
                                  <a
                                    href={f.fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>مشاهده</span>
                                  </a>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div key={item.id} className="bg-white p-2.5 rounded-xl border border-slate-200/80">
                            <span className="text-slate-500 block text-[11px] mb-0.5">{item.label}:</span>
                            <span className="font-bold text-slate-900 whitespace-pre-wrap">
                              {item.value || '-'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {viewDetailsReq.note && (
                <div>
                  <span className="font-semibold text-slate-700 block mb-1">یادداشت کمیسیون:</span>
                  <p className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
                    {viewDetailsReq.note}
                  </p>
                </div>
              )}
            </div>

            {/* Official Signature Lines */}
            <div className="pt-6 border-t-2 border-dashed border-slate-300 grid grid-cols-3 gap-4 text-center text-xs">
              <div className="space-y-8">
                <span className="text-slate-600 block">کارشناس مددکاری</span>
                <span className="text-[11px] text-slate-400 block">امضاء و اثر انگشت</span>
              </div>
              <div className="space-y-8">
                <span className="text-slate-600 block">مسئول امور مالی</span>
                <span className="text-[11px] text-slate-400 block">مهر و امضاء</span>
              </div>
              <div className="space-y-8">
                <span className="text-slate-600 block">مدیر عامل مؤسسه</span>
                <span className="text-[11px] text-slate-400 block">مهر خیریه</span>
              </div>
            </div>

            {/* Buttons */}
            <div className="flex flex-wrap justify-between items-center gap-3 pt-4 border-t border-slate-100 no-print">
              <button
                type="button"
                onClick={() => {
                  const target = viewDetailsReq;
                  setViewDetailsReq(null);
                  openNotifyModal(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                <Bell className="w-4 h-4 text-amber-700" />
                <span>ارسال پیام / اعلان به مددجو</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewDetailsReq(null)}
                  className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  بستن
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-2 px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ حواله رسمی</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Request Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[88vh] overflow-y-auto">
            <h3 className="font-bold text-base text-slate-900 border-b border-slate-100 pb-3">
              ثبت دستی پرونده مددجوی جدید
            </h3>

            <form onSubmit={handleCreateManual} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نام و نام خانوادگی</label>
                  <input
                    type="text"
                    required
                    value={newReqName}
                    onChange={(e) => setNewReqName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کد ملی</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={newReqNid}
                    onChange={(e) => setNewReqNid(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">شماره تماس</label>
                  <input
                    type="tel"
                    required
                    value={newReqPhone}
                    onChange={(e) => setNewReqPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تعداد عائله</label>
                  <input
                    type="number"
                    min={0}
                    value={newReqDependents}
                    onChange={(e) => setNewReqDependents(parseInt(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none"
                  />
                </div>
              </div>

              {(formSchema.builtin.showGuardian || formSchema.builtin.showHousing) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {formSchema.builtin.showGuardian && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {formSchema.builtin.guardianLabel}
                      </label>
                      <select
                        value={newReqGuardian}
                        onChange={(e) => setNewReqGuardian(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none bg-white"
                      >
                        {formSchema.guardianOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {formSchema.builtin.showHousing && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {formSchema.builtin.housingLabel}
                      </label>
                      <select
                        value={newReqHousing}
                        onChange={(e) => setNewReqHousing(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none bg-white"
                      >
                        {formSchema.housingOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {formSchema.builtin.catLabel}
                  </label>
                  <select
                    value={newReqCat}
                    onChange={(e) => setNewReqCat(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none bg-white"
                  >
                    {needCategories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                {formSchema.builtin.showRequestedAmount && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">مبلغ درخواستی (تومان)</label>
                    <input
                      type="number"
                      step={500000}
                      value={newReqAmount}
                      onChange={(e) => setNewReqAmount(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none font-mono"
                    />
                  </div>
                )}
              </div>

              {formSchema.builtin.showDesc && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {formSchema.builtin.descLabel}
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={newReqDesc}
                    onChange={(e) => setNewReqDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none"
                  />
                </div>
              )}

              {formSchema.builtin.showAddress && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {formSchema.builtin.addressLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={newReqAddress}
                    onChange={(e) => setNewReqAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none"
                  />
                </div>
              )}

              {formSchema.customFields.filter((f) => f.enabled !== false).length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <span className="block font-bold text-slate-700">فیلدهای سفارشی و موجودیتی فرم</span>
                  <DynamicFieldRenderer
                    fields={formSchema.customFields}
                    values={newCustomValues}
                    entities={entities}
                    onChange={setNewCustomValues}
                    compact
                    maxFileSizeMB={formSchema.maxFileSizeMB || 5}
                    uploadContext={{ source: 'public_form' }}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow"
                >
                  {createSubmitting ? 'در حال ثبت...' : 'ثبت پرونده در دیتابیس'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
