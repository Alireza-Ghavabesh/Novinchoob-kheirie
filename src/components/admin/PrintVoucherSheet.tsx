import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Building } from 'lucide-react';
import { AppConfig, BeneficiaryRequest } from '../../types';
import {
  CustomFormField,
  FormPrintConfig,
  PublicFormSchema,
  SubmittedCustomFieldValue,
  buildMergedFormFieldsForView,
  createDefaultFormPrintConfig,
  formatEntityRowSummary,
  isFieldPrinted,
  parseSubmittedCustomFields,
} from '../../utils/publicFormConfig';
import { formatToman, getTodayShamsi, numberToPersianWords, toPersianDigits } from '../../utils/persian';

export interface PrintableVoucherFieldRow {
  id: string;
  label: string;
  value: string;
  fullWidth?: boolean;
  isFile?: boolean;
  fileNames?: string[];
  items?: Array<Record<string, string>>;
}

interface PrintVoucherSheetProps {
  active: boolean;
  onAfterPrint: () => void;
  config?: AppConfig | null;
  printConfig?: FormPrintConfig | null;
  formTitle: string;
  trackingCode: string;
  createdAtLabel?: string;
  statusLabel?: string;
  approvedAmount?: number | null;
  inspectionStatus?: string | null;
  proposedBudget?: number | null;
  note?: string | null;
  beneficiaryInfo?: { fullName?: string | null; phone?: string | null } | null;
  rows: PrintableVoucherFieldRow[];
}

