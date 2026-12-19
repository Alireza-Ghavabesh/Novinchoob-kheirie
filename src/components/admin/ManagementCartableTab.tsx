import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ClipboardCheck,
  Search,
  RefreshCw,
  Eye,
  Printer,
  CheckCircle2,
  X,
  Building,
  FileText,
  UserCheck,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import {
  AppConfig,
  BeneficiaryRequest,
  CustomFormSubmission,
  ManagementCartableResponse,
  Program,
  StaffUser,
} from '../../types';
import { api } from '../../services/api';
import { hasPermission } from '../../utils/permissions';
import {
  CUSTOM_FORM_STATUS_LABELS,
  buildMergedFormFieldsForView,
  getInspectionBadgeStyle,
  parseFormPrintConfig,
  parsePublicFormSchema,
  parseSubmittedCustomFields,
} from '../../utils/publicFormConfig';
import {
  formatBudgetInputWithCommas,
  formatToman,
  numberToPersianWords,
  parseBudgetInputNumber,
  toEnglishDigits,
  toPersianDigits,
} from '../../utils/persian';
import { TablePagination } from './TablePagination';
import { MergedFormFieldsView } from './MergedFormFieldsView';
import { BudgetNoteHoverCell } from './BudgetNoteHoverCell';
import {
  PrintVoucherSheet,
  buildCustomSubmissionPrintableRows,
  buildPublicRequestPrintableRows,
} from './PrintVoucherSheet';

interface ManagementCartableTabProps {
  currentUser: StaffUser;
  config?: AppConfig | null;
  onRefreshParent?: () => void;
}

type CartableSubmissionItem = ManagementCartableResponse['submissions'][number];

type UnifiedCartableItem =
  | {
      key: string;
      targetType: 'REQUEST';
      id: number;
      trackingCode: string;
      formTitle: string;
      applicantName: string;
      applicantPhone: string;
      applicantNid: string;
      inspectionStatus: string;
      proposedBudget: number | null;
      proposedBudgetNote: string | null;
      paymentType: string | null;
      approvedAmount: number;
      status: string;
      statusLabel: string;
      note: string | null;
      managementNote: string | null;
      sentToManagementAt: string | null;
      sentToManagementBy: string | null;
      createdAt: string;
      raw: BeneficiaryRequest;
    }
  | {
      key: string;
      targetType: 'SUBMISSION';
      id: number;
      trackingCode: string;
      formTitle: string;
      applicantName: string;
      applicantPhone: string;
      applicantNid: string;
      inspectionStatus: string;
      proposedBudget: number | null;
      proposedBudgetNote: string | null;
      paymentType: string | null;
      approvedAmount: number;
      status: string;
      statusLabel: string;
      note: string | null;
      managementNote: string | null;
      sentToManagementAt: string | null;
      sentToManagementBy: string | null;
      createdAt: string;
      raw: CartableSubmissionItem;
    }
  | {
      key: string;
      targetType: 'PROGRAM';
      id: number;
      trackingCode: string;
      formTitle: string;
      applicantName: string;
      applicantPhone: string;
      applicantNid: string;
      inspectionStatus: string;
      proposedBudget: number | null;
      proposedBudgetNote: string | null;
      paymentType: string | null;
      approvedAmount: number;
      status: string;
      statusLabel: string;
      note: string | null;
      managementNote: string | null;
      sentToManagementAt: string | null;
      sentToManagementBy: string | null;
      createdAt: string;
      raw: Program;
    };

const PUBLIC_STATUS_LABELS: Record<string, string> = {
  PENDING: 'در حال بررسی',
  APPROVED: 'تأیید و مصوب شده',
  NEEDS_INFO: 'نقص مدارک / نیازمند اصلاح',
  REJECTED: 'رد شده',
};

function extractSubmissionNamePhoneNid(sub: CartableSubmissionItem) {
  const fields = Array.isArray(sub.data) ? sub.data : [];
  const findVal = (pred: (f: any) => boolean) =>
    fields.find((f) => f && f.type !== 'file' && f.type !== 'entity_list' && String(f.value ?? '').trim() && pred(f));

  const nameFld = findVal((f) => /نام|متقاضی|سرپرست/i.test(String(f.label || '')));
  const phoneFld = findVal((f) => f.type === 'phone' || /موبایل|همراه|تلفن/i.test(String(f.label || '')));
  const nidFld = findVal((f) => f.type === 'national_id' || /کد ملی|کدملی/i.test(String(f.label || '')));

  return {
    name:
      sub.beneficiary?.fullName?.trim() ||
      (nameFld ? String(nameFld.value).trim() : '') ||
      (fields.find((f) => f.type === 'text' && String(f.value || '').trim())?.value as string) ||
      'متقاضی',
    phone: sub.beneficiary?.phone?.trim() || (phoneFld ? String(phoneFld.value).trim() : ''),
    nid: nidFld ? String(nidFld.value).trim() : '',
  };
}

