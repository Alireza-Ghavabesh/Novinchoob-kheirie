import React, { useState, useRef, useEffect } from 'react';
import {
  Plus,
  Trash2,
  Layers,
  ChevronDown,
  Check,
  Upload,
  FileText,
  ExternalLink,
  AlertCircle,
  Calendar,
  CreditCard,
  Banknote,
  Smartphone,
} from 'lucide-react';
import {
  CustomFormField,
  EntityDefinition,
  EntitySubField,
  SubmittedCustomFieldValue,
  SubmittedFileItem,
  formatBytesCompact,
  formatEntityRowSummary,
  getSubmittedFiles,
} from '../utils/publicFormConfig';
import { toEnglishDigits, toPersianDigits } from '../utils/persian';
import { api } from '../services/api';
import { ShamsiDatePicker } from './ShamsiDatePicker';

export type DynamicFormValuesMap = Record<string, any>;

function normalizeMultiArray(rawVal: any): string[] {
  if (Array.isArray(rawVal)) {
    return rawVal.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof rawVal === 'string' && rawVal.trim()) {
    return [rawVal.trim()];
  }
  return [];
}

function normalizeUploadedFiles(rawVal: any): SubmittedFileItem[] {
  if (Array.isArray(rawVal)) {
    return rawVal.filter((f): f is SubmittedFileItem => Boolean(f && typeof f === 'object' && f.fileUrl));
  }
  if (rawVal && typeof rawVal === 'object' && rawVal.fileUrl) {
    return [rawVal as SubmittedFileItem];
  }
  return [];
}

/**
 * Validates and extracts structured SubmittedCustomFieldValue[] from active form fields and state values.
 * Returns { error } if any required field or entity sub-field fails validation, or { values }.
 */
