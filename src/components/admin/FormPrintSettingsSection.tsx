import React, { useMemo, useState } from 'react';
import {
  Printer,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckSquare,
  Square,
  RotateCcw,
  PenTool,
  Fingerprint,
  Stamp,
  Paperclip,
  Eye,
} from 'lucide-react';
import {
  FormPrintConfig,
  PrintSignatureBox,
  PrintableFieldOption,
  createDefaultFormPrintConfig,
  isFieldPrinted,
} from '../../utils/publicFormConfig';
import { toPersianDigits } from '../../utils/persian';

interface FormPrintSettingsSectionProps {
  value?: FormPrintConfig | null;
  defaultDocumentTitle?: string;
  availableFields: PrintableFieldOption[];
  onChange: (next: FormPrintConfig) => void;
  sectionNumberLabel?: string;
}

const QUICK_SIGNER_ROLES = [
  'متقاضی / مددجو',
  'کارشناس مددکاری',
  'بازرس میدانی',
  'مسئول امور مالی',
  'مدیریت مؤسسه',
  'معاونت اجرایی',
];

export const FormPrintSettingsSection: React.FC<FormPrintSettingsSectionProps> = ({
  value,
  defaultDocumentTitle = 'حواله رسمی و برگ مشخصات پرونده',
  availableFields,
  onChange,
  sectionNumberLabel,
}) => {
  const config: FormPrintConfig = useMemo(() => {
    if (!value) return createDefaultFormPrintConfig(defaultDocumentTitle);
    return {
      enabled: value.enabled !== false,
      buttonLabel: value.buttonLabel || 'چاپ حواله رسمی',
      documentTitle: value.documentTitle || defaultDocumentTitle,
      excludedFieldIds: Array.isArray(value.excludedFieldIds) ? value.excludedFieldIds : [],
      includedFileFieldIds: Array.isArray(value.includedFileFieldIds)
        ? value.includedFileFieldIds
        : [],
      signatureBoxes: Array.isArray(value.signatureBoxes) ? value.signatureBoxes : [],
    };
  }, [value, defaultDocumentTitle]);

  const [newSignerTitle, setNewSignerTitle] = useState('');

  const update = (patch: Partial<FormPrintConfig>) => {
    onChange({ ...config, ...patch });
  };

  const toggleField = (field: PrintableFieldOption) => {
    if (field.isFile) {
      const exists = config.includedFileFieldIds.includes(field.id);
      update({
        includedFileFieldIds: exists
          ? config.includedFileFieldIds.filter((x) => x !== field.id)
          : [...config.includedFileFieldIds, field.id],
      });
    } else {
      const isExcluded = config.excludedFieldIds.includes(field.id);
      update({
        excludedFieldIds: isExcluded
          ? config.excludedFieldIds.filter((x) => x !== field.id)
          : [...config.excludedFieldIds, field.id],
      });
    }
  };

  const selectAllNonFileFields = () => {
    update({
      excludedFieldIds: [],
      includedFileFieldIds: [],
    });
  };

  const clearAllFields = () => {
    update({
      excludedFieldIds: availableFields.filter((f) => !f.isFile).map((f) => f.id),
      includedFileFieldIds: [],
    });
  };

  const addSignatureBox = (presetTitle?: string) => {
    const cleanTitle = (presetTitle ?? newSignerTitle).trim() || 'سمت / امضاکننده جدید';
    const nextBox: PrintSignatureBox = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      subtitle: '',
      showSignature: true,
      showFingerprint: false,
      showStamp: false,
    };
    update({ signatureBoxes: [...config.signatureBoxes, nextBox] });
    if (!presetTitle) setNewSignerTitle('');
  };

  const updateSignatureBox = (id: string, patch: Partial<PrintSignatureBox>) => {
    update({
      signatureBoxes: config.signatureBoxes.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const moveSignatureBox = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= config.signatureBoxes.length) return;
    const next = [...config.signatureBoxes];
    const [item] = next.splice(idx, 1);
    next.splice(nextIdx, 0, item);
    update({ signatureBoxes: next });
  };

  const removeSignatureBox = (id: string) => {
    update({
      signatureBoxes: config.signatureBoxes.filter((b) => b.id !== id),
    });
  };

  const groupedFields = useMemo(() => {
    const groups = new Map<string, PrintableFieldOption[]>();
    for (const f of availableFields) {
      const g = f.groupLabel || 'سایر فیلدها';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(f);
    }
    return Array.from(groups.entries());
  }, [availableFields]);

  const checkedCount = availableFields.filter((f) =>
    isFieldPrinted(config, f.id, Boolean(f.isFile))
  ).length;

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <Printer className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-bold text-xs sm:text-sm text-slate-900">
              {sectionNumberLabel ? `${sectionNumberLabel} ` : ''}
              تنظیمات چاپ و حواله رسمی پرونده
            </h4>
            <p className="text-[11px] text-slate-600">
              عنوان دکمه چاپ، فیلدهای قابل چاپ و جایگاه‌های امضا، اثر انگشت و مهر پایین برگه A4 را برای این فرم شخصی‌سازی کنید.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
            className="rounded text-emerald-600"
          />
          <span>نمایش دکمه چاپ در پنجره جزئیات</span>
        </label>
      </div>

      {/* Button label & document header title */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            نام / متن دکمه چاپ در پنجره مشاهده (چشم)
          </label>
          <input
            type="text"
            value={config.buttonLabel}
            onChange={(e) => update({ buttonLabel: e.target.value })}
            placeholder="مثال: چاپ حواله رسمی"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">
            تیتر بالای برگه هنگام چاپ
          </label>
          <input
            type="text"
            value={config.documentTitle}
            onChange={(e) => update({ documentTitle: e.target.value })}
            placeholder={defaultDocumentTitle}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
      </div>

      {/* Select Printable Fields */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h5 className="font-bold text-xs text-slate-900">
              انتخاب فیلدهایی که در برگه چاپ نمایش داده شوند ({toPersianDigits(checkedCount)} از{' '}
              {toPersianDigits(availableFields.length)})
            </h5>
            <p className="text-[11px] text-slate-500">
              به‌صورت پیش‌فرض تمام فیلدهای متنی/اطلاعاتی تیک خورده‌اند و مدارک پیوست‌شده (آپلود فایل) تیک نخورده‌اند تا در چاپ نیایند.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={selectAllNonFileFields}
              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition cursor-pointer"
            >
              حالت پیش‌فرض (همه بجز پیوست‌ها)
            </button>
            <button
              type="button"
              onClick={clearAllFields}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition cursor-pointer"
            >
              لغو همه
            </button>
          </div>
        </div>

        {availableFields.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">
            هنوز فیلدی برای این فرم تعریف نشده است.
          </p>
        ) : (
          <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {groupedFields.map(([groupLabel, items]) => (
              <div key={groupLabel} className="space-y-1.5">
                <div className="text-[11px] font-extrabold text-slate-500 flex items-center gap-1.5">
                  <span>{groupLabel}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {items.map((field) => {
                    const checked = isFieldPrinted(config, field.id, Boolean(field.isFile));
                    return (
                      <label
                        key={field.id}
                        className={`flex items-start gap-2 px-2.5 py-2 rounded-xl border text-[11px] cursor-pointer transition ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-200 text-slate-900 font-semibold'
                            : field.isFile
                            ? 'bg-amber-50/50 border-amber-200/70 text-slate-600'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleField(field)}
                          className="mt-0.5 rounded text-emerald-600 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="block break-words leading-snug">{field.label}</span>
                          {field.isFile && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] text-amber-800 font-semibold">
                              <Paperclip className="w-2.5 h-2.5" />
                              <span>مدرک پیوست (پیش‌فرض حذف از چاپ)</span>
                            </span>
                          )}
                        </div>
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Signer Boxes Builder */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h5 className="font-bold text-xs text-slate-900">
              جایگاه‌های امضا، اثر انگشت و مهر پایین برگه ({toPersianDigits(config.signatureBoxes.length)} جایگاه)
            </h5>
            <p className="text-[11px] text-slate-500">
              برای هر سمت یا کاربر، مشخص کنید پایین برگه نیاز به کادر «امضا»، «اثر انگشت» یا «مهر» دارد؛ با فاصله و تراز مرتب چاپ می‌شوند.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              update({
                signatureBoxes: createDefaultFormPrintConfig(defaultDocumentTitle).signatureBoxes,
              })
            }
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-amber-800 font-semibold cursor-pointer self-start sm:self-center shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>بازگردانی ۳ جایگاه پیش‌فرض</span>
          </button>
        </div>

        {/* Add new signer input + quick role chips */}
        <div className="space-y-2">
          <div className="flex gap-2 text-xs">
            <input
              type="text"
              value={newSignerTitle}
              onChange={(e) => setNewSignerTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSignatureBox();
                }
              }}
              placeholder="عنوان سمت یا شخص جدید (مثلاً: کارشناس مددکاری، متقاضی، بازرس میدانی...)"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70 outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              type="button"
              onClick={() => addSignatureBox()}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold transition cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن جایگاه</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-500">افزودن سریع سمت:</span>
            {QUICK_SIGNER_ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => addSignatureBox(role)}
                className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-amber-100 hover:text-amber-900 text-slate-700 text-[10px] font-semibold transition cursor-pointer"
              >
                + {role}
              </button>
            ))}
          </div>
        </div>

        {/* Configured Signer Rows */}
        {config.signatureBoxes.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
            هیچ جایگاه امضایی تعریف نشده است. در صورت نیاز از کادر بالا جایگاه جدید اضافه کنید.
          </div>
        ) : (
          <div className="space-y-2">
            {config.signatureBoxes.map((box, idx) => (
              <div
                key={box.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      عنوان سمت / کاربر ({toPersianDigits(idx + 1)})
                    </label>
                    <input
                      type="text"
                      value={box.title}
                      onChange={(e) => updateSignatureBox(box.id, { title: e.target.value })}
                      placeholder="مثلاً: کارشناس مددکاری"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white outline-none font-bold text-slate-900 focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      زیرعنوان / نام یا توضیح (اختیاری)
                    </label>
                    <input
                      type="text"
                      value={box.subtitle || ''}
                      onChange={(e) => updateSignatureBox(box.id, { subtitle: e.target.value })}
                      placeholder="مثلاً: نام و نام خانوادگی / تاریخ"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white outline-none text-slate-700 focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                        box.showSignature
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={box.showSignature}
                        onChange={(e) =>
                          updateSignatureBox(box.id, { showSignature: e.target.checked })
                        }
                        className="rounded text-emerald-600"
                      />
                      <PenTool className="w-3 h-3" />
                      <span>امضا</span>
                    </label>

                    <label
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                        box.showFingerprint
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-900'
                          : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={box.showFingerprint}
                        onChange={(e) =>
                          updateSignatureBox(box.id, { showFingerprint: e.target.checked })
                        }
                        className="rounded text-indigo-600"
                      />
                      <Fingerprint className="w-3 h-3" />
                      <span>اثر انگشت</span>
                    </label>

                    <label
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                        box.showStamp
                          ? 'bg-amber-50 border-amber-300 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={box.showStamp}
                        onChange={(e) =>
                          updateSignatureBox(box.id, { showStamp: e.target.checked })
                        }
                        className="rounded text-amber-600"
                      />
                      <Stamp className="w-3 h-3" />
                      <span>مهر</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 border-r border-slate-200 pr-2">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSignatureBox(idx, -1)}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      title="انتقال به جلو"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.signatureBoxes.length - 1}
                      onClick={() => moveSignatureBox(idx, 1)}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                      title="انتقال به عقب"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSignatureBox(box.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                      title="حذف جایگاه"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Live Footer Spacing Preview */}
        {config.signatureBoxes.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
              <Eye className="w-3.5 h-3.5 text-amber-600" />
              <span>پیش‌نمایش چیدمان پایین برگه چاپی:</span>
            </div>
            <div
              className={`grid gap-3 ${
                config.signatureBoxes.length === 1
                  ? 'grid-cols-1 max-w-xs mx-auto'
                  : config.signatureBoxes.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {config.signatureBoxes.map((box) => {
                const items = [
                  box.showSignature ? 'امضا' : null,
                  box.showFingerprint ? 'اثر انگشت' : null,
                  box.showStamp ? 'مهر' : null,
                ].filter(Boolean) as string[];

                return (
                  <div
                    key={box.id}
                    className="rounded-xl border border-slate-300 bg-white p-2.5 text-center flex flex-col justify-between min-h-[82px]"
                  >
                    <div>
                      <div className="text-[11px] font-extrabold text-slate-900">{box.title}</div>
                      {box.subtitle && (
                        <div className="text-[10px] text-slate-500 mt-0.5">{box.subtitle}</div>
                      )}
                    </div>
                    <div className="mt-3 pt-1.5 border-t border-dashed border-slate-200 flex flex-wrap items-center justify-center gap-1.5">
                      {items.length > 0 ? (
                        items.map((lbl) => (
                          <span
                            key={lbl}
                            className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[9px] font-semibold text-slate-600"
                          >
                            محل {lbl}
                          </span>
                        ))
                      ) : (
                        <span className="text-[9px] text-slate-400">بدون کادر مشخص‌شده</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
