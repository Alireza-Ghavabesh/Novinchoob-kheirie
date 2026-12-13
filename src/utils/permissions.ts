import { StaffUser, UserPermissions } from '../types';

export type PermissionScopeKey = 'formAccessScope' | 'programVisibilityScope';

export type PermissionKey = Exclude<
  keyof UserPermissions,
  'formAccessScope' | 'allowedFormIds' | 'programVisibilityScope' | 'allowedProgramIds'
>;

export interface PermissionItemDef {
  key: PermissionKey;
  label: string;
  description: string;
  adminBadge?: boolean;
}

export interface PermissionGroupDef {
  id: string;
  title: string;
  subtitle: string;
  color: 'emerald' | 'teal' | 'indigo' | 'blue' | 'amber' | 'rose' | 'slate' | 'cyan';
  items: PermissionItemDef[];
}

export const PERMISSION_GROUPS: PermissionGroupDef[] = [
  {
    id: 'inbox',
    title: 'متقاضیان و کارتابل پرونده‌ها',
    subtitle: 'مدیریت فهرست درخواست‌های عمومی و فرم‌های ساخته‌شده',
    color: 'emerald',
    items: [
      {
        key: 'viewInbox',
        label: 'مشاهده فهرست متقاضیان و پرونده‌ها',
        description: 'دسترسی به تب متقاضیان، مشاهده فرم‌های مجاز و جزئیات کامل هر پرونده',
      },
      {
        key: 'createRequest',
        label: 'ثبت دستی پرونده متقاضی (فرم عمومی)',
        description: 'امکان ثبت درخواست جدید برای مددجو از داخل پنل مدیریت',
      },
      {
        key: 'editInspectionStatus',
        label: 'ثبت و تغییر وضعیت بازرسی میدانی',
        description: 'به‌روزرسانی وضعیت بازرسی میدانی (تأیید شده / در حال بررسی / انجام نشده) بدون مجوز تصویب مالی',
      },
      {
        key: 'editProposedBudget',
        label: 'ثبت و ویرایش بودجه پیشنهادی',
        description: 'تعیین مبلغ بودجه پیشنهادی برای هر پرونده صرفاً از داخل پنجره جزئیات (دکمه چشم)',
      },
      {
        key: 'decideInbox',
        label: 'تغییر وضعیت، رد و تصویب نهایی پرونده',
        description: 'تأیید نهایی، رد، ثبت نقص مدارک و تعیین مبلغ مصوب برای متقاضیان',
      },
      {
        key: 'deleteInbox',
        label: 'حذف پرونده یا پاسخ فرم',
        description: 'مجوز حذف دائمی پرونده‌های ثبت‌شده در کارتابل متقاضیان',
      },
      {
        key: 'exportInbox',
        label: 'خروجی اکسل / CSV از فهرست‌ها',
        description: 'دریافت فایل خروجی از لیست متقاضیان و پاسخ‌های هر فرم',
      },
    ],
  },
  {
    id: 'management_cartable',
    title: 'کارتابل مدیریت و اعلانات مدیریتی',
    subtitle: 'کنترل دسترسی به کارتابل دفتر مدیریت، تصویب مبالغ و ارسال اعلان به مدیریت',
    color: 'amber',
    items: [
      {
        key: 'viewManagementCartable',
        label: 'مشاهده تب «کارتابل مدیریت»',
        description: 'دسترسی اختصاصی به تب کارتابل مدیریت و مشاهده پرونده‌های آماده ارائه‌شده به مدیریت (بدون این تیک تب مخفی است)',
        adminBadge: true,
      },
      {
        key: 'sendToManagementCartable',
        label: 'ارسال پرونده‌ها به کارتابل مدیریت',
        description: 'نمایش دکمه «ارسال در کارتابل مدیریت» در پنجره جزئیات (چشم) برای ارجاع پرونده آماده به دفتر مدیریت',
      },
      {
        key: 'approveManagementCartable',
        label: 'تصویب و تعیین مبلغ مصوب',
        description: 'ثبت و تایید مبلغ مصوب نهایی پرونده‌ها هم در کارتابل مدیریت و هم در پنجره جزئیات (دکمه چشم)',
        adminBadge: true,
      },
      {
        key: 'sendManagementAlert',
        label: 'ارسال اعلان به مدیریت (بالای فهرست)',
        description: 'امکان استفاده از دکمه «ارسال اعلان به مدیریت» (پیامک / پوش) در بالای فهرست متقاضیان فرم‌ها',
      },
    ],
  },
  {
    id: 'beneficiary_notify',
    title: 'ارتباط با مددجویان و اعلانات',
    subtitle: 'تعیین دقیق کانال‌های مجاز پیام‌رسانی به مددجو',
    color: 'teal',
    items: [
      {
        key: 'sendBeneficiaryBell',
        label: 'ارسال اعلان زنگوله پروفایل مددجو',
        description: 'ثبت پیام در بخش اعلانات (زنگوله) داخل پروفایل مددجو',
      },
      {
        key: 'sendBeneficiarySms',
        label: 'ارسال پیامک (فقط از متن‌های مجاز)',
        description: 'ارسال پیامک به مددجو صرفاً از میان متن‌های از پیش ثبت‌شده توسط ادمین',
      },
      {
        key: 'sendBeneficiaryPush',
        label: 'ارسال پوش نوتیفیکیشن گوشی',
        description: 'ارسال اعلان لحظه‌ای روی مرورگر/گوشی مددجویانی که پوش را فعال کرده‌اند',
      },
    ],
  },
  {
    id: 'forms',
    title: 'فرم‌ساز، فیلدها و موجودیت‌ها',
    subtitle: 'طراحی فرم‌های اختصاصی، فیلدهای فرم عمومی و موجودیت‌ها',
    color: 'indigo',
    items: [
      {
        key: 'viewForms',
        label: 'مشاهده فرم‌ساز و پاسخ‌های فرم‌ها',
        description: 'دسترسی به تب فرم‌ساز و مشاهده ساختار و پاسخ‌های فرم‌های مجاز',
      },
      {
        key: 'manageForms',
        label: 'ایجاد، ویرایش، حذف و فعال‌سازی فرم‌ها',
        description: 'طراحی فرم جدید، ویرایش فرم عمومی، تغییر نمایش در پروفایل مددجو و تنظیم وضعیت بازرسی هر فرم',
      },
      {
        key: 'manageEntities',
        label: 'مدیریت موجودیت‌ها و دسته‌بندی نیازها',
        description: 'تعریف بانک موجودیت‌های تکرارشونده (فرزندان/دارایی‌ها) و دسته‌بندی‌های موضوع نیاز',
      },
    ],
  },
  {
    id: 'portals',
    title: 'صفحات ورود اختصاصی',
    subtitle: 'مدیریت لینک‌های ورود اختصاصی برای پویش‌ها و دوره‌ها',
    color: 'cyan',
    items: [
      {
        key: 'viewPortals',
        label: 'مشاهده فهرست صفحات ورود اختصاصی',
        description: 'دسترسی به تب صفحات ورود اختصاصی و کپی لینک صفحات ساخته‌شده',
      },
      {
        key: 'managePortals',
        label: 'ایجاد، ویرایش و حذف صفحات ورود اختصاصی',
        description: 'ساخت صفحه ورود اختصاصی جدید، تغییر ظاهر و اتصال به پروژه‌ها',
      },
    ],
  },
  {
    id: 'programs',
    title: 'طرح‌ها، پروژه‌ها و شرکت‌کنندگان',
    subtitle: 'مدیریت طرح‌های حمایتی، شرکت‌کنندگان و ارسال شرطی',
    color: 'blue',
    items: [
      {
        key: 'viewProg',
        label: 'مشاهده طرح‌ها و پروژه‌ها',
        description: 'مشاهده فهرست، مشخصات و زنجیره گزارشات طرح‌های خیریه (فقط خواندنی)',
      },
      {
        key: 'submitProgramReport',
        label: 'ثبت گزارش روند و مستندات پروژه (مجری)',
        description: 'ارسال گزارش کار پیشرفت همراه با پیوست مستندات و مدارک برای تایید مدیر پروژه',
      },
      {
        key: 'reviewProgramReports',
        label: 'تایید گزارشات و تغییر استیت‌های پروژه (مدیر)',
        description: 'بررسی و تایید/رد گزارشات مجری و تغییر استیت پروژه در مراحل مختلف (امکان‌سنجی، تامین بودجه و...)',
      },
      {
        key: 'createProg',
        label: 'ایجاد و ویرایش طرح، پروژه و استیت‌ها',
        description: 'تعریف طرح/پروژه جدید، تعریف و ویرایش استیت‌های پروژه و اتصال صفحه ورود و فرم ثبت‌نام',
      },
      {
        key: 'decideProg',
        label: 'تصویب نهایی، بودجه و حذف طرح‌ها',
        description: 'تعیین بودجه مصوب، تغییر وضعیت نهایی و حذف طرح‌ها',
      },
      {
        key: 'viewProjectParticipants',
        label: 'مشاهده فهرست شرکت‌کنندگان پروژه‌ها',
        description: 'دسترسی به بخش شرکت‌کنندگان هر پروژه و مشاهده اطلاعات ثبت‌نام‌کنندگان',
      },
      {
        key: 'manageProjectNotifications',
        label: 'ارسال شرطی و قوانین خودکار شرکت‌کنندگان',
        description: 'ارسال گروهی/شرطی پیامک و اعلان و تعریف قوانین خودکار برای شرکت‌کنندگان پروژه',
      },
      {
        key: 'manageProgramBuilder',
        label: 'طراحی فیلدها و دسته‌بندی پروژه‌ها',
        description: 'سفارشی‌سازی فیلدها و دسته‌بندی‌های فرم ثبت طرح و پروژه',
      },
    ],
  },
  {
    id: 'finance_calendar',
    title: 'مالی و تقویم اجرایی',
    subtitle: 'گزارش‌های مالی، اعتبارات و تقویم فعالیت‌ها',
    color: 'amber',
    items: [
      {
        key: 'viewFin',
        label: 'مشاهده گزارشات مالی و اعتبارات',
        description: 'دسترسی به تب مالی و نمودار مصارف خیریه',
      },
      {
        key: 'viewCalendar',
        label: 'مشاهده تقویم اجرایی',
        description: 'دسترسی به تب تقویم و رویدادهای طرح‌ها',
      },
    ],
  },
  {
    id: 'sms',
    title: 'پیامک و متن‌های مجاز',
    subtitle: 'تنظیمات قاصدک، قوانین خودکار و بانک متن‌های مجاز پیامک',
    color: 'rose',
    items: [
      {
        key: 'manageSms',
        label: 'تنظیمات سامانه پیامک، قوانین خودکار و گزارشات',
        description: 'دسترسی به تب پیامک، مشاهده تاریخچه و تنظیم شروط خودکار',
      },
      {
        key: 'manageSmsTemplates',
        label: 'ثبت و ویرایش بانک متن‌های مجاز پیامک',
        description: 'اختصاصی ادمین: تعریف، ویرایش و حذف متن‌های مجاز برای ارسال پیامک به مددجویان',
        adminBadge: true,
      },
    ],
  },
  {
    id: 'program_ownership',
    title: 'مالکیت پروژه و گزارش‌های شخصی',
    subtitle: 'تعیین کنید کاربر فقط پروژه‌های خودش را ببیند و گزارش‌ها را تا قبل از تایید ویرایش کند',
    color: 'amber',
    items: [
      {
        key: 'reportOwnProgramsOnly',
        label: 'ثبت گزارش فقط روی پروژه‌های خود کاربر',
        description: 'کاربر تنها می‌تواند برای پروژه‌هایی که خودش ایجاد کرده گزارش روند کار ثبت کند',
      },
      {
        key: 'editOwnReportUntilApproved',
        label: 'ویرایش گزارش شخصی تا قبل از تایید مدیر',
        description: 'تا زمانی که گزارش در وضعیت «در انتظار بررسی» است، خود کاربر می‌تواند متن و پیوست‌های گزارشش را اصلاح کند',
      },
    ],
  },
  {
    id: 'admin',
    title: 'تنظیمات سامانه و مدیریت کاربران',
    subtitle: 'پیکربندی کل سامانه، لینک‌های ورود و مدیریت دسترسی کادر',
    color: 'slate',
    items: [
      {
        key: 'manageUsers',
        label: 'مدیریت کاربران و تعیین دسترسی‌ها',
        description: 'ایجاد، ویرایش، غیرفعال‌سازی کاربران و تنظیم سطح دسترسی‌ها',
      },
      {
        key: 'manageSettings',
        label: 'تنظیمات کل سامانه، هویت و پشتیبان‌گیری',
        description: 'تغییر نام مؤسسه، دسته‌بندی‌ها، لینک‌های ورود و تهیه نسخه پشتیبان',
      },
    ],
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) =>
  g.items.map((i) => i.key)
);

