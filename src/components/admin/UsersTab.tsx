import React, { useState, useEffect, useMemo } from 'react';
import {
  AppConfig,
  CustomForm,
  StaffUser,
  UserPermissions,
  PasswordResetRecord,
  DynamicRolePreset,
  Program,
} from '../../types';
import {
  UserPlus,
  KeyRound,
  Trash2,
  Shield,
  Smartphone,
  Edit2,
  X,
  Check,
  Lock,
  Sparkles,
  CheckSquare,
  Square,
  SlidersHorizontal,
  ClipboardList,
  FileText,
  Filter,
  Layers,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  PERMISSION_GROUPS,
  ALL_PERMISSION_KEYS,
  EMPTY_PERMISSIONS,
  ROLE_PRESETS,
  PermissionKey,
  hasPermission,
  normalizePermissionsForEdit,
  sanitizePermissionsPayload,
  isMainAdmin,
  PermissionGroupDef,
} from '../../utils/permissions';
import { parsePublicFormSchema } from '../../utils/publicFormConfig';
import { toPersianDigits } from '../../utils/persian';

interface UsersTabProps {
  currentUser: StaffUser;
  config?: AppConfig | null;
}

const GROUP_COLOR_STYLES: Record<
  PermissionGroupDef['color'],
  { border: string; headerBg: string; titleText: string; badge: string }
> = {
  emerald: {
    border: 'border-emerald-200',
    headerBg: 'bg-emerald-50/80',
    titleText: 'text-emerald-900',
    badge: 'bg-emerald-100 text-emerald-800',
  },
  teal: {
    border: 'border-teal-200',
    headerBg: 'bg-teal-50/80',
    titleText: 'text-teal-900',
    badge: 'bg-teal-100 text-teal-800',
  },
  indigo: {
    border: 'border-indigo-200',
    headerBg: 'bg-indigo-50/80',
    titleText: 'text-indigo-900',
    badge: 'bg-indigo-100 text-indigo-800',
  },
  cyan: {
    border: 'border-cyan-200',
    headerBg: 'bg-cyan-50/80',
    titleText: 'text-cyan-900',
    badge: 'bg-cyan-100 text-cyan-800',
  },
  blue: {
    border: 'border-blue-200',
    headerBg: 'bg-blue-50/80',
    titleText: 'text-blue-900',
    badge: 'bg-blue-100 text-blue-800',
  },
  amber: {
    border: 'border-amber-200',
    headerBg: 'bg-amber-50/80',
    titleText: 'text-amber-900',
    badge: 'bg-amber-100 text-amber-800',
  },
  rose: {
    border: 'border-rose-200',
    headerBg: 'bg-rose-50/80',
    titleText: 'text-rose-900',
    badge: 'bg-rose-100 text-rose-800',
  },
  slate: {
    border: 'border-slate-200',
    headerBg: 'bg-slate-100/80',
    titleText: 'text-slate-900',
    badge: 'bg-slate-200 text-slate-800',
  },
};

interface PermissionsMatrixEditorProps {
  perms: UserPermissions;
  onChange: (next: UserPermissions) => void;
  onApplyPreset?: (roleTitle: string, nextPerms: UserPermissions) => void;
  canGrantSmsTemplates: boolean;
  isTargetMainAdmin?: boolean;
  availableForms: CustomForm[];
  publicFormTitle: string;
  availablePrograms: Array<{ id: number; title: string; cat?: string }>;
}