export function validateAndExtractCustomFields(
  fields: CustomFormField[],
  values: DynamicFormValuesMap,
  entities: EntityDefinition[]
): { error?: string; values: SubmittedCustomFieldValue[] } {
  const activeFields = fields.filter((f) => f.enabled !== false);
  const result: SubmittedCustomFieldValue[] = [];

  for (const field of activeFields) {
    if (field.type === 'section') continue;
    const rawVal = values[field.id];

    if (field.type === 'file') {
      const filesList = normalizeUploadedFiles(rawVal);
      if (field.required && filesList.length === 0) {
        return { error: `لطفاً فایل مربوط به «${field.label}» را بارگذاری نمایید.`, values: [] };
      }
      if (field.maxFiles && field.maxFiles > 0 && filesList.length > field.maxFiles) {
        return {
          error: `تعداد فایل‌های آپلودشده در «${field.label}» نباید بیشتر از ${toPersianDigits(field.maxFiles)} فایل باشد.`,
          values: [],
        };
      }
      if (field.maxFileSizeMB && field.maxFileSizeMB > 0) {
        const maxSingleBytes = field.maxFileSizeMB * 1024 * 1024;
        const oversized = filesList.find((f) => (f.fileSize || 0) > maxSingleBytes);
        if (oversized) {
          return {
            error: `حجم فایل «${oversized.fileName || 'پیوست'}» در «${field.label}» بیشتر از سقف ${toPersianDigits(field.maxFileSizeMB)} مگابایت است.`,
            values: [],
          };
        }
      }
      const totalBytes = filesList.reduce((sum, f) => sum + (Number(f.fileSize) || 0), 0);
      if (field.maxTotalSizeMB && field.maxTotalSizeMB > 0 && totalBytes > field.maxTotalSizeMB * 1024 * 1024) {
        return {
          error: `مجموع حجم فایل‌های «${field.label}» بیشتر از سقف مجاز (${toPersianDigits(field.maxTotalSizeMB)} مگابایت) است.`,
          values: [],
        };
      }
      if (filesList.length > 0) {
        const primary = filesList[0];
        result.push({
          id: field.id,
          label: field.label,
          type: 'file',
          value:
            filesList.length === 1
              ? primary.fileName || 'فایل پیوست‌شده'
              : `${toPersianDigits(filesList.length)} فایل پیوست‌شده (${filesList.map((f) => f.fileName || 'فایل').join('، ')})`,
          fileUrl: primary.fileUrl,
          fileName: primary.fileName,
          fileSize: totalBytes || primary.fileSize,
          mimeType: primary.mimeType,
          files: filesList,
        });
      }
    } else if (field.type === 'checkbox') {
      const checked = Boolean(rawVal);
      if (field.required && !checked) {
        return { error: `لطفاً گزینه «${field.label}» را تایید نمایید.`, values: [] };
      }
      result.push({
        id: field.id,
        label: field.label,
        type: field.type,
        value: checked ? 'بله' : 'خیر',
      });
    } else if (field.type === 'select') {
      if (field.multiple) {
        const selected = normalizeMultiArray(rawVal).filter((v) =>
          (field.options || []).includes(v)
        );
        if (field.required && selected.length === 0) {
          return {
            error: `لطفاً حداقل یک گزینه برای «${field.label}» انتخاب نمایید.`,
            values: [],
          };
        }
        if (selected.length > 0) {
          result.push({
            id: field.id,
            label: field.label,
            type: field.type,
            value: selected.join('، '),
          });
        }
      } else {
        const val = String(rawVal ?? field.options?.[0] ?? '').trim();
        if (field.required && !val) {
          return { error: `لطفاً «${field.label}» را انتخاب نمایید.`, values: [] };
        }
        if (val) {
          result.push({
            id: field.id,
            label: field.label,
            type: field.type,
            value: val,
          });
        }
      }
    } else if (field.type === 'entity_select') {
      const options = resolveEntitySelectOptions(field, fields, values, entities);
      const entity = entities.find((e) => e.id === field.entityId);
      if (field.multiple) {
        const selected = normalizeMultiArray(rawVal).filter((v) => options.includes(v));
        if (field.required && selected.length === 0) {
          return {
            error: `لطفاً حداقل یک مورد برای «${field.label}» انتخاب نمایید.`,
            values: [],
          };
        }
        if (selected.length > 0) {
          result.push({
            id: field.id,
            label: field.label,
            type: field.type,
            value: selected.join('، '),
            entityId: field.entityId,
            entityName: entity?.name,
          });
        }
      } else {
        const val = String(rawVal ?? options[0] ?? '').trim();
        if (field.required && !val) {
          return { error: `لطفاً یک مورد برای «${field.label}» انتخاب نمایید.`, values: [] };
        }
        if (val) {
          result.push({
            id: field.id,
            label: field.label,
            type: field.type,
            value: val,
            entityId: field.entityId,
            entityName: entity?.name,
          });
        }
      }
    } else if (field.type === 'entity_list') {
      const entity = entities.find((e) => e.id === field.entityId);
      const rows: Array<Record<string, any>> = Array.isArray(rawVal) ? rawVal : [];

      if (field.required && rows.length === 0) {
        return {
          error: `لطفاً حداقل یک مورد در بخش «${field.label}» اضافه نمایید.`,
          values: [],
        };
      }

      const formattedRows: Array<Record<string, string>> = [];
      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx] || {};
        const labeledRow: Record<string, string> = {};
        if (entity && entity.fields.length > 0) {
          for (const sub of entity.fields) {
            const subRaw = row[sub.id];
            if (sub.type === 'checkbox') {
              const checked = Boolean(subRaw);
              if (sub.required && !checked) {
                return {
                  error: `در ردیف ${toPersianDigits(rIdx + 1)} از «${field.label}»، تایید «${sub.label}» الزامی است.`,
                  values: [],
                };
              }
              labeledRow[sub.label] = checked ? 'بله' : 'خیر';
            } else if (sub.type === 'select') {
              if (sub.multiple) {
                const selectedSub = normalizeMultiArray(subRaw).filter((v) =>
                  (sub.options || []).includes(v)
                );
                if (sub.required && selectedSub.length === 0) {
                  return {
                    error: `در ردیف ${toPersianDigits(rIdx + 1)} از «${field.label}»، انتخاب حداقل یک گزینه برای «${sub.label}» الزامی است.`,
                    values: [],
                  };
                }
                labeledRow[sub.label] = selectedSub.join('، ');
              } else {
                const sVal = String(subRaw ?? sub.options?.[0] ?? '').trim();
                if (sub.required && !sVal) {
                  return {
                    error: `در ردیف ${toPersianDigits(rIdx + 1)} از «${field.label}»، انتخاب «${sub.label}» الزامی است.`,
                    values: [],
                  };
                }
                labeledRow[sub.label] = sVal;
              }
            } else {
              const sVal = String(subRaw ?? '').trim();
              if (sub.required && !sVal) {
                return {
                  error: `در ردیف ${toPersianDigits(rIdx + 1)} از «${field.label}»، تکمیل «${sub.label}» الزامی است.`,
                  values: [],
                };
              }
              labeledRow[sub.label] = sVal;
            }
          }
        } else {
          const fallbackVal = String(row._text ?? '').trim();
          if (field.required && !fallbackVal) {
            return {
              error: `ردیف ${toPersianDigits(rIdx + 1)} در بخش «${field.label}» خالی است.`,
              values: [],
            };
          }
          labeledRow['عنوان'] = fallbackVal;
        }
        formattedRows.push(labeledRow);
      }

      if (formattedRows.length > 0 || field.required) {
        result.push({
          id: field.id,
          label: field.label,
          type: 'entity_list',
          value:
            formattedRows.length > 0
              ? `${toPersianDigits(formattedRows.length)} مورد ثبت شده`
              : 'بدون مورد',
          entityId: field.entityId,
          entityName: entity?.name,
          items: formattedRows,
        });
      }
    } else if (field.type === 'national_id') {
      const val = toEnglishDigits(String(rawVal ?? '').trim()).replace(/\s+/g, '');
      if (field.required && !val) {
        return { error: `لطفاً فیلد «${field.label}» را تکمیل نمایید.`, values: [] };
      }
      if (val && !/^\d{10}$/.test(val)) {
        return {
          error: `مقدار واردشده برای «${field.label}» باید دقیقاً ۱۰ رقم عددی باشد.`,
          values: [],
        };
      }
      if (val) {
        result.push({ id: field.id, label: field.label, type: field.type, value: val });
      }
    } else if (field.type === 'phone') {
      const val = toEnglishDigits(String(rawVal ?? '').trim()).replace(/[\s-]/g, '');
      if (field.required && !val) {
        return { error: `لطفاً فیلد «${field.label}» را تکمیل نمایید.`, values: [] };
      }
      if (val && !/^\+?\d{10,13}$/.test(val)) {
        return {
          error: `شماره تماس واردشده در «${field.label}» معتبر نیست (مانند 09123456789).`,
          values: [],
        };
      }
      if (val) {
        result.push({ id: field.id, label: field.label, type: field.type, value: val });
      }
    } else if (field.type === 'currency') {
      const digits = toEnglishDigits(String(rawVal ?? '')).replace(/\D/g, '');
      if (field.required && !digits) {
        return { error: `لطفاً مبلغ مربوط به «${field.label}» را وارد نمایید.`, values: [] };
      }
      if (digits) {
        const num = Number(digits);
        const formatted = Number.isFinite(num)
          ? `${toPersianDigits(num.toLocaleString('en-US'))} تومان`
          : digits;
        result.push({ id: field.id, label: field.label, type: field.type, value: formatted });
      }
    } else {
      const val = String(rawVal ?? '').trim();
      if (field.required && !val) {
        return { error: `لطفاً فیلد «${field.label}» را تکمیل نمایید.`, values: [] };
      }
      if (val) {
        result.push({
          id: field.id,
          label: field.label,
          type: field.type,
          value: val,
        });
      }
    }
  }

  return { values: result };
}

