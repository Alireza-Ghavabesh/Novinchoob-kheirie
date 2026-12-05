import { CustomFormField, parseCustomFormFieldsList } from './publicFormConfig';

export interface ProgramBuiltinFieldsConfig {
  showTitle: boolean;
  requiredTitle: boolean;
  titleLabel: string;
  titlePlaceholder: string;

  showCat: boolean;
  requiredCat: boolean;
  catLabel: string;

  showRequestedBudget: boolean;
  requiredRequestedBudget: boolean;
  requestedBudgetLabel: string;
  requestedBudgetPlaceholder: string;

  showVolunteers: boolean;
  requiredVolunteers: boolean;
  volunteersLabel: string;
  volunteersPlaceholder: string;

  showRoles: boolean;
  requiredRoles: boolean;
  rolesLabel: string;
  rolesPlaceholder: string;

  showStartDate: boolean;
  requiredStartDate: boolean;
  startDateLabel: string;
  startDatePlaceholder: string;

  showEndDate: boolean;
  requiredEndDate: boolean;
  endDateLabel: string;
  endDatePlaceholder: string;

  showDesc: boolean;
  requiredDesc: boolean;
  descLabel: string;
  descPlaceholder: string;
}

export type ProjectStageColor =
  | 'slate'
  | 'blue'
  | 'amber'
  | 'emerald'
  | 'indigo'
  | 'teal'
  | 'rose';

export interface ProjectStageDef {
  id: number;
  title: string;
  color: ProjectStageColor;
}

export const PROJECT_STAGE_COLORS: Record<
  ProjectStageColor,
  { label: string; badge: string; dot: string; activeBtn: string; stepDone: string }
> = {
  slate: {
    label: 'خاکستری',
    badge: 'bg-slate-100 text-slate-700 border-slate-300',
    dot: 'bg-slate-500',
    activeBtn: 'border-slate-700 bg-slate-800 text-white shadow-sm',
    stepDone: 'bg-slate-100 text-slate-800 font-bold border border-slate-300',
  },
  blue: {
    label: 'آبی',
    badge: 'bg-blue-100 text-blue-800 border-blue-300',
    dot: 'bg-blue-600',
    activeBtn: 'border-blue-700 bg-blue-600 text-white shadow-sm',
    stepDone: 'bg-blue-50 text-blue-800 font-bold border border-blue-200',
  },
  amber: {
    label: 'کهربایی',
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    dot: 'bg-amber-500',
    activeBtn: 'border-amber-700 bg-amber-600 text-white shadow-sm',
    stepDone: 'bg-amber-50 text-amber-800 font-bold border border-amber-200',
  },
  emerald: {
    label: 'سبز زمردی',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dot: 'bg-emerald-600',
    activeBtn: 'border-emerald-700 bg-emerald-600 text-white shadow-sm',
    stepDone: 'bg-emerald-50 text-emerald-800 font-bold border border-emerald-200',
  },
  indigo: {
    label: 'نیلی',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    dot: 'bg-indigo-600',
    activeBtn: 'border-indigo-700 bg-indigo-600 text-white shadow-sm',
    stepDone: 'bg-indigo-50 text-indigo-800 font-bold border border-indigo-200',
  },
  teal: {
    label: 'فیروزه‌ای',
    badge: 'bg-teal-100 text-teal-800 border-teal-300',
    dot: 'bg-teal-600',
    activeBtn: 'border-teal-700 bg-teal-600 text-white shadow-sm',
    stepDone: 'bg-teal-50 text-teal-800 font-bold border border-teal-200',
  },
  rose: {
    label: 'زرشکی',
    badge: 'bg-rose-100 text-rose-800 border-rose-300',
    dot: 'bg-rose-600',
    activeBtn: 'border-rose-700 bg-rose-600 text-white shadow-sm',
    stepDone: 'bg-rose-50 text-rose-800 font-bold border border-rose-200',
  },
};

export const DEFAULT_PROJECT_STAGES: ProjectStageDef[] = [
  { id: 1, title: 'امکان‌سنجی', color: 'slate' },
  { id: 2, title: 'تأمین بودجه', color: 'blue' },
  { id: 3, title: 'عملیات میدانی', color: 'amber' },
  { id: 4, title: 'تکمیل و بهره‌برداری', color: 'emerald' },
];

export function normalizeProjectStagesList(
  rawList: any,
  fallback: ProjectStageDef[] = DEFAULT_PROJECT_STAGES
): ProjectStageDef[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return fallback.map((s) => ({ ...s }));
  }
  const seenIds = new Set<number>();
  const out: ProjectStageDef[] = [];
  let maxId = 0;
  for (const item of rawList) {
    const title = String(item?.title || '').trim();
    if (!title) continue;
    let id = Number(item?.id);
    if (!Number.isInteger(id) || id <= 0 || seenIds.has(id)) {
      id = maxId + 1;
    }
    if (id > maxId) maxId = id;
    seenIds.add(id);
    const color = (
      PROJECT_STAGE_COLORS[item?.color as ProjectStageColor] ? item.color : 'emerald'
    ) as ProjectStageColor;
    out.push({ id, title, color });
  }
  return out.length > 0 ? out : fallback.map((s) => ({ ...s }));
}