export const PrintVoucherSheet: React.FC<PrintVoucherSheetProps> = ({
  active,
  onAfterPrint,
  config,
  printConfig,
  formTitle,
  trackingCode,
  createdAtLabel,
  statusLabel,
  approvedAmount,
  inspectionStatus,
  proposedBudget,
  note,
  beneficiaryInfo,
  rows,
}) => {
  const effectiveCfg = printConfig || createDefaultFormPrintConfig();

  useEffect(() => {
    if (!active) return;
    document.body.classList.add('printing-voucher');

    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      document.body.classList.remove('printing-voucher');
      window.removeEventListener('afterprint', cleanup);
      onAfterPrint();
    };

    window.addEventListener('afterprint', cleanup);

    const timer = window.setTimeout(() => {
      try {
        window.print();
      } catch {
        cleanup();
      }
    }, 90);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('printing-voucher');
    };
  }, [active, onAfterPrint]);

  if (!active || typeof document === 'undefined') return null;

  const showTracking = isFieldPrinted(effectiveCfg, 'meta:trackingCode', false);
  const showStatus = isFieldPrinted(effectiveCfg, 'meta:status', false);
  const showInspection = isFieldPrinted(effectiveCfg, 'meta:inspectionStatus', false);
  const showProposedBudget = isFieldPrinted(effectiveCfg, 'meta:proposedBudget', false);
  const showBeneficiary = isFieldPrinted(effectiveCfg, 'meta:beneficiary', false);

  const printableRows = rows.filter((r) => isFieldPrinted(effectiveCfg, r.id, Boolean(r.isFile)));

  const signers = Array.isArray(effectiveCfg.signatureBoxes) ? effectiveCfg.signatureBoxes : [];

  const signerGridColsClass =
    signers.length <= 1
      ? 'grid-cols-1 max-w-sm mx-auto'
      : signers.length === 2
      ? 'grid-cols-2'
      : 'grid-cols-3';

  return createPortal(
    <div
      id="print-voucher-sheet"
      dir="rtl"
      className="hidden print:block text-slate-900 bg-white w-full"
    >
      {/* Top Official Header */}
      <div className="border-b-2 border-slate-900 pb-3.5 mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {config?.logoDataUrl ? (
            <img
              src={config.logoDataUrl}
              alt={config.instName || 'لوگو'}
              className="w-14 h-14 object-contain rounded-xl border border-slate-200 p-1 bg-white"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Building className="w-6 h-6" />
            </div>
          )}
          <div>
            <h1 className="text-base font-black text-slate-950 leading-tight">
              {config?.instName || 'مؤسسه خیریه حضرت ام‌البنین (س)'}
            </h1>
            <p className="text-xs font-bold text-slate-700 mt-0.5">
              {effectiveCfg.documentTitle || 'حواله رسمی و برگ مشخصات پرونده'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">عنوان فرم: {formTitle}</p>
          </div>
        </div>

        <div className="text-left text-[11px] space-y-1 shrink-0 border-r border-slate-200 pr-3">
          {showTracking && (
            <>
              <div>
                <span className="text-slate-500">کد رهگیری: </span>
                <span className="font-mono font-extrabold text-slate-950">{trackingCode}</span>
              </div>
              {createdAtLabel && (
                <div>
                  <span className="text-slate-500">تاریخ ثبت: </span>
                  <span className="font-semibold text-slate-800">{createdAtLabel}</span>
                </div>
              )}
            </>
          )}
          <div>
            <span className="text-slate-500">تاریخ چاپ: </span>
            <span className="font-semibold text-slate-800">
              {toPersianDigits(getTodayShamsi().formatted)}
            </span>
          </div>
        </div>
      </div>

      {/* Meta Summary Bar (Status / Approved Amount / Inspection / Proposed Budget) */}
      {(showStatus || showInspection || showProposedBudget || (showBeneficiary && beneficiaryInfo)) && (
        <div className="mb-4 rounded-xl border border-slate-300 bg-slate-50/70 p-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
            {showStatus && statusLabel && (
              <div>
                <span className="text-[10px] text-slate-500 block">وضعیت پرونده:</span>
                <span className="font-extrabold text-slate-950">{statusLabel}</span>
              </div>
            )}

            {showInspection && (
              <div>
                <span className="text-[10px] text-slate-500 block">وضعیت بازرسی میدانی:</span>
                <span className="font-bold text-slate-900">
                  {inspectionStatus || 'انجام نشده'}
                </span>
              </div>
            )}

            {showProposedBudget && (
              <div>
                <span className="text-[10px] text-slate-500 block">بودجه پیشنهادی کارشناس:</span>
                <span className="font-bold text-slate-900">
                  {proposedBudget !== null && proposedBudget !== undefined
                    ? `${formatToman(proposedBudget)} تومان`
                    : 'تعیین نشده'}
                </span>
              </div>
            )}

            {showBeneficiary && beneficiaryInfo && (beneficiaryInfo.fullName || beneficiaryInfo.phone) && (
              <div className="col-span-2 sm:col-span-3 pt-1.5 border-t border-slate-200/80 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] text-slate-500">حساب کاربری مددجو: </span>
                  <span className="font-bold text-slate-900">
                    {beneficiaryInfo.fullName || '—'}
                  </span>
                </div>
                {beneficiaryInfo.phone && (
                  <span dir="ltr" className="font-mono font-bold text-slate-800">
                    {toPersianDigits(beneficiaryInfo.phone)}
                  </span>
                )}
              </div>
            )}
          </div>

          {showStatus && typeof approvedAmount === 'number' && approvedAmount > 0 && (
            <div className="pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
              <div className="text-xs font-black text-slate-950">
                مبلغ مصوب قابل پرداخت:{' '}
                <span className="text-sm">{formatToman(approvedAmount)} تومان</span>
              </div>
              <div className="text-[11px] font-semibold text-slate-700">
                به حروف: {numberToPersianWords(approvedAmount)}
              </div>
            </div>
          )}

          {showStatus && note && note.trim() !== '' && (
            <div className="pt-1.5 border-t border-slate-200 text-[11px] text-slate-800">
              <span className="font-bold text-slate-600">یادداشت کمیسیون / کارشناس: </span>
              <span>{note}</span>
            </div>
          )}
        </div>
      )}

      {/* Main Fields Grid */}
      {printableRows.length > 0 && (
        <div className="mb-5">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {printableRows.map((row) => {
              const isWide =
                row.fullWidth ||
                (row.items && row.items.length > 0) ||
                (row.value && row.value.length > 55) ||
                row.value?.includes('\n');

              return (
                <div
                  key={row.id}
                  style={{ breakInside: 'avoid' }}
                  className={`rounded-lg border border-slate-300 px-3 py-2 bg-white ${
                    isWide ? 'col-span-2' : 'col-span-1'
                  }`}
                >
                  <div className="text-[10px] font-bold text-slate-500 mb-0.5">{row.label}</div>

                  {row.items && row.items.length > 0 ? (
                    <div className="space-y-1 mt-1">
                      {row.items.map((itemRow, rIdx) => (
                        <div
                          key={rIdx}
                          className="text-[11px] font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded px-2 py-1"
                        >
                          {formatEntityRowSummary(itemRow, rIdx)}
                        </div>
                      ))}
                    </div>
                  ) : row.isFile ? (
                    <div className="text-[11px] font-semibold text-slate-800">
                      {row.fileNames && row.fileNames.length > 0
                        ? row.fileNames.join(' ، ')
                        : row.value || 'فایلی پیوست نشده'}
                    </div>
                  ) : (
                    <div className="text-[11px] font-bold text-slate-950 whitespace-pre-wrap leading-relaxed break-words">
                      {row.value && row.value.trim() !== '' ? row.value : 'ثبت نشده'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clean Spaced Signature / Fingerprint / Stamp Section */}
      {signers.length > 0 && (
        <div style={{ breakInside: 'avoid' }} className="mt-6 pt-4 border-t-2 border-dashed border-slate-300">
          <div className={`grid ${signerGridColsClass} gap-4`}>
            {signers.map((box) => {
              const slots: Array<{ key: string; label: string; kind: 'sig' | 'fp' | 'stamp' }> = [];
              if (box.showSignature) slots.push({ key: 'sig', label: 'امضا', kind: 'sig' });
              if (box.showFingerprint) slots.push({ key: 'fp', label: 'اثر انگشت', kind: 'fp' });
              if (box.showStamp) slots.push({ key: 'stamp', label: 'مهر', kind: 'stamp' });

              return (
                <div
                  key={box.id}
                  style={{ breakInside: 'avoid' }}
                  className="rounded-xl border border-slate-400 px-3 py-2.5 text-center flex flex-col justify-between min-h-[115px] bg-white"
                >
                  <div>
                    <div className="text-xs font-extrabold text-slate-950">{box.title}</div>
                    {box.subtitle && (
                      <div className="text-[10px] text-slate-600 mt-0.5">{box.subtitle}</div>
                    )}
                  </div>

                  {slots.length > 0 ? (
                    <div
                      className={`mt-3 grid gap-2 ${
                        slots.length === 1
                          ? 'grid-cols-1'
                          : slots.length === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-3'
                      }`}
                    >
                      {slots.map((slot) => (
                        <div
                          key={slot.key}
                          className="border border-dashed border-slate-300 rounded-lg h-16 flex flex-col items-center justify-end pb-1 px-1"
                        >
                          <span className="text-[9px] font-semibold text-slate-500">
                            محل {slot.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="h-14" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Institution Footer Contact */}
      {(config?.phone || config?.address) && (
        <div className="mt-4 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
          {config.address && <span>نشانی: {config.address}</span>}
          {config.phone && (
            <span dir="ltr" className="font-mono">
              تلفن: {toPersianDigits(config.phone)}
            </span>
          )}
        </div>
      )}
    </div>,
    document.body
  );
};

export function buildPublicRequestPrintableRows(
  req: BeneficiaryRequest,
  schema: PublicFormSchema
): PrintableVoucherFieldRow[] {
  const b = schema.builtin;
  const rows: PrintableVoucherFieldRow[] = [];

  if (b.showName) {
    rows.push({
      id: 'builtin:name',
      label: b.nameLabel || 'نام و نام خانوادگی متقاضی',
      value: req.name || 'ثبت نشده',
    });
  }
  if (b.showNid) {
    rows.push({
      id: 'builtin:nid',
      label: b.nidLabel || 'کد ملی',
      value: req.nid ? toPersianDigits(req.nid) : 'ثبت نشده',
    });
  }
  if (b.showPhone) {
    rows.push({
      id: 'builtin:phone',
      label: b.phoneLabel || 'شماره تلفن همراه',
      value: req.phone ? toPersianDigits(req.phone) : 'ثبت نشده',
    });
  }
  if (b.showBirthDate || (req.birthDate && req.birthDate !== '-')) {
    rows.push({
      id: 'builtin:birthDate',
      label: b.birthDateLabel || 'تاریخ تولد',
      value: req.birthDate && req.birthDate !== '-' ? toPersianDigits(req.birthDate) : 'ثبت نشده',
    });
  }
  if (b.showGuardian || (req.guardian && req.guardian !== '-')) {
    rows.push({
      id: 'builtin:guardian',
      label: b.guardianLabel || 'وضعیت سرپرستی خانوار',
      value: req.guardian && req.guardian !== '-' ? req.guardian : 'ثبت نشده',
    });
  }
  if (b.showDependents || req.dependents > 0) {
    rows.push({
      id: 'builtin:dependents',
      label: b.dependentsLabel || 'تعداد افراد تحت تکفل',
      value: `${toPersianDigits(req.dependents)} نفر`,
    });
  }
  if (b.showHousing || (req.housing && req.housing !== '-')) {
    rows.push({
      id: 'builtin:housing',
      label: b.housingLabel || 'وضعیت محل سکونت',
      value: req.housing && req.housing !== '-' ? req.housing : 'ثبت نشده',
    });
  }
  if (b.showCat) {
    rows.push({
      id: 'builtin:cat',
      label: b.catLabel || 'دسته‌بندی موضوع نیاز',
      value: req.cat || 'ثبت نشده',
    });
  }
  if (b.showRequestedAmount || req.requestedAmount > 0) {
    rows.push({
      id: 'builtin:requestedAmount',
      label: b.requestedAmountLabel || 'مبلغ تخمینی مورد نیاز',
      value:
        req.requestedAmount > 0 ? `${formatToman(req.requestedAmount)} تومان` : 'ثبت نشده',
    });
  }
  if (b.showDesc || (req.desc && req.desc !== '-')) {
    rows.push({
      id: 'builtin:desc',
      label: b.descLabel || 'شرح تفصیلی مشکل',
      value: req.desc && req.desc !== '-' ? req.desc : 'ثبت نشده',
      fullWidth: true,
    });
  }
  if (b.showAddress || (req.address && req.address !== '-')) {
    rows.push({
      id: 'builtin:address',
      label: b.addressLabel || 'آدرس دقیق محل سکونت',
      value: req.address && req.address !== '-' ? req.address : 'ثبت نشده',
      fullWidth: true,
    });
  }

  const merged = buildMergedFormFieldsForView(
    schema.customFields,
    parseSubmittedCustomFields(req.customFields)
  );
  for (const item of merged) {
    if (item.isSection) continue;
    rows.push({
      id: item.fieldId || item.key,
      label: item.label,
      value:
        item.type === 'currency' && item.value && !isNaN(Number(item.value))
          ? `${formatToman(Number(item.value))} تومان`
          : item.value || '',
      fullWidth: item.type === 'textarea' || item.type === 'entity_list',
      isFile: item.type === 'file',
      fileNames: item.files.map((f, idx) => f.fileName || `فایل پیوست ${idx + 1}`),
      items: item.items,
    });
  }

  return rows;
}

export function buildCustomSubmissionPrintableRows(
  formFields: CustomFormField[] | undefined | null,
  submittedData: SubmittedCustomFieldValue[] | undefined | null
): PrintableVoucherFieldRow[] {
  const merged = buildMergedFormFieldsForView(formFields, submittedData);
  const rows: PrintableVoucherFieldRow[] = [];

  for (const item of merged) {
    if (item.isSection) continue;
    rows.push({
      id: item.fieldId || item.key,
      label: item.label,
      value:
        item.type === 'currency' && item.value && !isNaN(Number(item.value))
          ? `${formatToman(Number(item.value))} تومان`
          : item.value || '',
      fullWidth: item.type === 'textarea' || item.type === 'entity_list',
      isFile: item.type === 'file',
      fileNames: item.files.map((f, idx) => f.fileName || `فایل پیوست ${idx + 1}`),
      items: item.items,
    });
  }

  return rows;
}