export const ManagementCartableTab: React.FC<ManagementCartableTabProps> = ({
  currentUser,
  config,
  onRefreshParent,
}) => {
  const canApproveAmount =
    hasPermission(currentUser, 'approveManagementCartable') ||
    hasPermission(currentUser, 'decideInbox');
  const canSendToCartable =
    hasPermission(currentUser, 'sendToManagementCartable') ||
    hasPermission(currentUser, 'decideInbox');

  const formSchema = useMemo(
    () => parsePublicFormSchema(config?.publicFormConfig),
    [config?.publicFormConfig]
  );

  const [data, setData] = useState<ManagementCartableResponse>({
    requests: [],
    submissions: [],
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<
    'ALL' | 'AWAITING' | 'APPROVED' | 'PUBLIC' | 'CUSTOM' | 'PROGRAM_FILTER'
  >('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Detail & Approval Modal State
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [approvedInput, setApprovedInput] = useState('');
  const [statusInput, setStatusInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [managementNoteInput, setManagementNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalFeedback, setModalFeedback] = useState('');
  const [printingActive, setPrintingActive] = useState(false);

  const loadCartable = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.getManagementCartable();
      setData({
        requests: Array.isArray(res.requests) ? res.requests : [],
        submissions: Array.isArray(res.submissions) ? res.submissions : [],
        programs: Array.isArray(res.programs) ? res.programs : [],
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در دریافت لیست پرونده‌های کارتابل مدیریت');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCartable();
  }, [loadCartable]);

  const items = useMemo<UnifiedCartableItem[]>(() => {
    const reqItems: UnifiedCartableItem[] = (data.requests || []).map((r) => ({
      key: `REQUEST-${r.id}`,
      targetType: 'REQUEST',
      id: r.id,
      trackingCode: r.trackingCode,
      formTitle: formSchema.title || 'فرم درخواست عمومی',
      applicantName: r.name,
      applicantPhone: r.phone || '',
      applicantNid: r.nid || '',
      inspectionStatus: r.inspectionStatus || 'انجام نشده',
      proposedBudget: r.proposedBudget ?? null,
      proposedBudgetNote: r.proposedBudgetNote ?? null,
      paymentType: r.paymentType ?? null,
      approvedAmount: Number(r.approvedAmount || 0),
      status: r.status,
      statusLabel: PUBLIC_STATUS_LABELS[r.status] || r.status,
      note: r.note ?? null,
      managementNote: r.managementNote ?? null,
      sentToManagementAt: r.sentToManagementAt ?? null,
      sentToManagementBy: r.sentToManagementBy ?? null,
      createdAt: r.createdAt,
      raw: r,
    }));

    const subItems: UnifiedCartableItem[] = (data.submissions || []).map((s) => {
      const info = extractSubmissionNamePhoneNid(s);
      return {
        key: `SUBMISSION-${s.id}`,
        targetType: 'SUBMISSION',
        id: s.id,
        trackingCode: s.trackingCode,
        formTitle: s.formMeta?.title || s.formTitle || 'فرم اختصاصی',
        applicantName: info.name,
        applicantPhone: info.phone,
        applicantNid: info.nid,
        inspectionStatus: s.inspectionStatus || 'انجام نشده',
        proposedBudget: s.proposedBudget ?? null,
        proposedBudgetNote: s.proposedBudgetNote ?? null,
        paymentType: s.paymentType ?? null,
        approvedAmount: Number(s.approvedAmount || 0),
        status: s.status,
        statusLabel: CUSTOM_FORM_STATUS_LABELS[s.status] || s.status,
        note: s.note ?? null,
        managementNote: s.managementNote ?? null,
        sentToManagementAt: s.sentToManagementAt ?? null,
        sentToManagementBy: s.sentToManagementBy ?? null,
        createdAt: s.createdAt,
        raw: s,
      };
    });

    const progItems: UnifiedCartableItem[] = ((data.programs || []) as Program[]).map((p) => ({
      key: `PROGRAM-${p.id}`,
      targetType: 'PROGRAM' as const,
      id: p.id,
      trackingCode: `PRG-${p.id}`,
      formTitle: p.title,
      applicantName: p.ownerName || p.ownerUsername || '—',
      applicantPhone: '',
      applicantNid: '',
      inspectionStatus: '—',
      proposedBudget:
        typeof p.requestedBudget === 'number' && p.requestedBudget > 0 ? p.requestedBudget : null,
      proposedBudgetNote: null,
      paymentType: null,
      approvedAmount: Number(p.approvedBudget || 0),
      status: p.status,
      statusLabel: PUBLIC_STATUS_LABELS[p.status] || p.status,
      note: p.desc || null,
      managementNote: p.managementNote ?? null,
      sentToManagementAt: p.sentToManagementAt ?? null,
      sentToManagementBy: p.sentToManagementBy ?? null,
      createdAt: String((p as any).createdAt || ''),
      raw: p,
    }));

    return [...reqItems, ...subItems, ...progItems].sort((a, b) => {
      const ta = new Date(a.sentToManagementAt || a.createdAt || 0).getTime();
      const tb = new Date(b.sentToManagementAt || b.createdAt || 0).getTime();
      return tb - ta;
    });
  }, [data, formSchema.title]);

  const kpis = useMemo(() => {
    const total = items.length;
    const approvedItems = items.filter((i) => i.approvedAmount > 0);
    const awaitingCount = total - approvedItems.length;
    const totalApprovedSum = approvedItems.reduce((sum, i) => sum + i.approvedAmount, 0);
    const proposedItems = items.filter(
      (i) => typeof i.proposedBudget === 'number' && Number.isFinite(i.proposedBudget) && i.proposedBudget > 0
    );
    const totalProposedSum = proposedItems.reduce((sum, i) => sum + (i.proposedBudget || 0), 0);
    return {
      total,
      awaitingCount,
      approvedCount: approvedItems.length,
      totalProposedSum,
      proposedCount: proposedItems.length,
      totalApprovedSum,
    };
  }, [items]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, filterMode, pageSize]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filterMode === 'AWAITING' && item.approvedAmount > 0) return false;
      if (filterMode === 'APPROVED' && item.approvedAmount <= 0) return false;
      if (filterMode === 'PUBLIC' && item.targetType !== 'REQUEST') return false;
      if (filterMode === 'CUSTOM' && item.targetType !== 'SUBMISSION') return false;
      if (filterMode === 'PROGRAM_FILTER' && item.targetType !== 'PROGRAM') return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const match =
          item.applicantName.toLowerCase().includes(q) ||
          item.trackingCode.toLowerCase().includes(q) ||
          item.applicantPhone.toLowerCase().includes(q) ||
          item.applicantNid.toLowerCase().includes(q) ||
          item.formTitle.toLowerCase().includes(q) ||
          (item.sentToManagementBy || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [items, filterMode, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paginatedItems = useMemo(
    () => filteredItems.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredItems, safePage, pageSize]
  );

  const selectedItem = useMemo(
    () => items.find((i) => i.key === selectedKey) || null,
    [items, selectedKey]
  );

  const openModal = (item: UnifiedCartableItem) => {
    setSelectedKey(item.key);
    setApprovedInput(item.approvedAmount > 0 ? formatBudgetInputWithCommas(item.approvedAmount) : '');
    setStatusInput(item.status);
    setNoteInput(item.note || '');
    setManagementNoteInput(item.managementNote || '');
    setModalError('');
    setModalFeedback('');
  };

  const handleSaveApproval = async () => {
    if (!selectedItem || !canApproveAmount) return;
    const candidate = parseBudgetInputNumber(approvedInput);
    if (candidate !== null && Number.isNaN(candidate)) {
      setModalError('مبلغ مصوب باید یک عدد معتبر و غیرمنفی باشد.');
      return;
    }
    const finalAmount = candidate === null ? 0 : candidate;

    setSaving(true);
    setModalError('');
    setModalFeedback('');
    try {
      const res = await api.approveManagementCartableItem({
        targetType: selectedItem.targetType,
        id: selectedItem.id,
        approvedAmount: finalAmount,
        status: statusInput,
        note: noteInput.trim() || null,
        managementNote: managementNoteInput.trim() || null,
      });

      if (selectedItem.targetType === 'REQUEST') {
        const updatedReq = res.item as BeneficiaryRequest;
        setData((prev) => ({
          ...prev,
          requests: prev.requests.map((r) => (r.id === updatedReq.id ? updatedReq : r)),
        }));
      } else if (selectedItem.targetType === 'PROGRAM') {
        const updatedProg = res.item as Program;
        setData((prev) => ({
          ...prev,
          programs: (prev.programs || []).map((p) =>
            p.id === updatedProg.id ? { ...p, ...updatedProg } : p
          ),
        }));
      } else {
        const updatedSub = res.item as CustomFormSubmission;
        setData((prev) => ({
          ...prev,
          submissions: prev.submissions.map((s) =>
            s.id === updatedSub.id ? { ...s, ...updatedSub } : s
          ),
        }));
      }
      setModalFeedback('مبلغ مصوب و وضعیت پرونده با موفقیت در سیستم ثبت شد.');
      onRefreshParent?.();
    } catch (err: any) {
      setModalError(err.message || 'خطا در ثبت مصوبه مدیریت');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveFromCartable = async () => {
    if (!selectedItem) return;
    if (!confirm('آیا این پرونده از کارتابل مدیریت خارج شود؟ (اصل پرونده در فهرست فرم باقی می‌ماند)')) {
      return;
    }
    setRemoving(true);
    setModalError('');
    try {
      await api.sendToManagementCartable({
        targetType: selectedItem.targetType,
        id: selectedItem.id,
        sent: false,
      });
      if (selectedItem.targetType === 'REQUEST') {
        setData((prev) => ({
          ...prev,
          requests: prev.requests.filter((r) => r.id !== selectedItem.id),
        }));
      } else if (selectedItem.targetType === 'PROGRAM') {
        setData((prev) => ({
          ...prev,
          programs: (prev.programs || []).filter((p) => p.id !== selectedItem.id),
        }));
      } else {
        setData((prev) => ({
          ...prev,
          submissions: prev.submissions.filter((s) => s.id !== selectedItem.id),
        }));
      }
      setSelectedKey(null);
      onRefreshParent?.();
    } catch (err: any) {
      setModalError(err.message || 'خطا در خروج پرونده از کارتابل');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-l from-indigo-950 via-slate-900 to-slate-900 text-white rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-white">
              کارتابل اختصاصی مدیریت و دفتر تصمیم‌گیری
            </h2>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              پرونده‌های آماده و ارجاع‌شده توسط کارشناسان مددکاری از تمامی فرم‌ها در این کارتابل تجمیع می‌شوند تا جهت ارائه به مدیریت، تصویب مبلغ نهایی و صدور حواله رسمی بررسی گردند.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadCartable}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition cursor-pointer shrink-0 self-start sm:self-center"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>بروزرسانی کارتابل</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-xs font-medium text-slate-500 block">کل پرونده‌های کارتابل</span>
          <span className="text-2xl font-black text-slate-900 mt-1 block">
            {toPersianDigits(kpis.total)}
          </span>
        </div>
        <div className="bg-amber-50/70 p-4 rounded-2xl border border-amber-200 shadow-sm">
          <span className="text-xs font-semibold text-amber-800 block">منتظر تصویب مبلغ</span>
          <span className="text-2xl font-black text-amber-700 mt-1 block">
            {toPersianDigits(kpis.awaitingCount)}
          </span>
        </div>
        <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200 shadow-sm">
          <span className="text-xs font-semibold text-emerald-800 block">دارای مبلغ مصوب</span>
          <span className="text-2xl font-black text-emerald-700 mt-1 block">
            {toPersianDigits(kpis.approvedCount)}
          </span>
        </div>
        <div className="bg-indigo-50/70 p-4 rounded-2xl border border-indigo-200 shadow-sm">
          <span className="text-xs font-semibold text-indigo-800 block">جمع مبالغ پیشنهادی</span>
          <span className="text-base font-black text-indigo-950 mt-2 block truncate">
            {formatToman(kpis.totalProposedSum)} تومان
          </span>
          <span className="text-[10px] text-indigo-700 mt-0.5 block">
            از {toPersianDigits(kpis.proposedCount)} پرونده دارای پیشنهاد
          </span>
        </div>
        <div className="bg-teal-50/70 p-4 rounded-2xl border border-teal-200 shadow-sm">
          <span className="text-xs font-semibold text-teal-800 block">جمع مبالغ مصوب</span>
          <span className="text-base font-black text-teal-900 mt-2 block truncate">
            {formatToman(kpis.totalApprovedSum)} تومان
          </span>
          <span className="text-[10px] text-teal-700 mt-0.5 block">
            از {toPersianDigits(kpis.approvedCount)} پرونده مصوب
          </span>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative w-full lg:w-80">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="جستجوی نام، کد رهگیری، موبایل، فرم یا ارجاع‌دهنده..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { id: 'ALL', label: 'همه پرونده‌ها' },
            { id: 'AWAITING', label: 'منتظر تصویب' },
            { id: 'APPROVED', label: 'مصوب‌شده' },
            { id: 'PUBLIC', label: 'فرم عمومی' },
            { id: 'CUSTOM', label: 'فرم‌های اختصاصی' },
            { id: 'PROGRAM_FILTER', label: 'پروژه‌ها' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id as any)}
              className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                filterMode === tab.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-4">کد رهگیری و فرم</th>
                <th className="py-3.5 px-4">متقاضی و تماس</th>
                <th className="py-3.5 px-4">وضعیت بازرسی میدانی</th>
                <th className="py-3.5 px-4">بودجه پیشنهادی</th>
                <th className="py-3.5 px-4">مبلغ مصوب مدیریت</th>
                <th className="py-3.5 px-4">ارجاع به کارتابل</th>
                <th className="py-3.5 px-4 text-center">مشاهده / تصویب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    در حال بارگذاری پرونده‌های کارتابل مدیریت...
                  </td>
                </tr>
              ) : paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    پرونده‌ای در کارتابل مدیریت یافت نشد. کارشناسان می‌توانند از طریق دکمه «ارسال در کارتابل مدیریت» پرونده‌های آماده را به این بخش بفرستند.
                  </td>
                </tr>
              ) : (
                paginatedItems.map((item) => (
                  <tr key={item.key} className="hover:bg-indigo-50/30 transition">
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-extrabold text-slate-900 block">
                        {item.trackingCode}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          item.targetType === 'REQUEST'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : item.targetType === 'PROGRAM'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                        }`}
                      >
                        <FileText className="w-3 h-3" />
                        <span className="max-w-[160px] truncate">{item.formTitle}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{item.applicantName}</div>
                      {item.applicantPhone && (
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {toPersianDigits(item.applicantPhone)}
                        </div>
                      )}
                      {item.applicantNid && (
                        <div className="text-[10px] text-slate-400 font-mono">
                          کد ملی: {toPersianDigits(item.applicantNid)}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-bold ${getInspectionBadgeStyle(
                          item.inspectionStatus
                        )}`}
                      >
                        {item.inspectionStatus}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {item.proposedBudget !== null && item.proposedBudget !== undefined ? (
                        <span className="font-bold text-emerald-800 whitespace-nowrap block">
                          {formatToman(item.proposedBudget)} تومان
                        </span>
                      ) : (
                        <span className="text-slate-400">ثبت نشده</span>
                      )}
                      {item.paymentType && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                          نوع پرداخت: {item.paymentType}
                        </span>
                      )}
                      <BudgetNoteHoverCell
                        budget={item.proposedBudget}
                        note={item.proposedBudgetNote}
                      />
                    </td>
                    <td className="py-3.5 px-4">
                      {item.approvedAmount > 0 ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 font-extrabold text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{formatToman(item.approvedAmount)} تومان</span>
                          </span>
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            {item.statusLabel}
                          </span>
                        </div>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                          منتظر تصویب مدیریت
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-[11px] font-bold text-slate-800">
                        {item.sentToManagementBy || 'کارشناس'}
                      </div>
                      {item.sentToManagementAt && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {new Date(item.sentToManagementAt).toLocaleString('fa-IR', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => openModal(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[11px] transition cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{canApproveAmount ? 'بررسی و تصویب' : 'نمایش کامل'}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          totalItems={filteredItems.length}
          currentPage={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="پرونده در کارتابل"
        />
      </div>

      {/* Presentation & Management Approval Modal */}
      {selectedItem &&
        createPortal(
          <div className="fixed inset-0 z-[100] !m-0 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
            <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden">
              {/* Top Modal Header */}
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                    <Building className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm sm:text-base">
                      {selectedItem.applicantName} — {selectedItem.formTitle}
                    </h3>
                    <p className="text-[11px] text-slate-300 mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono">کد پیگیری: {selectedItem.trackingCode}</span>
                      <span>•</span>
                      <span>
                        ارجاع‌شده توسط:{' '}
                        <strong className="text-amber-300">
                          {selectedItem.sentToManagementBy || 'کارشناس'}
                        </strong>
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedKey(null)}
                  className="p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
                {/* Summary Strip: Inspection, Proposed Budget, Current Approved Amount */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                  <div>
                    <span className="text-[11px] text-slate-500 block">وضعیت بازرسی میدانی</span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 mt-1 rounded-full border text-[11px] font-bold ${getInspectionBadgeStyle(
                        selectedItem.inspectionStatus
                      )}`}
                    >
                      {selectedItem.inspectionStatus}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">بودجه پیشنهادی کارشناس</span>
                    <span className="font-extrabold text-sm text-emerald-800 mt-1 block">
                      {selectedItem.proposedBudget !== null && selectedItem.proposedBudget !== undefined
                        ? `${formatToman(selectedItem.proposedBudget)} تومان`
                        : 'تعیین نشده'}
                    </span>
                    {selectedItem.paymentType && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                        نوع پرداخت: {selectedItem.paymentType}
                      </span>
                    )}
                    {selectedItem.proposedBudgetNote && (
                      <p className="text-[11px] text-slate-600 mt-1 whitespace-pre-wrap">
                        {selectedItem.proposedBudgetNote}
                      </p>
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">مبلغ مصوب فعلی مدیریت</span>
                    <span className="font-black text-sm text-amber-800 mt-1 block">
                      {selectedItem.approvedAmount > 0
                        ? `${formatToman(selectedItem.approvedAmount)} تومان`
                        : 'هنوز مصوب نشده'}
                    </span>
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      وضعیت: {selectedItem.statusLabel}
                    </span>
                  </div>
                </div>

                {/* Full Form Data */}
                {selectedItem.targetType === 'REQUEST' ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white border border-slate-200 rounded-2xl p-4">
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.nameLabel}:</span>
                        <span className="font-bold text-slate-900">{selectedItem.raw.name}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.nidLabel}:</span>
                        <span className="font-bold font-mono text-slate-900">
                          {selectedItem.raw.nid ? toPersianDigits(selectedItem.raw.nid) : 'ثبت نشده'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.phoneLabel}:</span>
                        <span className="font-bold font-mono text-slate-900">
                          {selectedItem.raw.phone ? toPersianDigits(selectedItem.raw.phone) : 'ثبت نشده'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.guardianLabel}:</span>
                        <span className="font-bold text-slate-900">{selectedItem.raw.guardian || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.dependentsLabel}:</span>
                        <span className="font-bold text-slate-900">
                          {toPersianDigits(selectedItem.raw.dependents)} نفر
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.housingLabel}:</span>
                        <span className="font-bold text-slate-900">{selectedItem.raw.housing || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.catLabel}:</span>
                        <span className="font-bold text-emerald-800">{selectedItem.raw.cat || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{formSchema.builtin.requestedAmountLabel}:</span>
                        <span className="font-bold text-slate-900">
                          {selectedItem.raw.requestedAmount > 0
                            ? `${formatToman(selectedItem.raw.requestedAmount)} تومان`
                            : 'ثبت نشده'}
                        </span>
                      </div>
                    </div>

                    {selectedItem.raw.desc && selectedItem.raw.desc !== '-' && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                        <span className="font-bold text-slate-700 block mb-1">
                          {formSchema.builtin.descLabel}:
                        </span>
                        <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {selectedItem.raw.desc}
                        </p>
                      </div>
                    )}

                    {selectedItem.raw.address && selectedItem.raw.address !== '-' && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                        <span className="font-bold text-slate-700 block mb-1">
                          {formSchema.builtin.addressLabel}:
                        </span>
                        <p className="text-slate-800 whitespace-pre-wrap">{selectedItem.raw.address}</p>
                      </div>
                    )}

                    {(() => {
                      const merged = buildMergedFormFieldsForView(
                        formSchema.customFields,
                        parseSubmittedCustomFields(selectedItem.raw.customFields)
                      );
                      if (merged.length === 0) return null;
                      return (
                        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                          <h4 className="font-extrabold text-slate-800 border-b border-slate-200 pb-1.5">
                            تمامی فیلدهای تکمیلی و مدارک فرم
                          </h4>
                          <MergedFormFieldsView items={merged} />
                        </div>
                      );
                    })()}
                  </div>
                ) : selectedItem.targetType === 'PROGRAM' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white border border-slate-200 rounded-2xl p-4">
                      <div>
                        <span className="text-slate-500 block">عنوان پروژه:</span>
                        <span className="font-bold text-slate-900">{selectedItem.raw.title}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">دسته‌بندی:</span>
                        <span className="font-bold text-slate-900">
                          {selectedItem.raw.cat || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">وضعیت:</span>
                        <span className="font-bold text-slate-900">{selectedItem.statusLabel}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">بودجه درخواستی:</span>
                        <span className="font-bold font-mono text-slate-900">
                          {formatToman(selectedItem.raw.requestedBudget || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">بودجه مصوب:</span>
                        <span className="font-bold font-mono text-emerald-800">
                          {formatToman(selectedItem.raw.approvedBudget || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">پیشرفت:</span>
                        <span className="font-bold text-slate-900">
                          {toPersianDigits(selectedItem.raw.progressPercent || 0)}٪
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">مالک / ثبت‌کننده:</span>
                        <span className="font-bold text-slate-900">
                          {selectedItem.raw.ownerName || selectedItem.raw.ownerUsername || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">تاریخ شروع:</span>
                        <span className="font-bold text-slate-900">
                          {selectedItem.raw.startDate
                            ? toPersianDigits(selectedItem.raw.startDate)
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">تاریخ پایان:</span>
                        <span className="font-bold text-slate-900">
                          {selectedItem.raw.endDate
                            ? toPersianDigits(selectedItem.raw.endDate)
                            : '—'}
                        </span>
                      </div>
                    </div>
                    {selectedItem.raw.desc && (
                      <div className="bg-white border border-slate-200 rounded-2xl p-4">
                        <span className="text-slate-500 block mb-1">توضیحات پروژه:</span>
                        <p className="text-slate-800 whitespace-pre-wrap">{selectedItem.raw.desc}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedItem.raw.beneficiary && (
                      <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2 text-teal-900">
                        <div className="flex items-center gap-2 font-bold">
                          <UserCheck className="w-4 h-4 text-teal-700" />
                          <span>حساب کاربری مددجو: {selectedItem.raw.beneficiary.fullName}</span>
                        </div>
                        <span dir="ltr" className="font-mono font-bold">
                          {toPersianDigits(selectedItem.raw.beneficiary.phone)}
                        </span>
                      </div>
                    )}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                      <h4 className="font-extrabold text-slate-800 border-b border-slate-200 pb-1.5">
                        تمامی فیلدها و مشخصات ثبت‌شده در فرم
                      </h4>
                      <MergedFormFieldsView
                        items={buildMergedFormFieldsForView(
                          selectedItem.raw.formMeta?.fields,
                          selectedItem.raw.data
                        )}
                      />
                    </div>
                  </div>
                )}

                {/* Management Approval Form (Visible for users with approveManagementCartable or decideInbox) */}
                {canApproveAmount ? (
                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-300 space-y-3">
                    <div className="flex items-center justify-between border-b border-amber-200 pb-2">
                      <span className="font-extrabold text-amber-950 text-xs sm:text-sm">
                        تصویب مبلغ نهایی و تصمیم مدیریت
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-amber-950 mb-1">
                          مبلغ مصوب مدیریت (تومان)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={approvedInput}
                          onChange={(e) =>
                            setApprovedInput(formatBudgetInputWithCommas(e.target.value))
                          }
                          placeholder="مثلاً 10,000,000"
                          className="w-full px-3 py-2.5 rounded-xl border border-amber-400 bg-white outline-none font-mono dir-ltr text-right text-sm font-black focus:ring-2 focus:ring-amber-500"
                        />
                        {(() => {
                          const n = Number(
                            toEnglishDigits(approvedInput).replace(/,/g, '').trim()
                          );
                          if (approvedInput.trim() !== '' && !isNaN(n) && isFinite(n) && n > 0) {
                            return (
                              <span className="block text-[10px] text-amber-900 font-semibold mt-1">
                                معادل: {numberToPersianWords(Math.round(n))}
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          وضعیت پرونده پس از تصمیم
                        </label>
                        <select
                          value={statusInput}
                          onChange={(e) => setStatusInput(e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white outline-none font-bold focus:ring-2 focus:ring-amber-500"
                        >
                          {selectedItem.targetType === 'REQUEST'
                            ? Object.entries(PUBLIC_STATUS_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))
                            : Object.entries(CUSTOM_FORM_STATUS_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          یادداشت مصوبه / نمایش در چاپ حواله
                        </label>
                        <input
                          type="text"
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="مثلاً: مصوب مدیریت جهت پرداخت کمک‌هزینه..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          توضیح داخلی کارتابل مدیریت
                        </label>
                        <input
                          type="text"
                          value={managementNoteInput}
                          onChange={(e) => setManagementNoteInput(e.target.value)}
                          placeholder="یادداشت بین مسئول دفتر و کارشناس (اختیاری)..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none"
                        />
                      </div>
                    </div>

                    {modalError && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                        {modalError}
                      </div>
                    )}
                    {modalFeedback && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{modalFeedback}</span>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveApproval}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold shadow transition cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{saving ? 'در حال ثبت...' : 'تأیید و ثبت مبلغ مصوب'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
                    حالت نمایش برای ارائه به مدیریت: شما مجوز مشاهده کامل مشخصات این پرونده را دارید؛ تصویب مبلغ نهایی توسط کاربر دارای دسترسی «تصویب مبلغ در کارتابل مدیریت» انجام می‌شود.
                  </div>
                )}
              </div>

              {/* Footer Buttons */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const pCfg =
                      selectedItem.targetType === 'REQUEST'
                        ? parseFormPrintConfig(
                            formSchema.printConfig,
                            'حواله رسمی و برگ مصوبه کمیسیون مددکاری'
                          )
                        : selectedItem.targetType === 'PROGRAM'
                        ? parseFormPrintConfig(
                            null,
                            `برگ مشخصات پروژه ${selectedItem.formTitle}`
                          )
                        : parseFormPrintConfig(
                            selectedItem.raw.formMeta?.printConfig,
                            `حواله رسمی و برگ مشخصات ${selectedItem.formTitle}`
                          );
                    if (!pCfg.enabled) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => setPrintingActive(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition cursor-pointer"
                      >
                        <Printer className="w-4 h-4 text-amber-300" />
                        <span>{pCfg.buttonLabel || 'چاپ حواله رسمی'}</span>
                      </button>
                    );
                  })()}

                  {(canSendToCartable || canApproveAmount) && (
                    <button
                      type="button"
                      disabled={removing}
                      onClick={handleRemoveFromCartable}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>{removing ? 'در حال خروج...' : 'خروج از کارتابل مدیریت'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedKey(null)}
                  className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl cursor-pointer"
                >
                  بستن
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Official Print Voucher Sheet */}
      {selectedItem && (
        <PrintVoucherSheet
          active={printingActive}
          onAfterPrint={() => setPrintingActive(false)}
          config={config}
          printConfig={
            selectedItem.targetType === 'REQUEST'
              ? parseFormPrintConfig(
                  formSchema.printConfig,
                  'حواله رسمی و برگ مصوبه کمیسیون مددکاری'
                )
              : selectedItem.targetType === 'PROGRAM'
              ? parseFormPrintConfig(null, `برگ مشخصات پروژه ${selectedItem.formTitle}`)
              : parseFormPrintConfig(
                  selectedItem.raw.formMeta?.printConfig,
                  `حواله رسمی و برگ مشخصات ${selectedItem.formTitle}`
                )
          }
          formTitle={selectedItem.formTitle}
          trackingCode={selectedItem.trackingCode}
          createdAtLabel={
            selectedItem.createdAt
              ? new Date(selectedItem.createdAt).toLocaleDateString('fa-IR')
              : undefined
          }
          statusLabel={selectedItem.statusLabel}
          approvedAmount={selectedItem.approvedAmount}
          inspectionStatus={selectedItem.inspectionStatus}
          proposedBudget={selectedItem.proposedBudget}
          note={selectedItem.note}
          beneficiaryInfo={
            selectedItem.targetType === 'SUBMISSION' ? selectedItem.raw.beneficiary : undefined
          }
          rows={
            selectedItem.targetType === 'REQUEST'
              ? buildPublicRequestPrintableRows(selectedItem.raw, formSchema)
              : selectedItem.targetType === 'PROGRAM'
              ? [
                  { id: 'prg-title', label: 'عنوان پروژه', value: selectedItem.raw.title },
                  { id: 'prg-cat', label: 'دسته‌بندی', value: selectedItem.raw.cat || '—' },
                  {
                    id: 'prg-req',
                    label: 'بودجه درخواستی',
                    value: formatToman(selectedItem.raw.requestedBudget || 0),
                  },
                  {
                    id: 'prg-app',
                    label: 'بودجه مصوب',
                    value: formatToman(selectedItem.raw.approvedBudget || 0),
                  },
                  {
                    id: 'prg-owner',
                    label: 'مالک / ثبت‌کننده',
                    value:
                      selectedItem.raw.ownerName || selectedItem.raw.ownerUsername || '—',
                  },
                  { id: 'prg-start', label: 'تاریخ شروع', value: selectedItem.raw.startDate || '—' },
                  { id: 'prg-end', label: 'تاریخ پایان', value: selectedItem.raw.endDate || '—' },
                  {
                    id: 'prg-desc',
                    label: 'توضیحات',
                    value: selectedItem.raw.desc || '—',
                    fullWidth: true,
                  },
                ]
              : buildCustomSubmissionPrintableRows(
                  selectedItem.raw.formMeta?.fields,
                  selectedItem.raw.data
                )
          }
        />
      )}
    </div>
  );
};
