export interface AppConfig {
  id: number;
  instName: string;
  automationTitle: string;
  logoDataUrl: string | null;
  phone: string;
  address: string;
  notice: string;
  loginTitle?: string;
  loginSubtitle?: string;
  loginWelcomeNote?: string;
  loginFooterText?: string;
  loginTheme?: 'emerald' | 'teal' | 'slate' | 'amber' | 'indigo' | string;
  loginBgDataUrl?: string | null;
  loginShowLogo?: boolean;
  loginAllowPassword?: boolean;
  loginAllowOtp?: boolean;
  loginShowBackLink?: boolean;
  appDomain?: string;
  publicFormConfig?: string;
  adminLoginSlug?: string;
  beneficiaryLoginSlug?: string;
  hideAdminLoginButton?: boolean;
  beneficiaryLoginConfig?: string;
  programFormConfig?: string;
  showApprovedAmountInBeneficiaryPortal?: boolean;
  showRejectionReasonInBeneficiaryPortal?: boolean;
}

export interface Category {
  id: number;
  name: string;
}

export interface BeneficiaryRequest {
  id: number;
  trackingCode: string;
  name: string;
  nid: string;
  phone: string;
  birthDate: string;
  guardian: string;
  dependents: number;
  housing: string;
  cat: string;
  requestedAmount: number;
  approvedAmount: number;
  desc: string;
  address: string;
  status: 'PENDING' | 'APPROVED' | 'NEEDS_INFO' | 'REJECTED';
  note?: string | null;
  approvedDate?: string | null;
  approvedBy?: string | null;
  inspectionStatus?: string | null;
  proposedBudget?: number | null;
  proposedBudgetNote?: string | null;
  paymentType?: 'موردی' | 'مستمری بگیر' | string | null;
  sentToManagement?: boolean;
  sentToManagementAt?: string | null;
  sentToManagementBy?: string | null;
  managementNote?: string | null;
  customFields?: string | null;
  beneficiaryId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramAttachment {
  fileUrl: string;
  fileName: string;
  fileSize?: number;
  mimeType?: string;
}

export interface ProgramLog {
  id: number;
  programId: number;
  seqNumber?: number;
  entryType?: 'WORK_REPORT' | 'STAGE_CHANGE' | string;
  date: string;
  time?: string;
  note: string;
  stageId?: number;
  stageTitle?: string;
  toStageId?: number | null;
  toStageTitle?: string | null;
  progressPercent?: number | null;
  attachments?: string | ProgramAttachment[];
  authorId?: string | null;
  authorName?: string;
  authorRole?: string;
  reviewStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  reviewNote?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface Program {
  id: number;
  title: string;
  cat: string;
  requestedBudget: number;
  approvedBudget: number;
  volunteers: number;
  roles?: string | null;
  desc: string;
  startDate: string;
  endDate: string;
  status: 'PENDING' | 'APPROVED' | 'NEEDS_REVISION' | 'REJECTED';
  pipelineStage: number; // active stage id
  pipelineStages?: string | null; // JSON array of ProjectStageDef
  progressPercent: number; // 0 to 100
  approvedDate?: string | null;
  approvedBy?: string | null;
  ownerId?: string | null;
  ownerUsername?: string | null;
  ownerName?: string | null;
  sentToManagement?: boolean;
  sentToManagementAt?: string | null;
  sentToManagementBy?: string | null;
  managementNote?: string | null;
  customFields?: string | null;
  fieldSchema?: string | null;
  loginPortalId?: string | null;
  registrationFormIds?: string | null;
  notificationRules?: string | null;
  participantsCount?: number;
  logs: ProgramLog[];
  createdAt: string;
  updatedAt: string;
}

export interface LoginPortal {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  welcomeNote: string;
  phoneLabel: string;
  phoneHelperText: string;
  submitButtonText: string;
  verifyButtonText: string;
  footerText: string;
  theme: string;
  bgDataUrl?: string | null;
  showLogo: boolean;
  showSupportPhone: boolean;
  supportPhone?: string;
  isActive: boolean;
  headerBrandTitle?: string;
  headerBrandSubtitle?: string;
  headerLeftBadgeText?: string;
  headerIconType?: 'default' | 'icon' | 'image' | string;
  headerIconName?: string;
  headerIconDataUrl?: string | null;
  footerBrandTitle?: string;
  footerBrandSubtitle?: string;
  footerLeftText1?: string;
  footerLeftText2?: string;
  footerIconType?: 'default' | 'icon' | 'image' | string;
  footerIconName?: string;
  footerIconDataUrl?: string | null;
  connectedPrograms?: Array<{ id: number; title: string; cat: string }>;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserPermissions {
  // متقاضیان و کارتابل پرونده‌ها
  viewInbox?: boolean;
  createRequest?: boolean;
  decideInbox?: boolean;
  editInspectionStatus?: boolean;
  editProposedBudget?: boolean;
  deleteInbox?: boolean;
  exportInbox?: boolean;
  // کارتابل مدیریت و اعلانات مدیریتی
  viewManagementCartable?: boolean;
  sendToManagementCartable?: boolean;
  approveManagementCartable?: boolean;
  sendManagementAlert?: boolean;
  // دسترسی تفکیکی به فهرست فرم‌ها
  formAccessScope?: 'ALL' | 'SELECTED';
  allowedFormIds?: string[];
  // ارتباط با مددجو و اعلانات
  sendBeneficiaryBell?: boolean;
  sendBeneficiarySms?: boolean;
  sendBeneficiaryPush?: boolean;
  // فرم‌ساز و موجودیت‌ها
  viewForms?: boolean;
  manageForms?: boolean;
  manageEntities?: boolean;
  // صفحات ورود اختصاصی
  viewPortals?: boolean;
  managePortals?: boolean;
  // طرح‌ها و برنامه‌ها
  viewProg?: boolean;
  createProg?: boolean;
  submitProgramReport?: boolean;
  reviewProgramReports?: boolean;
  decideProg?: boolean;
  // دامنه مشاهده پروژه‌ها: همه / فقط پروژه‌های خودم / فقط پروژه‌های انتخاب‌شده
  programVisibilityScope?: 'ALL' | 'OWN_ONLY' | 'SELECTED';
  // شناسه پروژه‌های مجاز (وقتی دامنه SELECTED است)
  allowedProgramIds?: number[];
  // اجازه ثبت گزارش فقط روی پروژه‌های خودش
  reportOwnProgramsOnly?: boolean;
  // اجازه ویرایش گزارش خودش تا زمانی که تایید نشده است
  editOwnReportUntilApproved?: boolean;
  viewProjectParticipants?: boolean;
  manageProjectNotifications?: boolean;
  manageProgramBuilder?: boolean;
  // مالی و تقویم
  viewFin?: boolean;
  viewCalendar?: boolean;
  // پیامک و قالب‌های مجاز
  manageSms?: boolean;
  manageSmsTemplates?: boolean;
  // کاربران و تنظیمات
  manageUsers?: boolean;
  manageSettings?: boolean;
}

export interface SmsTemplate {
  id: number;
  title: string;
  body: string;
  category: string;
  isActive: boolean;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SmsConfig {
  id: number;
  apiKey: string;
  senderLine: string;
  provider: 'GHASEDAK' | 'CUSTOM';
  loginOtpTemplate?: string;
  loginOtpMessage?: string;
  isEnabled: boolean;
  updatedAt?: string;
}

export type SmsEventType = 
  | 'REQUEST_CREATED'
  | 'REQUEST_STATUS_CHANGED'
  | 'PROGRAM_CREATED'
  | 'PROGRAM_STATUS_CHANGED'
  | 'USER_LOGIN'
  | 'PASSWORD_RESET';

export type SmsTargetType =
  | 'BENEFICIARY'
  | 'ADMINS'
  | 'SPECIFIC_NUMBERS'
  | 'PROGRAM_OWNER';

export interface SmsRule {
  id: number;
  title: string;
  eventType: SmsEventType;
  triggerStatus?: string | null; // e.g. PENDING, APPROVED, NEEDS_INFO, REJECTED, ALL
  userFilter?: string | null; // username or 'ALL'
  targetType: SmsTargetType;
  customNumbers?: string | null;
  templateType: 'SIMPLE' | 'OTP';
  templateName?: string | null;
  templateParam1?: string | null;
  templateParam2?: string | null;
  templateParam3?: string | null;
  messageBody: string;
  sendPush?: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PushDevice {
  id: number;
  username: string;
  userAgent?: string;
  createdAt: string;
}

export interface SmsLog {
  id: number;
  ruleTitle?: string | null;
  eventType: string;
  receptor: string;
  message: string;
  status: 'SUCCESS' | 'FAILED' | 'SIMULATED';
  providerMsgId?: string | null;
  cost?: number | null;
  errorDetails?: string | null;
  createdAt: string;
}

export interface StaffUser {
  id: string;
  username: string;
  name: string;
  phone?: string | null;
  role: string;
  perms: UserPermissions;
  isActive?: boolean;
  createdAt?: string;
}

export interface PasswordResetRecord {
  id: number;
  username: string;
  name?: string | null;
  status: 'PENDING' | 'RESOLVED';
  requestDate: string;
  note?: string | null;
  createdAt: string;
}

export interface FinanceSummary {
  summary: {
    totalReqCount: number;
    approvedReqCount: number;
    pendingReqCount: number;
    needsInfoReqCount: number;
    rejectedReqCount: number;
    totalReqRequestedAmount: number;
    totalReqApprovedAmount: number;
    totalProgCount: number;
    approvedProgCount: number;
    totalProgRequestedBudget: number;
    totalProgApprovedBudget: number;
    grandTotalApprovedExpenditure: number;
  };
  reqCategoryBreakdown: Record<string, { count: number; approvedCount: number; approvedAmount: number }>;
  progCategoryBreakdown: Record<string, { count: number; approvedCount: number; approvedBudget: number }>;
}

export type CustomFormSubmissionStatus =
  | 'NEW'
  | 'IN_REVIEW'
  | 'NEEDS_INFO'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVIEWED'
  | 'ARCHIVED';

export interface BeneficiaryAccount {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string;
  isActive?: boolean;
  createdAt?: string;
}

export interface CustomForm {
  id: string;
  slug: string;
  title: string;
  description: string;
  heroBadge: string;
  theme: string;
  submitButtonText: string;
  successMessage: string;
  isActive: boolean;
  showTracking: boolean;
  showInBeneficiaryPortal: boolean;
  maxFileSizeMB: number;
  inspectionOptions?: string[];
  smsRules: import('../utils/publicFormConfig').CustomFormSmsRule[];
  fields: import('../utils/publicFormConfig').CustomFormField[];
  printConfig?: import('../utils/publicFormConfig').FormPrintConfig;
  managementAlertConfig?: import('../utils/publicFormConfig').FormManagementAlertConfig;
  submissionsCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomFormSubmission {
  id: number;
  trackingCode: string;
  formId: string;
  formTitle?: string;
  portalId?: string | null;
  programId?: number | null;
  beneficiaryId?: string | null;
  beneficiary?: BeneficiaryAccount | null;
  data: import('../utils/publicFormConfig').SubmittedCustomFieldValue[];
  status: CustomFormSubmissionStatus;
  note?: string | null;
  inspectionStatus?: string | null;
  proposedBudget?: number | null;
  proposedBudgetNote?: string | null;
  paymentType?: 'موردی' | 'مستمری بگیر' | string | null;
  approvedAmount?: number;
  approvedDate?: string | null;
  approvedBy?: string | null;
  sentToManagement?: boolean;
  sentToManagementAt?: string | null;
  sentToManagementBy?: string | null;
  managementNote?: string | null;
  expertMessage?: string | null;
  expertMessageAt?: string | null;
  expertMessageBy?: string | null;
  dispatchedSmsCount?: number;
  notificationResult?: BeneficiaryNotifyResult;
  createdAt: string;
  updatedAt?: string;
}

export interface StaffPushTarget {
  id: string;
  username: string;
  name: string;
  role: string;
  isActive: boolean;
  pushDeviceCount: number;
}

export interface ManagementCartableResponse {
  requests: BeneficiaryRequest[];
  submissions: Array<
    CustomFormSubmission & {
      formMeta?: {
        id: string;
        title: string;
        fields: import('../utils/publicFormConfig').CustomFormField[];
        printConfig?: import('../utils/publicFormConfig').FormPrintConfig;
        inspectionOptions?: string[];
      };
    }
  >;
  programs?: Array<
    Program & {
      sentToManagementAt?: string | null;
      sentToManagementBy?: string | null;
      managementNote?: string | null;
    }
  >;
}

export interface ManagementAlertSendResult {
  success: boolean;
  finalSmsMessage: string;
  finalPushMessage: string;
  sms: {
    enabled: boolean;
    recipients: string[];
    sentCount: number;
    simulatedCount: number;
    failedCount: number;
    errors?: string[];
  };
  push: {
    enabled: boolean;
    targetUsernames: string[];
    sentCount: number;
    failedCount: number;
  };
}

export interface BeneficiaryNotification {
  id: number;
  beneficiaryId?: string | null;
  phone?: string | null;
  title: string;
  message: string;
  type: string;
  formId?: string | null;
  formTitle?: string | null;
  portalId?: string | null;
  programId?: number | null;
  trackingCode?: string | null;
  senderName?: string | null;
  isRead: boolean;
  sentSms: boolean;
  sentPush: boolean;
  createdAt: string;
}

export interface BeneficiaryNotifyResult {
  inApp: { attempted: boolean; created: boolean; notificationId?: number };
  sms: { attempted: boolean; sent: boolean; receptor?: string; error?: string };
  push: { attempted: boolean; sentCount: number; failedCount: number; error?: string };
}

export interface BeneficiaryPortalFormItem {
  form: CustomForm;
  submission: CustomFormSubmission | null;
  programId?: number | null;
  programTitle?: string | null;
}


export interface DynamicRolePreset {
  id: string;
  label: string;
  roleTitle: string;
  perms: UserPermissions;
  sortOrder?: number;
  isSystem?: boolean;
  isActive?: boolean;
}