const PermissionsMatrixEditor: React.FC<PermissionsMatrixEditorProps> = ({
  perms,
  onChange,
  onApplyPreset,
  canGrantSmsTemplates,
  isTargetMainAdmin = false,
  availableForms,
  publicFormTitle,
  availablePrograms = [],
}) => {
  const [dynamicPresets, setDynamicPresets] = useState<DynamicRolePreset[]>([]);
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [newPresetSaving, setNewPresetSaving] = useState(false);
  const [presetError, setPresetError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .getRolePresets()
      .then((list) => {
        if (!cancelled) setDynamicPresets(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setDynamicPresets([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeCount = ALL_PERMISSION_KEYS.filter((k) => Boolean(perms[k])).length;
  const formScope: 'ALL' | 'SELECTED' =
    !isTargetMainAdmin && perms.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL';
  const selectedFormIds = Array.isArray(perms.allowedFormIds) ? perms.allowedFormIds : [];
  const rawProgramScope = perms.programVisibilityScope;
  const programScope: 'ALL' | 'OWN_ONLY' | 'SELECTED' =
    !isTargetMainAdmin && rawProgramScope === 'OWN_ONLY'
      ? 'OWN_ONLY'
      : !isTargetMainAdmin && rawProgramScope === 'SELECTED'
      ? 'SELECTED'
      : 'ALL';
  const selectedProgramIds = Array.isArray(perms.allowedProgramIds)
    ? perms.allowedProgramIds
    : [];

  const setProgramScope = (scope: 'ALL' | 'OWN_ONLY' | 'SELECTED') => {
    if (isTargetMainAdmin) return;
    onChange({
      ...perms,
      programVisibilityScope: scope,
      allowedProgramIds: scope === 'SELECTED' ? [...selectedProgramIds] : [],
    });
  };

  const toggleProgramId = (programId: number) => {
    if (isTargetMainAdmin) return;
    const exists = selectedProgramIds.includes(programId);
    const nextIds = exists
      ? selectedProgramIds.filter((x) => x !== programId)
      : [...selectedProgramIds, programId];
    onChange({
      ...perms,
      programVisibilityScope: 'SELECTED',
      allowedProgramIds: nextIds,
    });
  };

  const selectAllProgramsInList = (selectAll: boolean) => {
    if (isTargetMainAdmin) return;
    onChange({
      ...perms,
      programVisibilityScope: 'SELECTED',
      allowedProgramIds: selectAll ? availablePrograms.map((p) => p.id) : [],
    });
  };

  const handleSaveCurrentAsPreset = async () => {
    const label = newPresetLabel.trim();
    if (!label) return;
    setPresetError('');
    setNewPresetSaving(true);
    try {
      const payloadPerms = sanitizePermissionsPayload(perms, true, false);
      const created = await api.createRolePreset({
        label,
        roleTitle: label,
        perms: payloadPerms,
      });
      setDynamicPresets((prev) => [...prev, created as DynamicRolePreset]);
      setNewPresetLabel('');
    } catch (err: any) {
      setPresetError(err?.message || 'خطا در ذخیره الگو');
    } finally {
      setNewPresetSaving(false);
    }
  };

  const handleDeletePreset = async (preset: DynamicRolePreset) => {
    if (!window.confirm(`حذف الگوی «${preset.label}»؟ این کار دسترسی هیچ کاربری را تغییر نمی‌دهد.`))
      return;
    setPresetError('');
    try {
      await api.deleteRolePreset(preset.id);
      setDynamicPresets((prev) => prev.filter((p) => p.id !== preset.id));
    } catch (err: any) {
      setPresetError(err?.message || 'خطا در حذف الگو');
    }
  };

  const toggleKey = (key: PermissionKey, checked: boolean) => {
    if (isTargetMainAdmin) return;
    if (key === 'manageSmsTemplates' && !canGrantSmsTemplates) return;
    onChange({ ...perms, [key]: checked });
  };

  const toggleGroup = (group: PermissionGroupDef, selectAll: boolean) => {
    if (isTargetMainAdmin) return;
    const next = { ...perms };
    for (const item of group.items) {
      if (item.key === 'manageSmsTemplates' && !canGrantSmsTemplates) {
        next[item.key] = false;
        continue;
      }
      next[item.key] = selectAll;
    }
    onChange(next);
  };

  const toggleEverything = (selectAll: boolean) => {
    if (isTargetMainAdmin) return;
    const next: UserPermissions = {
      ...EMPTY_PERMISSIONS,
      formAccessScope: perms.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL',
      allowedFormIds: Array.isArray(perms.allowedFormIds) ? [...perms.allowedFormIds] : [],
    };
    for (const k of ALL_PERMISSION_KEYS) {
      if (k === 'manageSmsTemplates' && !canGrantSmsTemplates) {
        next[k] = false;
      } else {
        next[k] = selectAll;
      }
    }
    onChange(next);
  };

  const setFormAccessScope = (scope: 'ALL' | 'SELECTED') => {
    if (isTargetMainAdmin) return;
    onChange({
      ...perms,
      formAccessScope: scope,
      allowedFormIds: scope === 'SELECTED' ? selectedFormIds : [],
    });
  };

  const toggleFormId = (formId: string) => {
    if (isTargetMainAdmin) return;
    const exists = selectedFormIds.includes(formId);
    const nextIds = exists
      ? selectedFormIds.filter((x) => x !== formId)
      : [...selectedFormIds, formId];
    onChange({
      ...perms,
      formAccessScope: 'SELECTED',
      allowedFormIds: nextIds,
    });
  };

  const selectAllFormsInList = (selectAll: boolean) => {
    if (isTargetMainAdmin) return;
    const allIds = ['PUBLIC', ...availableForms.map((f) => f.id)];
    onChange({
      ...perms,
      formAccessScope: 'SELECTED',
      allowedFormIds: selectAll ? allIds : [],
    });
  };

  return (
    <div className="space-y-4">
      {/* Header + Global Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
          <span className="font-extrabold text-slate-900 text-xs">
            تعیین ریزبه‌ریز سطوح دسترسی کاربر
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
            {toPersianDigits(activeCount)} از {toPersianDigits(ALL_PERMISSION_KEYS.length)} مجوز فعال
          </span>
        </div>

        {!isTargetMainAdmin && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleEverything(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold transition cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>انتخاب همه</span>
            </button>
            <button
              type="button"
              onClick={() => toggleEverything(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-semibold transition cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>لغو همه</span>
            </button>
          </div>
        )}
      </div>

      {isTargetMainAdmin && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>حساب کاربری مدیر کل اصلی (admin) همواره به تمامی بخش‌ها و فهرست همه فرم‌ها دسترسی کامل دارد.</span>
        </div>
      )}

      {/* Role Presets */}
      {!isTargetMainAdmin && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            الگوهای آماده نقش (برای تنظیم سریع و سپس سفارشی‌سازی):
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ROLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  const safePerms: UserPermissions = {
                    ...preset.perms,
                    manageSmsTemplates: canGrantSmsTemplates
                      ? Boolean(preset.perms.manageSmsTemplates)
                      : false,
                    formAccessScope: formScope,
                    allowedFormIds: formScope === 'SELECTED' ? [...selectedFormIds] : [],
                    programVisibilityScope: programScope,
                    allowedProgramIds:
                      programScope === 'SELECTED' ? [...selectedProgramIds] : [],
                  };
                  if (onApplyPreset) {
                    onApplyPreset(preset.roleTitle, safePerms);
                  } else {
                    onChange(safePerms);
                  }
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-emerald-50 hover:text-emerald-900 hover:border-emerald-300 text-slate-700 border border-slate-200 text-[11px] font-semibold transition cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Dynamic, database-backed presets — user can create/edit/remove without code changes */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 overflow-hidden mt-2">
            <div className="px-3.5 py-2.5 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                الگوهای دسترسی ذخیره‌شده در سامانه (پویا)
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newPresetLabel}
                  onChange={(e) => setNewPresetLabel(e.target.value)}
                  placeholder="نام الگوی جدید..."
                  className="px-2 py-1 rounded-lg border border-emerald-300 text-[11px] w-36 sm:w-44 outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentAsPreset}
                  disabled={!newPresetLabel.trim() || newPresetSaving}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition cursor-pointer disabled:opacity-50"
                  title="ذخیره دقیقاً همین تنظیمات فعلی به‌عنوان یک الگوی قابل استفاده مجدد"
                >
                  <Check className="w-3 h-3" />
                  <span>{newPresetSaving ? 'در حال ذخیره...' : 'ذخیره تنظیمات فعلی'}</span>
                </button>
              </div>
            </div>

            <div className="p-2.5">
              {dynamicPresets.length === 0 ? (
                <p className="text-[10px] text-slate-500 leading-relaxed px-1 py-1">
                  هنوز الگوی سفارشی ذخیره نکرده‌اید. با دکمه «ذخیره تنظیمات فعلی»، همین ترکیب دسترسی‌ها را
                  برای استفاده مجدد در سایر کاربران ذخیره کنید.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {dynamicPresets.map((preset) => (
                    <span
                      key={preset.id}
                      className="inline-flex items-center gap-1 rounded-xl bg-white border border-emerald-300 text-emerald-900 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const targetPerms = normalizePermissionsForEdit(preset.perms, false);
                          if (onApplyPreset) {
                            onApplyPreset(preset.roleTitle || preset.label, targetPerms);
                          } else {
                            onChange(targetPerms);
                          }
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-bold hover:bg-emerald-50 cursor-pointer"
                        title="اعمال این الگو روی فرم دسترسی فعلی"
                      >
                        {preset.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset)}
                        className="px-1.5 py-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                        title="حذف این الگو"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {presetError && (
                <p className="text-[10px] text-rose-600 mt-1.5 px-1">{presetError}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Per-Form List Access Control Card */}
      {!isTargetMainAdmin && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 overflow-hidden">
          <div className="px-4 py-3 bg-indigo-50/90 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-indigo-700 shrink-0" />
              <div>
                <div className="font-extrabold text-xs text-indigo-950 flex items-center gap-2">
                  <span>دسترسی تفکیکی به فهرست فرم‌ها (در تب متقاضیان و فرم‌ها)</span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                    {formScope === 'ALL'
                      ? 'همه فرم‌ها'
                      : `${toPersianDigits(selectedFormIds.length)} فرم مجاز`}
                  </span>
                </div>
                <p className="text-[10px] text-indigo-700/80 mt-0.5">
                  مشخص کنید این کاربر در پنل ادمین دقیقاً فهرست متقاضیان کدام فرم‌ها را ببیند.
                  این تنظیم علاوه بر تب «متقاضیان»، در تب «فرم‌ها» و دکمه «پاسخ‌ها» هم اعمال می‌شود.
                </p>
              </div>
            </div>
          </div>

          <div className="p-3.5 space-y-3 bg-white">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  formScope === 'ALL'
                    ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="formAccessScope"
                  checked={formScope === 'ALL'}
                  onChange={() => setFormAccessScope('ALL')}
                  className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <span className="block text-[11px] font-extrabold text-slate-900">
                    دسترسی به فهرست همه فرم‌ها
                  </span>
                  <span className="block text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                    کاربر می‌تواند فهرست فرم درخواست عمومی و تمامی فرم‌های فعلی و آینده را ببیند.
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  formScope === 'SELECTED'
                    ? 'bg-indigo-50/80 border-indigo-400 shadow-2xs'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="formAccessScope"
                  checked={formScope === 'SELECTED'}
                  onChange={() => setFormAccessScope('SELECTED')}
                  className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <span className="block text-[11px] font-extrabold text-slate-900">
                    فقط فهرست فرم‌های انتخاب‌شده زیر
                  </span>
                  <span className="block text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                    محدودسازی کاربر به مشاهده و بررسی فهرست یک یا چند فرم مشخص (بقیه فرم‌ها مخفی می‌شوند).
                  </span>
                </div>
              </label>
            </div>

            {formScope === 'SELECTED' && (
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    فرم‌های مجاز برای مشاهده فهرست متقاضیان ({toPersianDigits(availableForms.length + 1)} فرم موجود):
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectAllFormsInList(true)}
                      className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold cursor-pointer"
                    >
                      انتخاب همه فرم‌ها
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAllFormsInList(false)}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[10px] font-bold cursor-pointer"
                    >
                      پاک کردن انتخاب
                    </button>
                  </div>
                </div>

                {selectedFormIds.length === 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    هنوز هیچ فرمی انتخاب نشده است؛ در این حالت کاربر به فهرست هیچ فرمی دسترسی نخواهد داشت.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-0.5">
                  {/* Public Request Form Checkbox */}
                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                      selectedFormIds.includes('PUBLIC')
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-slate-50/50 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedFormIds.includes('PUBLIC')}
                      onChange={() => toggleFormId('PUBLIC')}
                      className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-900 truncate">
                          {publicFormTitle || 'فرم درخواست عمومی (اصلی)'}
                        </span>
                      </div>
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                        فرم اصلی سامانه (/form)
                      </span>
                    </div>
                  </label>

                  {/* Custom Forms Checkboxes */}
                  {availableForms.map((cf) => {
                    const checked = selectedFormIds.includes(cf.id);
                    return (
                      <label
                        key={cf.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                          checked
                            ? 'bg-indigo-50/70 border-indigo-300'
                            : 'bg-slate-50/50 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFormId(cf.id)}
                          className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <ClipboardList className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                            <span className="text-[11px] font-bold text-slate-900 truncate">
                              {cf.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                cf.isActive
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {cf.isActive ? 'فعال' : 'غیرفعال'}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {toPersianDigits(cf.submissionsCount ?? 0)} متقاضی
                            </span>
                            <span className="font-mono text-[9px] text-slate-400 dir-ltr truncate max-w-[110px]">
                              /{cf.slug}
                            </span>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Program Visibility Scope Card — همان الگوی «فهرست فرم‌ها» */}
      {!isTargetMainAdmin && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/30 overflow-hidden">
          <div className="px-4 py-3 bg-amber-50/90 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-amber-700 shrink-0" />
              <div>
                <div className="font-extrabold text-xs text-amber-950 flex flex-wrap items-center gap-2">
                  <span>دسترسی تفکیکی به فهرست پروژه‌ها (طرح پروژه)</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                    {programScope === 'ALL'
                      ? 'همه پروژه‌ها'
                      : programScope === 'OWN_ONLY'
                      ? 'فقط پروژه‌های خودم'
                      : `${toPersianDigits(selectedProgramIds.length)} پروژه مجاز`}
                  </span>
                </div>
                <p className="text-[10px] text-amber-700/80 mt-0.5">
                  مشخص کنید این کاربر در تب «طرح پروژه» دقیقاً فهرست کدام پروژه‌ها را ببیند و روی کدام‌ها بتواند گزارش ثبت کند.
                </p>
              </div>
            </div>
          </div>

          <div className="p-3.5 space-y-3 bg-white">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  programScope === 'ALL'
                    ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="programVisibilityScope"
                  checked={programScope === 'ALL'}
                  onChange={() => setProgramScope('ALL')}
                  className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <span className="block text-[11px] font-extrabold text-slate-900">
                    دسترسی به فهرست همه پروژه‌ها
                  </span>
                  <span className="block text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                    تمام پروژه‌های فعلی و آینده برای این کاربر نمایش داده می‌شود.
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  programScope === 'OWN_ONLY'
                    ? 'bg-sky-50/80 border-sky-400 shadow-2xs'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="programVisibilityScope"
                  checked={programScope === 'OWN_ONLY'}
                  onChange={() => setProgramScope('OWN_ONLY')}
                  className="mt-0.5 text-sky-600 focus:ring-sky-500"
                />
                <div>
                  <span className="block text-[11px] font-extrabold text-slate-900">
                    فقط پروژه‌هایی که خودش ایجاد کرده
                  </span>
                  <span className="block text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                    بقیه پروژه‌ها کاملاً مخفی می‌شوند (اعمال در سرور).
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                  programScope === 'SELECTED'
                    ? 'bg-amber-50/80 border-amber-400 shadow-2xs'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="programVisibilityScope"
                  checked={programScope === 'SELECTED'}
                  onChange={() => setProgramScope('SELECTED')}
                  className="mt-0.5 text-amber-600 focus:ring-amber-500"
                />
                <div>
                  <span className="block text-[11px] font-extrabold text-slate-900">
                    فقط پروژه‌های انتخاب‌شده زیر
                  </span>
                  <span className="block text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                    دقیقاً هر پروژه‌ای را که تیک بزنید می‌بیند؛ بقیه مخفی می‌شوند.
                  </span>
                </div>
              </label>
            </div>

            {programScope === 'OWN_ONLY' && (
              <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5 text-[10px] text-sky-900 leading-relaxed">
                برای اینکه کاربر بتواند پروژه بسازد، تیک <strong>«تعریف پروژه جدید»</strong> را در گروه
                «طرح‌ها و برنامه‌ها» فعال کنید. برای اجازه ثبت گزارش فقط روی پروژه‌های خودش، تیک
                <strong> «ثبت گزارش فقط روی پروژه‌های خود کاربر»</strong> را در گروه
                «مالکیت پروژه و گزارش‌های شخصی» بزنید.
              </div>
            )}

            {programScope === 'SELECTED' && (
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    پروژه‌های مجاز برای این کاربر ({toPersianDigits(availablePrograms.length)} پروژه موجود):
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectAllProgramsInList(true)}
                      className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold cursor-pointer"
                    >
                      انتخاب همه پروژه‌ها
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAllProgramsInList(false)}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[10px] font-bold cursor-pointer"
                    >
                      پاک‌کردن انتخاب
                    </button>
                  </div>
                </div>

                {availablePrograms.length === 0 ? (
                  <p className="text-[11px] text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-slate-200">
                    هنوز پروژه‌ای در سامانه تعریف نشده است. ابتدا از تب «طرح پروژه» یک پروژه بسازید و سپس اینجا انتخاب کنید.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {availablePrograms.map((pg) => {
                      const checked = selectedProgramIds.includes(pg.id);
                      return (
                        <label
                          key={pg.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                            checked
                              ? 'bg-amber-50/70 border-amber-300'
                              : 'bg-slate-50/50 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProgramId(pg.id)}
                            className="mt-0.5 rounded text-amber-600 focus:ring-amber-500 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Layers className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span className="text-[11px] font-bold text-slate-900 truncate">
                                {pg.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {pg.cat ? (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold">
                                  {pg.cat}
                                </span>
                              ) : null}
                              <span className="font-mono text-[9px] text-slate-400 dir-ltr">
                                #{toPersianDigits(pg.id)}
                              </span>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {selectedProgramIds.length === 0 && (
                  <p className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                    هیچ پروژه‌ای انتخاب نشده است؛ در این حالت فهرست پروژه‌های این کاربر کاملاً خالی خواهد بود.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Grouped Granular Checkboxes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {PERMISSION_GROUPS.map((group) => {
          const style = GROUP_COLOR_STYLES[group.color];
          const groupEnabledCount = group.items.filter((i) => Boolean(perms[i.key])).length;
          const allInGroupSelected = groupEnabledCount === group.items.length;

          return (
            <div
              key={group.id}
              className={`rounded-2xl border ${style.border} bg-white overflow-hidden flex flex-col`}
            >
              <div
                className={`px-3.5 py-2.5 ${style.headerBg} border-b ${style.border} flex items-center justify-between gap-2`}
              >
                <div className="min-w-0">
                  <div className={`font-extrabold text-xs ${style.titleText} flex items-center gap-1.5`}>
                    <span className="truncate">{group.title}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${style.badge}`}>
                      {toPersianDigits(groupEnabledCount)}/{toPersianDigits(group.items.length)}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{group.subtitle}</p>
                </div>

                {!isTargetMainAdmin && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group, !allInGroupSelected)}
                    className="shrink-0 px-2 py-1 rounded-lg bg-white/80 hover:bg-white border border-slate-200 text-[10px] font-bold text-slate-700 transition cursor-pointer"
                  >
                    {allInGroupSelected ? 'لغو بخش' : 'همه بخش'}
                  </button>
                )}
              </div>

              <div className="p-3 space-y-2.5 flex-1">
                {group.items.map((item) => {
                  const isLocked =
                    isTargetMainAdmin ||
                    (item.key === 'manageSmsTemplates' && !canGrantSmsTemplates);
                  const isChecked = isTargetMainAdmin ? true : Boolean(perms[item.key]);

                  return (
                    <label
                      key={item.key}
                      className={`flex items-start gap-2.5 p-2 rounded-xl border transition ${
                        isChecked
                          ? 'bg-emerald-50/40 border-emerald-200/80'
                          : 'bg-slate-50/40 border-transparent hover:bg-slate-50'
                      } ${isLocked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isLocked}
                        onChange={(e) => toggleKey(item.key, e.target.checked)}
                        className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-800 leading-snug">
                            {item.label}
                          </span>
                          {item.adminBadge && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-extrabold">
                              <Lock className="w-2.5 h-2.5" />
                              ویژه ادمین
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const UsersTab: React.FC<UsersTabProps> = ({ currentUser, config }) => {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [passwordResets, setPasswordResets] = useState<PasswordResetRecord[]>([]);
  const [availableForms, setAvailableForms] = useState<CustomForm[]>([]);
  const [availablePrograms, setAvailablePrograms] = useState<
    Array<{ id: number; title: string; cat?: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');

  const publicFormTitle = useMemo(
    () => parsePublicFormSchema(config?.publicFormConfig).title || 'فرم درخواست عمومی (اصلی)',
    [config?.publicFormConfig]
  );

  const canGrantSmsTemplates =
    isMainAdmin(currentUser) || hasPermission(currentUser, 'manageSmsTemplates');

  // Create User Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('کارشناس مددکاری');
  const [perms, setPerms] = useState<UserPermissions>(() => ({
    ...ROLE_PRESETS[0].perms,
  }));
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');

  // Edit User Modal State
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPerms, setEditPerms] = useState<UserPermissions>({ ...EMPTY_PERMISSIONS });
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [uList, rList, fList, pList] = await Promise.all([
        api.getUsers(),
        api.getPasswordResets().catch(() => [] as PasswordResetRecord[]),
        api.getForms('picker').catch(() => [] as CustomForm[]),
        api.getPrograms().catch(() => [] as Program[]),
      ]);
      setUsers(uList);
      setPasswordResets(rList);
      setAvailableForms(Array.isArray(fList) ? fList : []);
      setAvailablePrograms(
        (Array.isArray(pList) ? pList : []).map((p) => ({
          id: p.id,
          title: p.title,
          cat: p.cat,
        }))
      );
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const openCreateModal = () => {
    setName('');
    setUsername('');
    setPhone('');
    setPassword('');
    setRole('کارشناس مددکاری');
    setPerms({
      ...ROLE_PRESETS[0].perms,
      manageSmsTemplates: false,
      formAccessScope: 'ALL',
      allowedFormIds: [],
      programVisibilityScope: 'ALL',
      allowedProgramIds: [],
    });
    setCreateError('');
    setShowCreateModal(true);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    setSubmitting(true);
    try {
      const sanitizedPerms = sanitizePermissionsPayload(perms, canGrantSmsTemplates, false);
      await api.createUser({
        name: name.trim(),
        username: username.trim(),
        phone: phone.trim() || null,
        password,
        role: role.trim(),
        perms: sanitizedPerms,
      });
      setShowCreateModal(false);
      loadData();
    } catch (err: any) {
      setCreateError(err.message || 'خطا در ثبت کاربر جدید');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (u: StaffUser) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditPhone(u.phone || '');
    setEditRole(u.role);
    setEditPassword('');
    setEditIsActive(u.isActive !== false);
    setEditPerms(normalizePermissionsForEdit(u.perms, u.username === 'admin'));
    setEditError('');
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');
    setEditSubmitting(true);
    try {
      const sanitizedPerms =
        editingUser.username === 'admin'
          ? normalizePermissionsForEdit(editPerms, true)
          : sanitizePermissionsPayload(
              editPerms,
              canGrantSmsTemplates,
              Boolean(editingUser.perms?.manageSmsTemplates === true)
            );

      const payload: any = {
        name: editName.trim(),
        phone: editPhone.trim() || null,
        role: editRole.trim(),
        isActive: editingUser.username === 'admin' ? true : editIsActive,
        perms: sanitizedPerms,
      };
      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }
      await api.updateUser(editingUser.id, payload);
      setEditingUser(null);
      loadData();
    } catch (err: any) {
      setEditError(err.message || 'خطا در به‌روزرسانی اطلاعات کاربر');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteUser = async (user: StaffUser) => {
    if (user.username === 'admin') {
      return;
    }
    if (!window.confirm(`آیا از حذف دسترسی کاربر «${user.name}» اطمینان دارید؟`)) return;
    try {
      await api.deleteUser(user.id);
      loadData();
    } catch (err: any) {
      setPageError(err.message || 'خطا در حذف کاربر');
    }
  };

  const handleResolveReset = async (id: number) => {
    try {
      await api.resolvePasswordReset(id, 'RESOLVED');
      loadData();
    } catch {
      setPageError('خطا در تعیین وضعیت درخواست');
    }
  };

  const renderUserPermSummary = (u: StaffUser) => {
    if (u.username === 'admin') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-700 text-white text-[10px] font-extrabold">
          <Shield className="w-3 h-3" />
          دسترسی کامل (مدیر کل سامانه)
        </span>
      );
    }

    const normalized = normalizePermissionsForEdit(u.perms, false);
    const totalActive = ALL_PERMISSION_KEYS.filter((k) => Boolean(normalized[k])).length;
    const isRestrictedForms = normalized.formAccessScope === 'SELECTED';
    const allowedIds = Array.isArray(normalized.allowedFormIds) ? normalized.allowedFormIds : [];
    const allowedTitles = allowedIds.map((fid) => {
      if (fid === 'PUBLIC') return publicFormTitle;
      const found = availableForms.find((f) => f.id === fid);
      return found ? found.title : fid;
    });

    const activeGroupBadges = PERMISSION_GROUPS.map((g) => {
      const count = g.items.filter((item) => Boolean(normalized[item.key])).length;
      return { group: g, count, total: g.items.length };
    }).filter((x) => x.count > 0);

    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-slate-500">
          <span>
            {toPersianDigits(totalActive)} از {toPersianDigits(ALL_PERMISSION_KEYS.length)} مجوز فعال
          </span>
          <span>•</span>
          {isRestrictedForms ? (
            <span
              className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold"
              title={allowedTitles.join(' • ') || 'هیچ فرمی انتخاب نشده'}
            >
              فهرست فرم‌ها: محدود به {toPersianDigits(allowedIds.length)} فرم
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
              فهرست همه فرم‌ها
            </span>
          )}
          <span>•</span>
          {normalized.programVisibilityScope === 'OWN_ONLY' ? (
            <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 font-bold">
              پروژه‌ها: فقط پروژه‌های خودش
            </span>
          ) : normalized.programVisibilityScope === 'SELECTED' ? (
            <span
              className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-bold"
              title={
                (Array.isArray(normalized.allowedProgramIds) ? normalized.allowedProgramIds : [])
                  .map((pid) => availablePrograms.find((ap) => ap.id === pid)?.title || `#${pid}`)
                  .join(' • ') || 'هیچ پروژه‌ای انتخاب نشده'
              }
            >
              پروژه‌ها: محدود به{' '}
              {toPersianDigits(
                Array.isArray(normalized.allowedProgramIds)
                  ? normalized.allowedProgramIds.length
                  : 0
              )}{' '}
              پروژه
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
              فهرست همه پروژه‌ها
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1 max-w-md">
          {activeGroupBadges.length === 0 ? (
            <span className="text-[10px] text-rose-600 bg-rose-50 px-2 py-0.5 rounded">
              بدون دسترسی فعال
            </span>
          ) : (
            activeGroupBadges.map(({ group, count, total }) => {
              const style = GROUP_COLOR_STYLES[group.color];
              return (
                <span
                  key={group.id}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${style.badge}`}
                  title={group.items
                    .filter((i) => Boolean(normalized[i.key]))
                    .map((i) => i.label)
                    .join(' • ')}
                >
                  {group.title} ({toPersianDigits(count)}/{toPersianDigits(total)})
                </span>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
              مدیریت پرسنل و تعیین دقیق سطوح دسترسی (RBAC)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              برای هر کاربر می‌توانید علاوه بر مجوزهای هر بخش، دقیقاً مشخص کنید فهرست کدام فرم‌ها (فرم عمومی یا هر یک از فرم‌های سفارشی) برای او نمایش داده شود.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl shadow transition shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>تعریف کاربر جدید با دسترسی اختصاصی</span>
        </button>
      </div>

      {pageError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs">
          {pageError}
        </div>
      )}

      {/* Users List Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-600" />
            فهرست پرسنل و کاربران دارای دسترسی
          </h4>
          <span className="text-xs text-slate-500">
            {loading ? '...' : `${toPersianDigits(users.length)} کاربر ثبت‌شده`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-4">مشخصات کاربر</th>
                <th className="py-3.5 px-4">نام کاربری / موبایل</th>
                <th className="py-3.5 px-4">نقش سازمانی</th>
                <th className="py-3.5 px-4">خلاصه مجوزهای فعال و فرم‌ها</th>
                <th className="py-3.5 px-4 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {users.map((u) => (
                <tr
                  key={u.id}
                  className={`hover:bg-slate-50/70 transition ${
                    u.isActive === false ? 'opacity-60' : ''
                  }`}
                >
                  <td className="py-3.5 px-4 font-bold text-slate-900">
                    <div>{u.name}</div>
                    {u.isActive === false && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px]">
                        غیرفعال
                      </span>
                    )}
                  </td>

                  <td className="py-3.5 px-4 space-y-0.5">
                    <div className="font-mono text-emerald-800 dir-ltr text-right">
                      @{u.username}
                    </div>
                    {u.phone ? (
                      <div className="font-mono text-[11px] text-slate-500 flex items-center gap-1 justify-end dir-ltr">
                        <span>{u.phone}</span>
                        <Smartphone className="w-3 h-3 text-emerald-600" />
                      </div>
                    ) : (
                      <span className="text-[10px] text-amber-600">موبایل ثبت نشده</span>
                    )}
                  </td>

                  <td className="py-3.5 px-4">
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 font-medium">
                      {u.role}
                    </span>
                  </td>

                  <td className="py-3.5 px-4">{renderUserPermSummary(u)}</td>

                  <td className="py-3.5 px-4 text-center">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        title="ویرایش کاربر و تنظیم دسترسی‌ها"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg text-[11px] font-bold transition cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>دسترسی‌ها / ویرایش</span>
                      </button>

                      {u.username !== 'admin' ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          title="حذف دسترسی کاربر"
                          className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-bold px-1">
                          مدیر اصلی
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Reset Requests Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-600" />
            درخواست‌های بازیابی رمز عبور پرسنل
          </h4>
          <span className="text-xs text-slate-500">
            {toPersianDigits(passwordResets.filter((r) => r.status === 'PENDING').length)} درخواست در انتظار
          </span>
        </div>

        {passwordResets.length === 0 ? (
          <div className="p-6 text-center text-slate-400 text-xs">
            هیچ درخواست بازیابی رمزی ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">نام کاربری</th>
                  <th className="py-3 px-4">تاریخ درخواست</th>
                  <th className="py-3 px-4">توضیحات</th>
                  <th className="py-3 px-4">وضعیت</th>
                  <th className="py-3 px-4 text-center">اقدام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {passwordResets.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">
                      {r.username}
                    </td>
                    <td className="py-3 px-4 text-slate-500 font-mono">{r.requestDate}</td>
                    <td className="py-3 px-4 text-slate-600">{r.note || '—'}</td>
                    <td className="py-3 px-4">
                      {r.status === 'PENDING' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          در انتظار بررسی
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          حل شده
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {r.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => handleResolveReset(r.id)}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold transition cursor-pointer"
                        >
                          علامت‌گذاری به عنوان حل‌شده
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create New User Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 !m-0 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                    تعریف کاربر جدید با سطوح دسترسی اختصاصی
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    اطلاعات هویتی را وارد کرده و دقیقاً مجوزها و فرم‌های مجاز را انتخاب کنید.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    نام و نام خانوادگی <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: سرکار خانم کریمی"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    نام کاربری (انگلیسی) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: karimi"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-mono dir-ltr text-right"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    سمت / عنوان نقش <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: کارشناس ارشد مددکاری"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    شماره موبایل (جهت ورود پیامکی)
                  </label>
                  <input
                    type="tel"
                    placeholder="09123456789"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-mono dir-ltr text-right"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    کلمه عبور اولیه <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="حداقل ۶ کاراکتر"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-mono dir-ltr text-right"
                  />
                </div>
              </div>

              <PermissionsMatrixEditor
                perms={perms}
                onChange={setPerms}
                onApplyPreset={(roleTitle, nextPerms) => {
                  setRole(roleTitle);
                  setPerms(nextPerms);
                }}
                canGrantSmsTemplates={canGrantSmsTemplates}
                availableForms={availableForms}
                availablePrograms={availablePrograms}
                publicFormTitle={publicFormTitle}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2.5 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl shadow inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{submitting ? 'در حال ثبت...' : 'ثبت کاربر با دسترسی‌های انتخابی'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 !m-0 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Edit2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                    ویرایش اطلاعات و دسترسی‌های کاربر: {editingUser.name} (@{editingUser.username})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    تغییرات دسترسی و فرم‌های مجاز بلافاصله پس از ذخیره روی نشست کاربر اعمال می‌شود.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs">
                {editError}
              </div>
            )}

            <form onSubmit={handleUpdateUser} className="space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    نام و نام خانوادگی
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    سمت / عنوان نقش
                  </label>
                  <input
                    type="text"
                    required
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    شماره موبایل (ورود پیامکی)
                  </label>
                  <input
                    type="tel"
                    placeholder="09123456789"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500 font-mono dir-ltr text-right"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    تغییر رمز عبور (اختیاری)
                  </label>
                  <input
                    type="password"
                    placeholder="خالی = بدون تغییر"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500 dir-ltr text-right"
                  />
                </div>

                {editingUser.username !== 'admin' && (
                  <div className="sm:col-span-2 lg:col-span-4 pt-1">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsActive}
                        onChange={(e) => setEditIsActive(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="font-bold text-slate-700">حساب کاربری فعال باشد (امکان ورود به پنل مدیریت)</span>
                    </label>
                  </div>
                )}
              </div>

              <PermissionsMatrixEditor
                perms={editPerms}
                onChange={setEditPerms}
                onApplyPreset={(roleTitle, nextPerms) => {
                  setEditRole(roleTitle);
                  setEditPerms(nextPerms);
                }}
                canGrantSmsTemplates={canGrantSmsTemplates}
                isTargetMainAdmin={editingUser.username === 'admin'}
                availableForms={availableForms}
                availablePrograms={availablePrograms}
                publicFormTitle={publicFormTitle}
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2.5 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl shadow inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{editSubmitting ? 'در حال ذخیره...' : 'ذخیره تغییرات و دسترسی‌ها'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