/**
 * Hydrates DynamicFormValuesMap from an existing SubmittedCustomFieldValue[] array for editing.
 */
export function hydrateValuesFromSubmission(
  fields: CustomFormField[],
  submittedData: SubmittedCustomFieldValue[],
  entities: EntityDefinition[]
): DynamicFormValuesMap {
  const map: DynamicFormValuesMap = {};
  const byId = new Map<string, SubmittedCustomFieldValue>();
  for (const item of submittedData || []) {
    if (item?.id) byId.set(item.id, item);
  }

  for (const field of fields || []) {
    const saved = byId.get(field.id) || (submittedData || []).find((d) => d.label === field.label);
    if (!saved) continue;

    if (field.type === 'checkbox') {
      map[field.id] = saved.value === 'بله' || saved.value === 'true';
    } else if (field.type === 'file') {
      const savedFiles = getSubmittedFiles(saved);
      if (savedFiles.length > 0) {
        map[field.id] = savedFiles;
      }
    } else if (field.type === 'select' || field.type === 'entity_select') {
      if (field.multiple) {
        map[field.id] = String(saved.value || '')
          .split('،')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        map[field.id] = String(saved.value || '');
      }
    } else if (field.type === 'entity_list') {
      const entity = entities.find((e) => e.id === field.entityId);
      const savedRows = Array.isArray(saved.items) ? saved.items : [];
      map[field.id] = savedRows.map((labeledRow) => {
        const rowObj: Record<string, any> = {};
        if (entity && entity.fields.length > 0) {
          for (const sub of entity.fields) {
            const rawSubVal = labeledRow[sub.label];
            if (sub.type === 'checkbox') {
              rowObj[sub.id] = rawSubVal === 'بله' || rawSubVal === 'true';
            } else if (sub.type === 'select' && sub.multiple) {
              rowObj[sub.id] = String(rawSubVal || '')
                .split('،')
                .map((s) => s.trim())
                .filter(Boolean);
            } else {
              rowObj[sub.id] = String(rawSubVal ?? '');
            }
          }
        } else {
          rowObj._text = String(labeledRow['عنوان'] ?? Object.values(labeledRow)[0] ?? '');
        }
        return rowObj;
      });
    } else if (field.type === 'currency') {
      map[field.id] = toEnglishDigits(String(saved.value ?? '')).replace(/\D/g, '');
    } else {
      map[field.id] = String(saved.value ?? '');
    }
  }
  return map;
}