export const EMPTY_PERMISSIONS: UserPermissions = ALL_PERMISSION_KEYS.reduce(
  (acc, key) => {
    acc[key] = false;
    return acc;
  },
  { formAccessScope: 'ALL', allowedFormIds: [] } as UserPermissions
);

export interface RolePreset {
  id: string;
  label: string;
  roleTitle: string;
  perms: UserPermissions;
}

export const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'caseworker',
    label: 'کارشناس مددکاری',
    roleTitle: 'کارشناس مددکاری',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      createRequest: true,
      editInspectionStatus: true,
      editProposedBudget: true,
      decideInbox: true,
      exportInbox: true,
      sendToManagementCartable: true,
      sendManagementAlert: true,
      sendBeneficiaryBell: true,
      sendBeneficiarySms: true,
      sendBeneficiaryPush: true,
      viewCalendar: true,
    },
  },
  {
    id: 'management_office',
    label: 'مسئول دفتر مدیریت (کارتابل و تصویب مبلغ)',
    roleTitle: 'مسئول دفتر مدیریت',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewManagementCartable: true,
      approveManagementCartable: true,
      sendToManagementCartable: true,
      viewInbox: true,
      viewForms: true,
      viewCalendar: true,
    },
  },
  {
    id: 'field_inspector',
    label: 'بازرس میدانی (بدون تصویب مالی)',
    roleTitle: 'بازرس میدانی',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      editInspectionStatus: true,
      editProposedBudget: true,
      sendBeneficiaryBell: true,
      viewCalendar: true,
    },
  },
  {
    id: 'reviewer_readonly',
    label: 'مشاهده‌گر پرونده (فقط خواندنی)',
    roleTitle: 'مشاهده‌گر پرونده‌ها',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      viewForms: true,
      viewProg: true,
      viewProjectParticipants: true,
      viewCalendar: true,
    },
  },
  {
    id: 'forms_manager',
    label: 'مسئول فرم‌ساز و پذیرش',
    roleTitle: 'کارشناس فرم‌ساز و پذیرش',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      editInspectionStatus: true,
      editProposedBudget: true,
      decideInbox: true,
      exportInbox: true,
      sendBeneficiaryBell: true,
      sendBeneficiarySms: true,
      sendBeneficiaryPush: true,
      viewForms: true,
      manageForms: true,
      manageEntities: true,
      viewPortals: true,
      managePortals: true,
      viewCalendar: true,
    },
  },
  {
    id: 'project_executor',
    label: 'مجری و گزارش‌دهنده پروژه',
    roleTitle: 'مجری پروژه',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewProg: true,
      submitProgramReport: true,
      reviewProgramReports: false,
      viewCalendar: true,
    },
  },
  {
    id: 'project_manager',
    label: 'مدیر و ناظر پروژه (تایید گزارش و استیت)',
    roleTitle: 'مدیر پروژه',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewProg: true,
      createProg: true,
      submitProgramReport: true,
      reviewProgramReports: true,
      decideProg: true,
      viewProjectParticipants: true,
      viewCalendar: true,
    },
  },
  {
    id: 'finance_officer',
    label: 'مسئول مالی و طرح‌ها',
    roleTitle: 'مسئول مالی',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      editProposedBudget: true,
      exportInbox: true,
      viewProg: true,
      createProg: true,
      submitProgramReport: true,
      reviewProgramReports: true,
      decideProg: true,
      viewProjectParticipants: true,
      viewFin: true,
      viewCalendar: true,
    },
  },
  {
    id: 'executive_manager',
    label: 'مدیر اجرایی (بدون ثبت متن پیامک)',
    roleTitle: 'مدیر اجرایی',
    perms: {
      ...EMPTY_PERMISSIONS,
      viewInbox: true,
      createRequest: true,
      editInspectionStatus: true,
      editProposedBudget: true,
      decideInbox: true,
      deleteInbox: true,
      exportInbox: true,
      viewManagementCartable: true,
      sendToManagementCartable: true,
      approveManagementCartable: true,
      sendManagementAlert: true,
      sendBeneficiaryBell: true,
      sendBeneficiarySms: true,
      sendBeneficiaryPush: true,
      viewForms: true,
      manageForms: true,
      manageEntities: true,
      viewPortals: true,
      managePortals: true,
      viewProg: true,
      createProg: true,
      submitProgramReport: true,
      reviewProgramReports: true,
      decideProg: true,
      viewProjectParticipants: true,
      manageProjectNotifications: true,
      manageProgramBuilder: true,
      viewFin: true,
      viewCalendar: true,
      manageSms: true,
      manageSmsTemplates: false,
      manageUsers: true,
      manageSettings: true,
    },
  },
];