export function parseProjectStages(
  raw?: string | ProjectStageDef[] | null,
  fallback: ProjectStageDef[] = DEFAULT_PROJECT_STAGES
): ProjectStageDef[] {
  if (!raw) return fallback.map((s) => ({ ...s }));
  if (Array.isArray(raw)) return normalizeProjectStagesList(raw, fallback);
  if (typeof raw !== 'string' || !raw.trim()) return fallback.map((s) => ({ ...s }));
  try {
    const parsed = JSON.parse(raw);
    return normalizeProjectStagesList(parsed, fallback);
  } catch {
    return fallback.map((s) => ({ ...s }));
  }
}

export function getNextProjectStageId(stages: ProjectStageDef[]): number {
  return stages.reduce((max, s) => Math.max(max, Number(s.id) || 0), 0) + 1;
}

export interface ProgramFormSchema {
  formTitle: string;
  submitButtonText: string;
  maxFileSizeMB: number;
  builtin: ProgramBuiltinFieldsConfig;
  customFields: CustomFormField[];
  defaultStages: ProjectStageDef[];
}

export const DEFAULT_PROGRAM_FORM_SCHEMA: ProgramFormSchema = {
  formTitle: 'تعریف طرح / پروژه اجرایی جدید',
  submitButtonText: 'ثبت طرح و آغاز فاز ۱',
  maxFileSizeMB: 5,
  builtin: {
    showTitle: true,
    requiredTitle: true,
    titleLabel: 'عنوان کامل طرح / پروژه',
    titlePlaceholder: 'مثال: کاروان سلامت و درمان رایگان روستایی',

    showCat: true,
    requiredCat: true,
    catLabel: 'دسته‌بندی طرح',

    showRequestedBudget: true,
    requiredRequestedBudget: false,
    requestedBudgetLabel: 'برآورد بودجه اولیه (تومان)',
    requestedBudgetPlaceholder: 'مثال: 50000000',

    showVolunteers: true,
    requiredVolunteers: false,
    volunteersLabel: 'تعداد داوطلب مورد نیاز',
    volunteersPlaceholder: 'مثلاً 5',

    showRoles: true,
    requiredRoles: false,
    rolesLabel: 'نقش‌ها و تخصص‌ها',
    rolesPlaceholder: 'مثال: ۲ پزشک، ۳ مددکار',

    showStartDate: true,
    requiredStartDate: false,
    startDateLabel: 'تاریخ شروع (شمسی)',
    startDatePlaceholder: 'انتخاب تاریخ شروع...',

    showEndDate: true,
    requiredEndDate: false,
    endDateLabel: 'تاریخ پایان (شمسی)',
    endDatePlaceholder: 'انتخاب تاریخ پایان...',

    showDesc: true,
    requiredDesc: true,
    descLabel: 'اهداف و شرح پروژه',
    descPlaceholder: 'جامعه هدف، تعداد ذینفعان و محل اجرای طرح...',
  },
  customFields: [],
  defaultStages: DEFAULT_PROJECT_STAGES.map((s) => ({ ...s })),
};

export function parseProgramFormSchema(raw?: string | null): ProgramFormSchema {
  if (!raw || !raw.trim()) {
    return {
      ...DEFAULT_PROGRAM_FORM_SCHEMA,
      builtin: { ...DEFAULT_PROGRAM_FORM_SCHEMA.builtin },
      customFields: [],
      defaultStages: DEFAULT_PROJECT_STAGES.map((s) => ({ ...s })),
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      formTitle:
        typeof parsed?.formTitle === 'string' && parsed.formTitle.trim()
          ? parsed.formTitle.trim()
          : DEFAULT_PROGRAM_FORM_SCHEMA.formTitle,
      submitButtonText:
        typeof parsed?.submitButtonText === 'string' && parsed.submitButtonText.trim()
          ? parsed.submitButtonText.trim()
          : DEFAULT_PROGRAM_FORM_SCHEMA.submitButtonText,
      maxFileSizeMB:
        typeof parsed?.maxFileSizeMB === 'number' && parsed.maxFileSizeMB > 0
          ? Math.min(25, Math.max(1, Math.round(parsed.maxFileSizeMB)))
          : 5,
      builtin: {
        ...DEFAULT_PROGRAM_FORM_SCHEMA.builtin,
        ...(parsed?.builtin || {}),
        showTitle: true,
        requiredTitle: true,
      },
      customFields: parseCustomFormFieldsList(parsed?.customFields),
      defaultStages: normalizeProjectStagesList(parsed?.defaultStages, DEFAULT_PROJECT_STAGES),
    };
  } catch {
    return {
      ...DEFAULT_PROGRAM_FORM_SCHEMA,
      builtin: { ...DEFAULT_PROGRAM_FORM_SCHEMA.builtin },
      customFields: [],
      defaultStages: DEFAULT_PROJECT_STAGES.map((s) => ({ ...s })),
    };
  }
}

export interface ProgramInstanceFieldConfig {
  hideBuiltinFields?: boolean;
  fields: CustomFormField[];
}

/**
 * Parses per-project fieldSchema column. Supports both legacy plain CustomFormField[] and structured { hideBuiltinFields, fields }.
 */
export function parseProgramInstanceFieldSchema(raw?: string | null): ProgramInstanceFieldConfig {
  if (!raw || !raw.trim()) {
    return { hideBuiltinFields: false, fields: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        hideBuiltinFields: false,
        fields: parseCustomFormFieldsList(parsed),
      };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        hideBuiltinFields: Boolean(parsed.hideBuiltinFields),
        fields: parseCustomFormFieldsList(parsed.fields),
      };
    }
    return { hideBuiltinFields: false, fields: [] };
  } catch {
    return { hideBuiltinFields: false, fields: [] };
  }
}