export function resolveEntitySelectOptions(
  field: CustomFormField,
  allFields: CustomFormField[],
  values: DynamicFormValuesMap,
  entities: EntityDefinition[]
): string[] {
  const entity = entities.find((e) => e.id === field.entityId);
  if (!entity) return [];

  const source = field.entitySelectSource || 'both';
  const options: string[] = [];

  if (source === 'catalog' || source === 'both') {
    for (const item of entity.catalogItems || []) {
      if (item && !options.includes(item)) options.push(item);
    }
  }

  if (source === 'form_rows' || source === 'both') {
    const matchingListFields = allFields.filter(
      (f) => f.enabled !== false && f.type === 'entity_list' && f.entityId === entity.id
    );
    for (const listField of matchingListFields) {
      const rows: Array<Record<string, any>> = Array.isArray(values[listField.id])
        ? values[listField.id]
        : [];
      rows.forEach((row, idx) => {
        const labeled: Record<string, string> = {};
        entity.fields.forEach((sub) => {
          const val =
            sub.type === 'checkbox'
              ? row[sub.id]
                ? 'بله'
                : 'خیر'
              : sub.type === 'select'
              ? sub.multiple
                ? normalizeMultiArray(row[sub.id]).join('، ')
                : String(row[sub.id] ?? sub.options?.[0] ?? '')
              : String(row[sub.id] ?? '');
          if (val.trim()) labeled[sub.label] = val;
        });
        const label =
          Object.keys(labeled).length > 0
            ? formatEntityRowSummary(labeled, idx)
            : `${entity.singularLabel || entity.name} ${toPersianDigits(idx + 1)}`;
        if (!options.includes(label)) options.push(label);
      });
    }
  }

  return options;
}

function buildDefaultEntityRow(entity?: EntityDefinition): Record<string, any> {
  const row: Record<string, any> = {};
  if (!entity) return row;
  for (const sub of entity.fields) {
    if (sub.type === 'select') {
      row[sub.id] = sub.multiple ? [] : sub.options?.[0] || '';
    } else if (sub.type === 'checkbox') {
      row[sub.id] = false;
    } else {
      row[sub.id] = '';
    }
  }
  return row;
}