export function isMainAdmin(user?: StaffUser | null): boolean {
  return Boolean(user && user.username === 'admin');
}

/**
 * Checks if a staff user has a specific granular permission.
 * Preserves backwards compatibility for legacy users whose stored perms JSON
 * was created before granular keys were added (when a new key is `undefined`),
 * while strictly restricting `manageSmsTemplates` to admin or explicit grant.
 */
export type ProgramVisibilityScope = 'ALL' | 'OWN_ONLY' | 'SELECTED';

export function getProgramVisibilityScope(
  user: StaffUser | null | undefined
): ProgramVisibilityScope {
  if (!user) return 'ALL';
  if (user.username === 'admin') return 'ALL';
  const scope = (user.perms || {}).programVisibilityScope;
  if (scope === 'OWN_ONLY') return 'OWN_ONLY';
  if (scope === 'SELECTED') return 'SELECTED';
  return 'ALL';
}

/** شناسه پروژه‌های مجاز کاربر (وقتی دامنه SELECTED است) */
export function getAllowedProgramIds(user: StaffUser | null | undefined): number[] {
  if (!user) return [];
  const raw = (user.perms || {}).allowedProgramIds;
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  );
}

/** آیا این پروژه متعلق به کاربر جاری است؟ (برای محدودسازی «فقط پروژه‌های خودم») */
export function isProgramOwner(program: any, user: StaffUser | null | undefined): boolean {
  if (!program || !user) return false;
  const ownerId = program.ownerId ? String(program.ownerId) : '';
  const ownerUsername = program.ownerUsername ? String(program.ownerUsername) : '';
  if (ownerId && user.id && ownerId === String(user.id)) return true;
  if (ownerUsername && user.username && ownerUsername.toLowerCase() === user.username.toLowerCase())
    return true;
  return false;
}