interface MultiSelectDropdownProps {
  options: string[];
  selected: string[];
  onChange: (nextSelected: string[]) => void;
  placeholder?: string;
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  options,
  selected,
  onChange,
  placeholder = 'انتخاب یک یا چند گزینه...',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const toggleOption = (opt: string) => {
    if (selected.includes(opt)) {
      onChange(selected.filter((item) => item !== opt));
    } else {
      onChange([...selected, opt]);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full px-3.5 py-2.5 rounded-xl border text-xs bg-white text-right flex items-center justify-between gap-2 transition cursor-pointer ${
          open
            ? 'border-emerald-500 ring-2 ring-emerald-500/30'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
          {selected.length === 0 ? (
            <span className="text-slate-400">{placeholder}</span>
          ) : (
            selected.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold text-[11px]"
              >
                <span>{item}</span>
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-slate-400">
          {selected.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
              {toPersianDigits(selected.length)}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 transition-transform ${open ? 'rotate-180 text-emerald-600' : ''}`}
          />
        </div>
      </button>

      {open && (
        <div className="absolute z-30 mt-1.5 w-full bg-white rounded-xl border border-slate-200 shadow-lg max-h-52 overflow-y-auto p-1.5 space-y-1">
          {options.map((opt) => {
            const isChecked = selected.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => toggleOption(opt)}
                className={`w-full px-2.5 py-2 rounded-lg text-xs text-right flex items-center justify-between gap-2 transition cursor-pointer ${
                  isChecked
                    ? 'bg-emerald-50 text-emerald-900 font-bold'
                    : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <span className="truncate">{opt}</span>
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                    isChecked
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {isChecked && <Check className="w-3 h-3" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface DynamicFieldRendererProps {
  fields: CustomFormField[];
  values: DynamicFormValuesMap;
  entities: EntityDefinition[];
  onChange: (nextValues: DynamicFormValuesMap) => void;
  compact?: boolean;
  maxFileSizeMB?: number;
  uploadContext?: { formId?: string; formSlug?: string; source?: string };
}

export const DynamicFieldRenderer: React.FC<DynamicFieldRendererProps> = ({
  fields,
  values,
  entities,
  onChange,
  compact = false,
  maxFileSizeMB = 5,
  uploadContext,
}) => {
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null);
  const [fileUploadErrors, setFileUploadErrors] = useState<Record<string, string>>({});

  const activeFields = fields.filter((f) => f.enabled !== false);
  if (activeFields.length === 0) return null;

  const setFieldValue = (fieldId: string, val: any) => {
    onChange({ ...values, [fieldId]: val });
  };

  const handleFilesSelect = async (
    field: CustomFormField,
    fileList: FileList | null,
    replaceExisting = false
  ) => {
    if (!fileList || fileList.length === 0) return;
    const fieldId = field.id;
    setFileUploadErrors((prev) => ({ ...prev, [fieldId]: '' }));

    const currentFiles = replaceExisting ? [] : normalizeUploadedFiles(values[fieldId]);
    const selectedFiles = Array.from(fileList);

    const fieldMaxCount =
      field.maxFiles && field.maxFiles > 0 ? field.maxFiles : undefined;
    const fieldSingleMB =
      field.maxFileSizeMB && field.maxFileSizeMB > 0 ? field.maxFileSizeMB : undefined;
    const fieldTotalMB =
      field.maxTotalSizeMB && field.maxTotalSizeMB > 0 ? field.maxTotalSizeMB : undefined;
    const technicalCeilingMB = 25;

    let runningFiles = [...currentFiles];
    let runningTotalBytes = runningFiles.reduce((sum, item) => sum + (item.fileSize || 0), 0);

    setUploadingFieldId(fieldId);
    try {
      for (const file of selectedFiles) {
        if (fieldMaxCount && runningFiles.length >= fieldMaxCount) {
          setFileUploadErrors((prev) => ({
            ...prev,
            [fieldId]: `حداکثر تعداد فایل مجاز (${toPersianDigits(fieldMaxCount)} فایل) تکمیل شده است.`,
          }));
          break;
        }

        const effectiveSingleLimitMB = fieldSingleMB ?? technicalCeilingMB;
        if (file.size > effectiveSingleLimitMB * 1024 * 1024) {
          const actualMb = (file.size / (1024 * 1024)).toFixed(2);
          setFileUploadErrors((prev) => ({
            ...prev,
            [fieldId]: `حجم فایل «${file.name}» (${toPersianDigits(actualMb)} مگابایت) بیشتر از سقف مجاز هر فایل (${toPersianDigits(effectiveSingleLimitMB)} مگابایت) است.`,
          }));
          continue;
        }

        if (fieldTotalMB && runningTotalBytes + file.size > fieldTotalMB * 1024 * 1024) {
          const actualTotalMb = ((runningTotalBytes + file.size) / (1024 * 1024)).toFixed(2);
          setFileUploadErrors((prev) => ({
            ...prev,
            [fieldId]: `با افزودن «${file.name}»، حجم مجموع فایل‌ها (${toPersianDigits(actualTotalMb)} مگابایت) از سقف مجاز (${toPersianDigits(fieldTotalMB)} مگابایت) بیشتر می‌شود.`,
          }));
          continue;
        }

        const uploaded = await api.uploadFile(file, {
          ...uploadContext,
          fieldId,
        });
        runningFiles = [
          ...runningFiles,
          {
            fileUrl: uploaded.url,
            fileName: uploaded.name,
            fileSize: uploaded.size,
            mimeType: uploaded.mimeType,
          },
        ];
        runningTotalBytes += uploaded.size || file.size;
        setFieldValue(fieldId, runningFiles);
      }
    } catch (err: any) {
      setFileUploadErrors((prev) => ({
        ...prev,
        [fieldId]: err.message || 'خطا در آپلود فایل',
      }));
    } finally {
      setUploadingFieldId(null);
    }
  };

  const renderSubFieldInput = (
    listFieldId: string,
    rowIdx: number,
    sub: EntitySubField,
    row: Record<string, any>,
    allRows: Array<Record<string, any>>
  ) => {
    const val = row[sub.id];
    const updateSubVal = (nextVal: any) => {
      const nextRows = allRows.map((r, i) => (i === rowIdx ? { ...r, [sub.id]: nextVal } : r));
      setFieldValue(listFieldId, nextRows);
    };

    if (sub.type === 'checkbox') {
      return (
        <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-white cursor-pointer text-xs font-semibold text-slate-700 mt-5">
          <input
            type="checkbox"
            checked={Boolean(val)}
            onChange={(e) => updateSubVal(e.target.checked)}
            className="rounded text-emerald-600 focus:ring-emerald-500"
          />
          <span>
            {sub.label}
            {sub.required && <span className="text-rose-500 mr-1">*</span>}
          </span>
        </label>
      );
    }

    return (
      <div>
        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
          {sub.label}
          {sub.required && <span className="text-rose-500 mr-1">*</span>}
        </label>
        {sub.type === 'select' ? (
          sub.multiple ? (
            <MultiSelectDropdown
              options={sub.options || []}
              selected={normalizeMultiArray(val)}
              onChange={(nextSelected) => updateSubVal(nextSelected)}
            />
          ) : (
            <select
              required={Boolean(sub.required)}
              value={String(val ?? sub.options?.[0] ?? '')}
              onChange={(e) => updateSubVal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
            >
              {(sub.options || []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          )
        ) : sub.type === 'textarea' ? (
          <textarea
            rows={2}
            required={Boolean(sub.required)}
            placeholder={sub.placeholder || ''}
            value={String(val ?? '')}
            onChange={(e) => updateSubVal(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
          />
        ) : sub.type === 'date' ? (
          <ShamsiDatePicker
            value={String(val ?? '')}
            onChange={(nextVal) => updateSubVal(nextVal)}
            placeholder={sub.placeholder}
            required={Boolean(sub.required)}
            compact
          />
        ) : (
          <input
            type={
              sub.type === 'number' || sub.type === 'currency'
                ? 'number'
                : sub.type === 'phone'
                ? 'tel'
                : 'text'
            }
            inputMode={
              sub.type === 'national_id' || sub.type === 'currency' || sub.type === 'number'
                ? 'numeric'
                : sub.type === 'phone'
                ? 'tel'
                : undefined
            }
            maxLength={sub.type === 'national_id' ? 10 : undefined}
            dir={
              sub.type === 'phone' ||
              sub.type === 'national_id' ||
              sub.type === 'currency'
                ? 'ltr'
                : undefined
            }
            required={Boolean(sub.required)}
            placeholder={
              sub.placeholder ||
              (sub.type === 'phone'
                ? '09123456789'
                : sub.type === 'national_id'
                ? '0012345678'
                : sub.type === 'currency'
                ? 'مبلغ به تومان'
                : '')
            }
            value={String(val ?? '')}
            onChange={(e) => updateSubVal(e.target.value)}
            className={`w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white ${
              sub.type === 'phone' || sub.type === 'national_id'
                ? 'font-mono text-left'
                : ''
            }`}
          />
        )}
      </div>
    );
  };

  return (
    <div className={`grid grid-cols-1 ${compact ? 'gap-3' : 'sm:grid-cols-2 gap-4'}`}>
      {activeFields.map((field) => {
        if (field.type === 'section') {
          return (
            <div
              key={field.id}
              className="sm:col-span-2 pt-3 pb-1 border-b-2 border-emerald-600/20 first:pt-0"
            >
              <h4 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                <span>{field.label}</span>
              </h4>
              {field.helpText && (
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{field.helpText}</p>
              )}
            </div>
          );
        }

        const defaultFullWidth =
          field.type === 'textarea' ||
          field.type === 'checkbox' ||
          field.type === 'file' ||
          field.type === 'entity_list';
        const isFullWidth =
          compact ||
          field.type === 'entity_list' ||
          (field.width ? field.width === 'full' : defaultFullWidth);

        if (field.type === 'entity_list') {
          const entity = entities.find((e) => e.id === field.entityId);
          const rows: Array<Record<string, any>> = Array.isArray(values[field.id])
            ? values[field.id]
            : [];
          const singular = entity?.singularLabel || entity?.name || 'آیتم';

          return (
            <div
              key={field.id}
              className={`${isFullWidth ? 'sm:col-span-2' : ''} rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/70 pb-2.5">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-700 shrink-0" />
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      {field.label}
                      {field.required && <span className="text-rose-500 mr-1">*</span>}
                    </span>
                    {entity?.description && (
                      <p className="text-[11px] text-slate-500 mt-0.5">{entity.description}</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setFieldValue(field.id, [...rows, buildDefaultEntityRow(entity)])
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن {singular}</span>
                </button>
              </div>

              {!entity ? (
                <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-3">
                  موجودیت متصل به این فیلد یافت نشد یا حذف شده است.
                </p>
              ) : rows.length === 0 ? (
                <div className="text-center py-4 px-3 rounded-xl border border-dashed border-emerald-300 bg-white/80 text-xs text-slate-500">
                  هنوز هیچ «{singular}» اضافه نشده است. برای افزودن، روی دکمه «افزودن {singular}» کلیک کنید.
                </div>
              ) : (
                <div className="space-y-3">
                  {rows.map((row, rIdx) => (
                    <div
                      key={`${field.id}-row-${rIdx}`}
                      className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="text-xs font-bold text-emerald-800">
                          {singular} شماره {toPersianDigits(rIdx + 1)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFieldValue(
                              field.id,
                              rows.filter((_, idx) => idx !== rIdx)
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>

                      {entity.fields.length === 0 ? (
                        <input
                          type="text"
                          placeholder={`مشخصات ${singular}...`}
                          value={String(row._text ?? '')}
                          onChange={(e) => {
                            const nextRows = rows.map((r, i) =>
                              i === rIdx ? { ...r, _text: e.target.value } : r
                            );
                            setFieldValue(field.id, nextRows);
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {entity.fields.map((sub) => (
                            <div
                              key={sub.id}
                              className={sub.type === 'textarea' ? 'sm:col-span-3' : ''}
                            >
                              {renderSubFieldInput(field.id, rIdx, sub, row, rows)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (field.type === 'entity_select') {
          const entityOptions = resolveEntitySelectOptions(field, fields, values, entities);
          const selectedVal = String(values[field.id] ?? entityOptions[0] ?? '');

          return (
            <div key={field.id} className={isFullWidth ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {field.label}
                {field.required && <span className="text-rose-500 mr-1">*</span>}
              </label>
              {entityOptions.length === 0 ? (
                <div className="px-3.5 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-[11px] text-amber-800">
                  هنوز گزینه‌ای برای این موجودیت در دسترس نیست (ابتدا در جدول موجودیت مرتبط یا تنظیمات موجودیت موردی اضافه کنید).
                </div>
              ) : field.multiple ? (
                <MultiSelectDropdown
                  options={entityOptions}
                  selected={normalizeMultiArray(values[field.id]).filter((v) =>
                    entityOptions.includes(v)
                  )}
                  onChange={(nextSelected) => setFieldValue(field.id, nextSelected)}
                />
              ) : (
                <select
                  required={Boolean(field.required)}
                  value={selectedVal}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                >
                  {entityOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}
              {field.helpText && (
                <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">{field.helpText}</p>
              )}
            </div>
          );
        }

        if (field.type === 'checkbox') {
          return (
            <div key={field.id} className={isFullWidth ? 'sm:col-span-2' : ''}>
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(values[field.id])}
                  onChange={(e) => setFieldValue(field.id, e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  {field.label}
                  {field.required && <span className="text-rose-500 mr-1">*</span>}
                </span>
              </label>
              {field.helpText && (
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{field.helpText}</p>
              )}
            </div>
          );
        }

        if (field.type === 'file') {
          const uploadedList = normalizeUploadedFiles(values[field.id]);
          const isUploading = uploadingFieldId === field.id;
          const uploadErr = fileUploadErrors[field.id];
          const maxCount = field.maxFiles && field.maxFiles > 0 ? field.maxFiles : undefined;
          const maxSingleMB =
            field.maxFileSizeMB && field.maxFileSizeMB > 0 ? field.maxFileSizeMB : undefined;
          const maxTotalMB =
            field.maxTotalSizeMB && field.maxTotalSizeMB > 0 ? field.maxTotalSizeMB : undefined;

          const totalBytes = uploadedList.reduce((sum, f) => sum + (f.fileSize || 0), 0);
          const canAddMore = !maxCount || uploadedList.length < maxCount;
          const allowMultipleSelect = maxCount !== 1;

          const constraintTags: string[] = [];
          if (maxCount) constraintTags.push(`حداکثر ${toPersianDigits(maxCount)} فایل`);
          if (maxSingleMB) constraintTags.push(`هر فایل تا ${toPersianDigits(maxSingleMB)} مگابایت`);
          if (maxTotalMB) constraintTags.push(`مجموع تا ${toPersianDigits(maxTotalMB)} مگابایت`);

          return (
            <div key={field.id} className={isFullWidth ? 'sm:col-span-2' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {field.label}
                  {field.required && <span className="text-rose-500 mr-1">*</span>}
                </label>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {uploadedList.length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                      {toPersianDigits(uploadedList.length)}
                      {maxCount ? ` از ${toPersianDigits(maxCount)}` : ''} فایل (
                      {formatBytesCompact(totalBytes)})
                    </span>
                  )}
                  {constraintTags.length > 0 ? (
                    <span className="text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                      {constraintTags.join(' • ')}
                    </span>
                  ) : (
                    <span className="text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">
                      آپلود فایل آزاد (چندفایلی)
                    </span>
                  )}
                </div>
              </div>

              {uploadedList.length > 0 && (
                <div className="space-y-2 mb-2.5">
                  {uploadedList.map((item, fIdx) => {
                    const isImage = Boolean(
                      item.mimeType?.startsWith('image/') ||
                        /\.(jpg|jpeg|png|gif|webp)$/i.test(item.fileName || '')
                    );
                    return (
                      <div
                        key={`${item.fileUrl}-${fIdx}`}
                        className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {isImage ? (
                            <img
                              src={item.fileUrl}
                              alt={item.fileName || field.label}
                              className="w-11 h-11 rounded-lg object-cover border border-emerald-200 shrink-0 bg-white"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                              <FileText className="w-5 h-5" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 truncate">
                              {item.fileName || 'فایل بارگذاری‌شده'}
                            </p>
                            {item.fileSize ? (
                              <p className="text-[11px] text-slate-500">
                                حجم: {formatBytesCompact(item.fileSize)}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={item.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>مشاهده</span>
                          </a>
                          {maxCount === 1 && (
                            <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>تغییر فایل</span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  const files = e.target.files;
                                  handleFilesSelect(field, files, true);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const next = uploadedList.filter((_, idx) => idx !== fIdx);
                              setFieldValue(field.id, next.length > 0 ? next : null);
                            }}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="حذف فایل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {canAddMore && (
                <label
                  className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed transition cursor-pointer ${
                    isUploading
                      ? 'border-emerald-400 bg-emerald-50/40 opacity-80'
                      : 'border-slate-300 hover:border-emerald-500 bg-slate-50/60 hover:bg-emerald-50/30'
                  }`}
                >
                  {isUploading ? (
                    <>
                      <div className="w-6 h-6 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
                      <span className="text-xs font-semibold text-emerald-700">
                        در حال بارگذاری فایل...
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-6 h-6 text-emerald-600" />
                      <span className="text-xs font-semibold text-slate-700 text-center">
                        {uploadedList.length > 0
                          ? 'افزودن فایل دیگر'
                          : field.placeholder || 'برای انتخاب و بارگذاری فایل یا تصویر مدارک کلیک کنید'}
                      </span>
                      <span className="text-[11px] text-slate-400 text-center">
                        فرمت‌های مجاز: تصویر (JPG, PNG)، PDF، Word و اسناد
                        {constraintTags.length > 0 ? ` (${constraintTags.join(' • ')})` : ''}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    multiple={allowMultipleSelect}
                    disabled={isUploading}
                    className="hidden"
                    onChange={(e) => {
                      const files = e.target.files;
                      handleFilesSelect(field, files, false);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}

              {field.helpText && (
                <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">{field.helpText}</p>
              )}

              {uploadErr && (
                <div className="mt-1.5 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{uploadErr}</span>
                </div>
              )}
            </div>
          );
        }

        const currencyDigits =
          field.type === 'currency'
            ? toEnglishDigits(String(values[field.id] ?? '')).replace(/\D/g, '')
            : '';
        const currencyNumeric = currencyDigits ? Number(currencyDigits) : 0;

        return (
          <div key={field.id} className={isFullWidth ? 'sm:col-span-2' : ''}>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {field.label}
              {field.required && <span className="text-rose-500 mr-1">*</span>}
            </label>
            {field.type === 'select' ? (
              field.multiple ? (
                <MultiSelectDropdown
                  options={field.options || []}
                  selected={normalizeMultiArray(values[field.id])}
                  onChange={(nextSelected) => setFieldValue(field.id, nextSelected)}
                  placeholder={field.placeholder || 'انتخاب یک یا چند گزینه...'}
                />
              ) : (
                <select
                  required={Boolean(field.required)}
                  value={String(values[field.id] ?? field.options?.[0] ?? '')}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                >
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )
            ) : field.type === 'textarea' ? (
              <textarea
                rows={3}
                required={Boolean(field.required)}
                placeholder={field.placeholder || ''}
                value={String(values[field.id] ?? '')}
                onChange={(e) => setFieldValue(field.id, e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition"
              />
            ) : field.type === 'currency' ? (
              <div className="space-y-1">
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required={Boolean(field.required)}
                    placeholder={field.placeholder || '5000000'}
                    value={String(values[field.id] ?? '')}
                    onChange={(e) =>
                      setFieldValue(field.id, toEnglishDigits(e.target.value).replace(/\D/g, ''))
                    }
                    className="w-full pl-16 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition font-mono text-left"
                  />
                  <Banknote className="w-4 h-4 text-emerald-600 absolute right-3.5 top-3.5 pointer-events-none" />
                  <span className="absolute left-3 top-3 text-[11px] font-bold text-slate-500 pointer-events-none">
                    تومان
                  </span>
                </div>
                {currencyNumeric > 0 && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    معادل: {toPersianDigits(currencyNumeric.toLocaleString('en-US'))} تومان
                  </p>
                )}
              </div>
            ) : field.type === 'date' ? (
              <ShamsiDatePicker
                value={String(values[field.id] ?? '')}
                onChange={(nextVal) => setFieldValue(field.id, nextVal)}
                placeholder={field.placeholder}
                required={Boolean(field.required)}
              />
            ) : field.type === 'national_id' || field.type === 'phone' ? (
              <div className="relative">
                <input
                  type={field.type === 'phone' ? 'tel' : 'text'}
                  inputMode={field.type === 'national_id' ? 'numeric' : 'tel'}
                  maxLength={field.type === 'national_id' ? 10 : undefined}
                  dir="ltr"
                  required={Boolean(field.required)}
                  placeholder={
                    field.placeholder ||
                    (field.type === 'phone' ? '09123456789' : '0012345678')
                  }
                  value={String(values[field.id] ?? '')}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition font-mono text-left"
                />
                {field.type === 'phone' && (
                  <Smartphone className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                )}
                {field.type === 'national_id' && (
                  <CreditCard className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                )}
              </div>
            ) : (
              <input
                type={field.type === 'number' ? 'number' : 'text'}
                required={Boolean(field.required)}
                placeholder={field.placeholder || ''}
                value={String(values[field.id] ?? '')}
                onChange={(e) => setFieldValue(field.id, e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition"
              />
            )}
            {field.helpText && (
              <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">{field.helpText}</p>
            )}
          </div>
        );
      })}
    </div>
  );
};