/** آیا کاربر به این پروژه دسترسی دارد؟ (هنگام OWN_ONLY، فقط پروژه‌های خودش) */
export function canViewProgram(
  program: any,
  user: StaffUser | null | undefined
): boolean {
  if (!user) return false;
  const scope = getProgramVisibilityScope(user);
  if (scope === 'ALL') return true;
  // مدیر و بازبین همیشه همه پروژه‌ها را می‌بینند
  if (hasPermission(user, 'reviewProgramReports') || hasPermission(user, 'decideProg')) return true;
  if (scope === 'OWN_ONLY') return isProgramOwner(program, user);
  if (scope === 'SELECTED') return getAllowedProgramIds(user).includes(Number(program?.id));
  return true;
}

/** آیا کاربر می‌تواند برای این پروژه گزارش ثبت/ویرایش کند؟ */
export function canOperateOnProgram(
  program: any,
  user: StaffUser | null | undefined
): boolean {
  if (!user) return false;
  if (!hasPermission(user, 'reportOwnProgramsOnly')) return true;
  return isProgramOwner(program, user);
}

export function hasPermission(user: StaffUser | null | undefined, key: PermissionKey): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  const p = user.perms || {};

  // Strictly admin-only or explicit grant
  if (key === 'manageSmsTemplates') {
    return p.manageSmsTemplates === true;
  }
  if (key === 'viewManagementCartable') {
    return p.viewManagementCartable === true;
  }

  if (typeof p[key] === 'boolean') {
    return Boolean(p[key]);
  }

  // Backwards-compatibility fallbacks ONLY when the granular key is undefined
  switch (key) {
    case 'createRequest':
    case 'exportInbox':
      return Boolean(p.viewInbox || p.decideInbox);
    case 'editInspectionStatus':
    case 'editProposedBudget':
    case 'deleteInbox':
    case 'sendToManagementCartable':
    case 'approveManagementCartable':
    case 'sendManagementAlert':
      return Boolean(p.decideInbox);
    case 'sendBeneficiaryBell':
    case 'sendBeneficiarySms':
    case 'sendBeneficiaryPush':
      return Boolean(p.decideInbox || p.viewInbox);
    case 'viewForms':
    case 'manageForms':
    case 'manageUsers':
    case 'manageSms':
      return Boolean(p.manageSettings);
    case 'manageEntities':
      return Boolean(p.manageForms || p.manageSettings);
    case 'viewPortals':
      return Boolean(
        p.viewForms || p.manageForms || p.viewProg || p.createProg || p.decideProg || p.manageSettings
      );
    case 'managePortals':
      return Boolean(p.manageForms || p.manageSettings || p.createProg || p.decideProg);
    case 'submitProgramReport':
      return Boolean(p.createProg || p.decideProg || p.viewProg);
    case 'reviewProgramReports':
      return Boolean(p.decideProg);
    case 'viewProjectParticipants':
      return Boolean(p.viewProg || p.createProg || p.decideProg);
    case 'manageProjectNotifications':
      return Boolean(p.createProg || p.decideProg);
    case 'manageProgramBuilder':
      return Boolean(p.manageSettings || p.createProg || p.decideProg);
    case 'reportOwnProgramsOnly':
      return false;
    case 'editOwnReportUntilApproved':
      return false;
    case 'viewCalendar':
      return true;
    default:
      return false;
  }
}

export function getFormAccessScope(user: StaffUser | null | undefined): 'ALL' | 'SELECTED' {
  if (!user || user.username === 'admin') return 'ALL';
  return user.perms?.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL';
}

export function getAllowedFormIds(user: StaffUser | null | undefined): string[] {
  const raw = user?.perms?.allowedFormIds;
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.map((id) => String(id || '').trim()).filter(Boolean)));
}

/**
 * Checks whether a staff user is permitted to view/access a specific form list
 * ('PUBLIC' for main public request form, or customForm.id for a custom form).
 */
export function canAccessForm(user: StaffUser | null | undefined, formId: string): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  if (getFormAccessScope(user) !== 'SELECTED') return true;
  const normalizedTarget = formId === 'PUBLIC_REQUEST' ? 'PUBLIC' : String(formId || '').trim();
  if (!normalizedTarget) return false;
  return getAllowedFormIds(user).includes(normalizedTarget);
}

export function normalizePermissionsForEdit(
  perms?: UserPermissions | null,
  isAdminUser = false
): UserPermissions {
  if (isAdminUser) {
    return ALL_PERMISSION_KEYS.reduce(
      (acc, k) => {
        acc[k] = true;
        return acc;
      },
      { formAccessScope: 'ALL', allowedFormIds: [] } as UserPermissions
    );
  }
  const fakeUser: StaffUser = {
    id: 'tmp',
    username: 'tmp',
    name: 'tmp',
    role: 'tmp',
    perms: perms || {},
  };
  const result = ALL_PERMISSION_KEYS.reduce((acc, k) => {
    acc[k] = hasPermission(fakeUser, k);
    return acc;
  }, {} as UserPermissions);
  result.formAccessScope = perms?.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL';
  result.programVisibilityScope =
    perms?.programVisibilityScope === 'OWN_ONLY'
      ? 'OWN_ONLY'
      : perms?.programVisibilityScope === 'SELECTED'
      ? 'SELECTED'
      : 'ALL';
  result.allowedProgramIds = Array.isArray(perms?.allowedProgramIds)
    ? Array.from(
        new Set(
          perms.allowedProgramIds
            .map((x) => Number(x))
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      )
    : [];
  result.allowedFormIds = Array.isArray(perms?.allowedFormIds)
    ? Array.from(new Set(perms.allowedFormIds.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];
  return result;
}

export function sanitizePermissionsPayload(
  perms: UserPermissions | null | undefined,
  canGrantSmsTemplates: boolean,
  existingSmsTemplatePerm = false
): UserPermissions {
  const src = perms || {};
  const out: UserPermissions = { ...EMPTY_PERMISSIONS };
  for (const key of ALL_PERMISSION_KEYS) {
    if (key === 'manageSmsTemplates') {
      out.manageSmsTemplates = canGrantSmsTemplates
        ? Boolean(src.manageSmsTemplates)
        : Boolean(existingSmsTemplatePerm);
    } else {
      out[key] = Boolean(src[key]);
    }
  }
  out.formAccessScope = src.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL';
  out.programVisibilityScope =
    src.programVisibilityScope === 'OWN_ONLY'
      ? 'OWN_ONLY'
      : src.programVisibilityScope === 'SELECTED'
      ? 'SELECTED'
      : 'ALL';
  out.allowedProgramIds =
    out.programVisibilityScope === 'SELECTED' && Array.isArray(src.allowedProgramIds)
      ? Array.from(
          new Set(
            src.allowedProgramIds
              .map((x: any) => Number(x))
              .filter((n: number) => Number.isFinite(n) && n > 0)
          )
        )
      : [];
  out.allowedFormIds =
    out.formAccessScope === 'SELECTED' && Array.isArray(src.allowedFormIds)
      ? Array.from(new Set(src.allowedFormIds.map((x) => String(x || '').trim()).filter(Boolean)))
      : [];
  return out;
}

export function getPermissionLabel(key: PermissionKey): string {
  for (const g of PERMISSION_GROUPS) {
    const found = g.items.find((i) => i.key === key);
    if (found) return found.label;
  }
  return key;
}

export function renderSmsTemplatePreview(
  body: string,
  vars?: {
    name?: string | null;
    trackingCode?: string | null;
    instName?: string | null;
    formTitle?: string | null;
  }
): string {
  return String(body || '')
    .replace(/\{name\}/g, vars?.name?.trim() || 'مددجوی گرامی')
    .replace(/\{trackingCode\}/g, vars?.trackingCode?.trim() || '---')
    .replace(/\{instName\}/g, vars?.instName?.trim() || 'مؤسسه خیریه')
    .replace(/\{formTitle\}/g, vars?.formTitle?.trim() || 'فرم پرونده');
}
