import 'dotenv/config';
import express from 'express';
import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

import { GhasedakSmsService } from './src/services/smsService.ts';
import { PushNotificationService } from './src/services/pushService.ts';
import {
  appendSmsCancellationFooter,
  buildOtpSmsMessage,
  normalizeAppDomain,
} from './src/utils/smsFormat.ts';
import {
  CUSTOM_FORM_STATUS_LABELS,
  CustomFormSmsRule,
  DEFAULT_INSPECTION_OPTIONS,
  FormSmsEventType,
  parseCustomFormSmsRules,
  parseFormManagementAlertConfig,
  parseFormPrintConfig,
  parseInspectionOptionsList,
  parsePublicFormSchema,
} from './src/utils/publicFormConfig.ts';
import {
  evaluateParticipantConditions,
  parseProjectNotificationRules,
  parseRegistrationFormIds,
  ProjectRuleEvent,
} from './src/utils/projectConditions.ts';
import {
  DEFAULT_PROJECT_STAGES,
  normalizeProjectStagesList,
  parseProgramFormSchema,
  parseProjectStages,
} from './src/utils/programFormConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = path.resolve(__dirname, 'prisma', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const prisma = new PrismaClient();
const smsService = new GhasedakSmsService(prisma);
const pushService = new PushNotificationService(prisma);
const app = express();
function resolveServerPort(): number {
  const portArgIdx = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const cliPort = parseInt(process.argv[portArgIdx + 1], 10);
    if (!Number.isNaN(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  const defaultPort = process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000;
  return !Number.isNaN(defaultPort) && defaultPort > 0 ? defaultPort : 3000;
}

const PORT = resolveServerPort();
const AUTH_SECRET = process.env.AUTH_SECRET || 'kheirie-novinchoob-auth-secret-v1';

interface StructuredServerError {
  error: string;
  code: string;
  hint?: string;
  details: string;
}

function formatServerError(err: any, actionFa: string): StructuredServerError {
  const rawMessage = String(err?.message || err || 'خطای ناشناخته')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .trim();
  const compactDetails = rawMessage
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-4)
    .join(' | ');
  const prismaCode = typeof err?.code === 'string' ? err.code : '';
  const metaColumn = err?.meta?.column ? String(err.meta.column) : '';
  const metaTable = err?.meta?.table ? String(err.meta.table) : '';

  if (prismaCode === 'P2022' || /no such column|does not exist in the current database/i.test(rawMessage)) {
    const colLabel = metaColumn || (rawMessage.match(/column [`"']?([^`"'\s]+)[`"']?/i)?.[1] ?? '');
    return {
      error: `${actionFa}: ستون ${colLabel ? `«${colLabel}»` : 'جدید'} در جدول دیتابیس وجود ندارد (دیتابیس قدیمی است و با نسخه جدید همگام نشده).`,
      code: prismaCode || 'DB_COLUMN_MISSING',
      hint: 'دستور «npx prisma db push» را در مسیر پروژه اجرا کرده و سرور را مجدداً راه‌اندازی کنید.',
      details: compactDetails,
    };
  }

  if (prismaCode === 'P2021' || /no such table/i.test(rawMessage)) {
    const tblLabel = metaTable || (rawMessage.match(/table [`"']?([^`"'\s]+)[`"']?/i)?.[1] ?? '');
    return {
      error: `${actionFa}: جدول ${tblLabel ? `«${tblLabel}»` : 'مورد نظر'} در فایل دیتابیس یافت نشد.`,
      code: prismaCode || 'DB_TABLE_MISSING',
      hint: 'دستور «npx prisma db push» را اجرا کرده و از وجود فایل prisma/charity.db مطمئن شوید.',
      details: compactDetails,
    };
  }

  if (/Unknown argument|Unknown field|PrismaClientValidationError/i.test(rawMessage)) {
    const argMatch = rawMessage.match(/Unknown (?:argument|field) [`"']?([^`"'\s.]+)[`"']?/i)?.[1] || '';
    return {
      error: `${actionFa}: کلاینت دیتابیس (Prisma Client) قدیمی است و فیلد ${argMatch ? `«${argMatch}»` : 'جدید'} را نمی‌شناسد.`,
      code: 'PRISMA_CLIENT_STALE',
      hint: 'دستورات «npx prisma generate && npx prisma db push» را اجرا و سرور را ریستارت کنید.',
      details: compactDetails,
    };
  }

  if (/readonly database|SQLITE_READONLY|EACCES|EPERM/i.test(rawMessage)) {
    return {
      error: `${actionFa}: فایل دیتابیس فقط‌خواندنی (Read-Only) است یا سرور مجوز نوشتن ندارد.`,
      code: 'DB_READONLY',
      hint: 'مجوز نوشتن فایل prisma/charity.db و پوشه prisma را برای کاربر اجراکننده سرور بررسی کنید (chmod / chown).',
      details: compactDetails,
    };
  }

  if (/database is locked|SQLITE_BUSY/i.test(rawMessage)) {
    return {
      error: `${actionFa}: دیتابیس موقتاً در حال نوشتن و قفل است (SQLITE_BUSY).`,
      code: 'DB_LOCKED',
      hint: 'چند ثانیه صبر کرده و دوباره دکمه ذخیره را بزنید.',
      details: compactDetails,
    };
  }

  if (/Unable to open the database file|SQLITE_CANTOPEN|ENOENT/i.test(rawMessage)) {
    return {
      error: `${actionFa}: فایل دیتابیس (prisma/charity.db) قابل باز کردن یا دسترسی نیست.`,
      code: 'DB_CANTOPEN',
      hint: 'مسیر پوشه prisma و دسترسی فایل charity.db را روی سرور بررسی کنید.',
      details: compactDetails,
    };
  }

  if (prismaCode === 'P2002') {
    const target = Array.isArray(err?.meta?.target) ? err.meta.target.join(', ') : String(err?.meta?.target || '');
    return {
      error: `${actionFa}: مقدار تکراری ثبت شده است${target ? ` (${target})` : ''}.`,
      code: 'P2002',
      details: compactDetails,
    };
  }

  return {
    error: `${actionFa}: ${compactDetails || 'خطای داخلی سرور'}`,
    code: prismaCode || 'INTERNAL_SERVER_ERROR',
    details: compactDetails,
  };
}

let schemaHealPromise: Promise<void> | null = null;

async function ensureDatabaseSchema(): Promise<void> {
  if (schemaHealPromise) return schemaHealPromise;
  schemaHealPromise = (async () => {
    const migrations: Array<{ table: string; column: string; ddl: string }> = [
      { table: 'AppConfig', column: 'loginTitle', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginTitle" TEXT NOT NULL DEFAULT 'ورود به پنل کادر خیریه'` },
      { table: 'AppConfig', column: 'loginSubtitle', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginSubtitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'loginWelcomeNote', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginWelcomeNote" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'loginFooterText', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginFooterText" TEXT NOT NULL DEFAULT 'دسترسی اختصاصی کادر و مدیران مجاز مؤسسه'` },
      { table: 'AppConfig', column: 'loginTheme', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginTheme" TEXT NOT NULL DEFAULT 'emerald'` },
      { table: 'AppConfig', column: 'loginBgDataUrl', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginBgDataUrl" TEXT` },
      { table: 'AppConfig', column: 'loginShowLogo', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginShowLogo" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'AppConfig', column: 'loginAllowPassword', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginAllowPassword" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'AppConfig', column: 'loginAllowOtp', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginAllowOtp" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'AppConfig', column: 'loginShowBackLink', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "loginShowBackLink" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'AppConfig', column: 'appDomain', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "appDomain" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'publicFormConfig', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "publicFormConfig" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'adminLoginSlug', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "adminLoginSlug" TEXT NOT NULL DEFAULT 'admin-portal'` },
      { table: 'AppConfig', column: 'beneficiaryLoginSlug', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "beneficiaryLoginSlug" TEXT NOT NULL DEFAULT 'beneficiary'` },
      { table: 'AppConfig', column: 'hideAdminLoginButton', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "hideAdminLoginButton" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'AppConfig', column: 'beneficiaryLoginConfig', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "beneficiaryLoginConfig" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'programFormConfig', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "programFormConfig" TEXT NOT NULL DEFAULT ''` },
      { table: 'AppConfig', column: 'showApprovedAmountInBeneficiaryPortal', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "showApprovedAmountInBeneficiaryPortal" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'AppConfig', column: 'showRejectionReasonInBeneficiaryPortal', ddl: `ALTER TABLE "AppConfig" ADD COLUMN "showRejectionReasonInBeneficiaryPortal" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'Program', column: 'customFields', ddl: `ALTER TABLE "Program" ADD COLUMN "customFields" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'Program', column: 'fieldSchema', ddl: `ALTER TABLE "Program" ADD COLUMN "fieldSchema" TEXT NOT NULL DEFAULT ''` },
      { table: 'Program', column: 'loginPortalId', ddl: `ALTER TABLE "Program" ADD COLUMN "loginPortalId" TEXT` },
      { table: 'Program', column: 'registrationFormIds', ddl: `ALTER TABLE "Program" ADD COLUMN "registrationFormIds" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'Program', column: 'notificationRules', ddl: `ALTER TABLE "Program" ADD COLUMN "notificationRules" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'Program', column: 'pipelineStages', ddl: `ALTER TABLE "Program" ADD COLUMN "pipelineStages" TEXT NOT NULL DEFAULT ''` },
      { table: 'Program', column: 'ownerId', ddl: `ALTER TABLE "Program" ADD COLUMN "ownerId" TEXT` },
      { table: 'Program', column: 'ownerUsername', ddl: `ALTER TABLE "Program" ADD COLUMN "ownerUsername" TEXT` },
      { table: 'Program', column: 'ownerName', ddl: `ALTER TABLE "Program" ADD COLUMN "ownerName" TEXT` },
      { table: 'Program', column: 'sentToManagement', ddl: `ALTER TABLE "Program" ADD COLUMN "sentToManagement" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'Program', column: 'sentToManagementAt', ddl: `ALTER TABLE "Program" ADD COLUMN "sentToManagementAt" DATETIME` },
      { table: 'Program', column: 'sentToManagementBy', ddl: `ALTER TABLE "Program" ADD COLUMN "sentToManagementBy" TEXT` },
      { table: 'Program', column: 'managementNote', ddl: `ALTER TABLE "Program" ADD COLUMN "managementNote" TEXT` },
      { table: 'ProgramLog', column: 'seqNumber', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "seqNumber" INTEGER NOT NULL DEFAULT 1` },
      { table: 'ProgramLog', column: 'entryType', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "entryType" TEXT NOT NULL DEFAULT 'WORK_REPORT'` },
      { table: 'ProgramLog', column: 'time', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "time" TEXT NOT NULL DEFAULT ''` },
      { table: 'ProgramLog', column: 'stageId', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "stageId" INTEGER NOT NULL DEFAULT 1` },
      { table: 'ProgramLog', column: 'stageTitle', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "stageTitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'ProgramLog', column: 'toStageId', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "toStageId" INTEGER` },
      { table: 'ProgramLog', column: 'toStageTitle', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "toStageTitle" TEXT` },
      { table: 'ProgramLog', column: 'progressPercent', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "progressPercent" INTEGER` },
      { table: 'ProgramLog', column: 'attachments', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "attachments" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'ProgramLog', column: 'authorId', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "authorId" TEXT` },
      { table: 'ProgramLog', column: 'authorName', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "authorName" TEXT NOT NULL DEFAULT ''` },
      { table: 'ProgramLog', column: 'authorRole', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "authorRole" TEXT NOT NULL DEFAULT ''` },
      { table: 'ProgramLog', column: 'reviewStatus', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING'` },
      { table: 'ProgramLog', column: 'reviewNote', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "reviewNote" TEXT` },
      { table: 'ProgramLog', column: 'reviewedBy', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "reviewedBy" TEXT` },
      { table: 'ProgramLog', column: 'reviewedAt', ddl: `ALTER TABLE "ProgramLog" ADD COLUMN "reviewedAt" TEXT` },
      { table: 'SmsConfig', column: 'loginOtpTemplate', ddl: `ALTER TABLE "SmsConfig" ADD COLUMN "loginOtpTemplate" TEXT NOT NULL DEFAULT ''` },
      { table: 'SmsConfig', column: 'loginOtpMessage', ddl: `ALTER TABLE "SmsConfig" ADD COLUMN "loginOtpMessage" TEXT NOT NULL DEFAULT ''` },
      { table: 'User', column: 'phone', ddl: `ALTER TABLE "User" ADD COLUMN "phone" TEXT` },
      { table: 'User', column: 'isActive', ddl: `ALTER TABLE "User" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true` },
      { table: 'BeneficiaryRequest', column: 'customFields', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "customFields" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'BeneficiaryRequest', column: 'beneficiaryId', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "beneficiaryId" TEXT` },
      { table: 'BeneficiaryRequest', column: 'inspectionStatus', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "inspectionStatus" TEXT NOT NULL DEFAULT 'انجام نشده'` },
      { table: 'BeneficiaryRequest', column: 'proposedBudget', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "proposedBudget" REAL` },
      { table: 'BeneficiaryRequest', column: 'proposedBudgetNote', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "proposedBudgetNote" TEXT` },
      { table: 'BeneficiaryRequest', column: 'paymentType', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "paymentType" TEXT` },
      { table: 'BeneficiaryRequest', column: 'sentToManagement', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "sentToManagement" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'BeneficiaryRequest', column: 'sentToManagementAt', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "sentToManagementAt" DATETIME` },
      { table: 'BeneficiaryRequest', column: 'sentToManagementBy', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "sentToManagementBy" TEXT` },
      { table: 'BeneficiaryRequest', column: 'managementNote', ddl: `ALTER TABLE "BeneficiaryRequest" ADD COLUMN "managementNote" TEXT` },
      { table: 'CustomForm', column: 'showInBeneficiaryPortal', ddl: `ALTER TABLE "CustomForm" ADD COLUMN "showInBeneficiaryPortal" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'CustomForm', column: 'maxFileSizeMB', ddl: `ALTER TABLE "CustomForm" ADD COLUMN "maxFileSizeMB" INTEGER NOT NULL DEFAULT 5` },
      { table: 'CustomForm', column: 'inspectionOptions', ddl: `ALTER TABLE "CustomForm" ADD COLUMN "inspectionOptions" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'CustomForm', column: 'smsRules', ddl: `ALTER TABLE "CustomForm" ADD COLUMN "smsRules" TEXT NOT NULL DEFAULT '[]'` },
      { table: 'CustomForm', column: 'managementAlertConfig', ddl: `ALTER TABLE "CustomForm" ADD COLUMN "managementAlertConfig" TEXT NOT NULL DEFAULT ''` },
      { table: 'CustomFormSubmission', column: 'beneficiaryId', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "beneficiaryId" TEXT` },
      { table: 'CustomFormSubmission', column: 'portalId', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "portalId" TEXT` },
      { table: 'CustomFormSubmission', column: 'programId', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "programId" INTEGER` },
      { table: 'CustomFormSubmission', column: 'inspectionStatus', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "inspectionStatus" TEXT NOT NULL DEFAULT 'انجام نشده'` },
      { table: 'CustomFormSubmission', column: 'proposedBudget', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "proposedBudget" REAL` },
      { table: 'CustomFormSubmission', column: 'proposedBudgetNote', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "proposedBudgetNote" TEXT` },
      { table: 'CustomFormSubmission', column: 'paymentType', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "paymentType" TEXT` },
      { table: 'CustomFormSubmission', column: 'approvedAmount', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "approvedAmount" REAL NOT NULL DEFAULT 0` },
      { table: 'CustomFormSubmission', column: 'approvedDate', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "approvedDate" TEXT` },
      { table: 'CustomFormSubmission', column: 'approvedBy', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "approvedBy" TEXT` },
      { table: 'CustomFormSubmission', column: 'sentToManagement', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "sentToManagement" BOOLEAN NOT NULL DEFAULT false` },
      { table: 'CustomFormSubmission', column: 'sentToManagementAt', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "sentToManagementAt" DATETIME` },
      { table: 'CustomFormSubmission', column: 'sentToManagementBy', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "sentToManagementBy" TEXT` },
      { table: 'CustomFormSubmission', column: 'managementNote', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "managementNote" TEXT` },
      { table: 'CustomFormSubmission', column: 'expertMessage', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "expertMessage" TEXT` },
      { table: 'CustomFormSubmission', column: 'expertMessageAt', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "expertMessageAt" DATETIME` },
      { table: 'CustomFormSubmission', column: 'expertMessageBy', ddl: `ALTER TABLE "CustomFormSubmission" ADD COLUMN "expertMessageBy" TEXT` },
      { table: 'BeneficiaryNotification', column: 'portalId', ddl: `ALTER TABLE "BeneficiaryNotification" ADD COLUMN "portalId" TEXT` },
      { table: 'BeneficiaryNotification', column: 'programId', ddl: `ALTER TABLE "BeneficiaryNotification" ADD COLUMN "programId" INTEGER` },
      { table: 'PushSubscription', column: 'beneficiaryId', ddl: `ALTER TABLE "PushSubscription" ADD COLUMN "beneficiaryId" TEXT` },
      { table: 'PushSubscription', column: 'beneficiaryPhone', ddl: `ALTER TABLE "PushSubscription" ADD COLUMN "beneficiaryPhone" TEXT` },
      { table: 'LoginPortal', column: 'headerBrandTitle', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerBrandTitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'headerBrandSubtitle', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerBrandSubtitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'headerLeftBadgeText', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerLeftBadgeText" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'headerIconType', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerIconType" TEXT NOT NULL DEFAULT 'default'` },
      { table: 'LoginPortal', column: 'headerIconName', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerIconName" TEXT NOT NULL DEFAULT 'HeartHandshake'` },
      { table: 'LoginPortal', column: 'headerIconDataUrl', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "headerIconDataUrl" TEXT` },
      { table: 'LoginPortal', column: 'supportPhone', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "supportPhone" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'footerBrandTitle', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerBrandTitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'footerBrandSubtitle', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerBrandSubtitle" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'footerLeftText1', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerLeftText1" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'footerLeftText2', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerLeftText2" TEXT NOT NULL DEFAULT ''` },
      { table: 'LoginPortal', column: 'footerIconType', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerIconType" TEXT NOT NULL DEFAULT 'default'` },
      { table: 'LoginPortal', column: 'footerIconName', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerIconName" TEXT NOT NULL DEFAULT 'HeartHandshake'` },
      { table: 'LoginPortal', column: 'footerIconDataUrl', ddl: `ALTER TABLE "LoginPortal" ADD COLUMN "footerIconDataUrl" TEXT` },
    ];

    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "BeneficiaryNotification" (
          "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
          "beneficiaryId" TEXT,
          "phone" TEXT,
          "title" TEXT NOT NULL,
          "message" TEXT NOT NULL,
          "type" TEXT NOT NULL DEFAULT 'EXPERT_MESSAGE',
          "formId" TEXT,
          "formTitle" TEXT,
          "trackingCode" TEXT,
          "portalId" TEXT,
          "programId" INTEGER,
          "senderName" TEXT,
          "isRead" BOOLEAN NOT NULL DEFAULT false,
          "sentSms" BOOLEAN NOT NULL DEFAULT false,
          "sentPush" BOOLEAN NOT NULL DEFAULT false,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "BeneficiaryNotification_beneficiaryId_idx" ON "BeneficiaryNotification"("beneficiaryId")`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "BeneficiaryNotification_phone_idx" ON "BeneficiaryNotification"("phone")`
      );
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "RolePreset" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "label" TEXT NOT NULL,
          "roleTitle" TEXT NOT NULL DEFAULT '',
          "perms" TEXT NOT NULL DEFAULT '{}',
          "sortOrder" INTEGER NOT NULL DEFAULT 0,
          "isSystem" BOOLEAN NOT NULL DEFAULT false,
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "SmsTemplate" (
          "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
          "title" TEXT NOT NULL,
          "body" TEXT NOT NULL,
          "category" TEXT NOT NULL DEFAULT 'GENERAL',
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "createdBy" TEXT,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "LoginPortal" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "slug" TEXT NOT NULL,
          "title" TEXT NOT NULL,
          "subtitle" TEXT NOT NULL DEFAULT '',
          "welcomeNote" TEXT NOT NULL DEFAULT '',
          "phoneLabel" TEXT NOT NULL DEFAULT 'شماره موبایل',
          "phoneHelperText" TEXT NOT NULL DEFAULT 'کد تایید ۶ رقمی به این شماره پیامک خواهد شد.',
          "submitButtonText" TEXT NOT NULL DEFAULT 'ارسال کد تایید پیامکی',
          "verifyButtonText" TEXT NOT NULL DEFAULT 'تایید کد و ورود',
          "footerText" TEXT NOT NULL DEFAULT '',
          "theme" TEXT NOT NULL DEFAULT 'emerald',
          "bgDataUrl" TEXT,
          "showLogo" BOOLEAN NOT NULL DEFAULT true,
          "showSupportPhone" BOOLEAN NOT NULL DEFAULT false,
          "supportPhone" TEXT NOT NULL DEFAULT '',
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "headerBrandTitle" TEXT NOT NULL DEFAULT '',
          "headerBrandSubtitle" TEXT NOT NULL DEFAULT '',
          "headerLeftBadgeText" TEXT NOT NULL DEFAULT '',
          "headerIconType" TEXT NOT NULL DEFAULT 'default',
          "headerIconName" TEXT NOT NULL DEFAULT 'HeartHandshake',
          "headerIconDataUrl" TEXT,
          "footerBrandTitle" TEXT NOT NULL DEFAULT '',
          "footerBrandSubtitle" TEXT NOT NULL DEFAULT '',
          "footerLeftText1" TEXT NOT NULL DEFAULT '',
          "footerLeftText2" TEXT NOT NULL DEFAULT '',
          "footerIconType" TEXT NOT NULL DEFAULT 'default',
          "footerIconName" TEXT NOT NULL DEFAULT 'HeartHandshake',
          "footerIconDataUrl" TEXT,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await prisma.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "LoginPortal_slug_key" ON "LoginPortal"("slug")`
      );
    } catch (err) {
      console.error('[DB Auto-Migrate] Failed ensuring BeneficiaryNotification/SmsTemplate/LoginPortal tables:', err);
    }

    const tableColsCache = new Map<string, Set<string>>();
    for (const m of migrations) {
      try {
        if (!tableColsCache.has(m.table)) {
          const rows = (await prisma.$queryRawUnsafe(`PRAGMA table_info("${m.table}")`)) as Array<{ name: string }>;
          tableColsCache.set(m.table, new Set(rows.map((r) => r.name)));
        }
        const cols = tableColsCache.get(m.table)!;
        if (cols.size > 0 && !cols.has(m.column)) {
          await prisma.$executeRawUnsafe(m.ddl);
          cols.add(m.column);
          console.log(`[DB Auto-Migrate] Added missing column ${m.table}.${m.column}`);
        }
      } catch (err) {
        console.error(`[DB Auto-Migrate] Failed checking/adding ${m.table}.${m.column}:`, err);
      }
    }
  })().finally(() => {
    schemaHealPromise = null;
  });
  return schemaHealPromise;
}

/**
 * Safely seeds minimum required records ONLY when tables are completely empty
 * (e.g., first launch on a brand-new server). Never modifies or overwrites existing data.
 */
async function ensureInitialBootstrap(): Promise<void> {
  try {
    const userCount = await prisma.user.count();
    if (userCount === 0) {
      await prisma.user.create({
        data: {
          id: 'u-admin',
          username: 'admin',
          password: hashPassword('123'),
          name: 'مدیر عامل مؤسسه',
          role: 'مدیر ارشد عالی',
          perms: JSON.stringify({
            viewInbox: true,
            decideInbox: true,
            viewProg: true,
            createProg: true,
            decideProg: true,
            viewFin: true,
            manageSettings: true,
          }),
          isActive: true,
        },
      });
      console.log('[DB Bootstrap] Created initial admin account (username: admin)');
    }

    const appCfgCount = await prisma.appConfig.count();
    if (appCfgCount === 0) {
      await prisma.appConfig.create({
        data: {
          id: 1,
          instName: 'مؤسسه خیریه حضرت ام‌البنین (س)',
          automationTitle: 'سامانه اتوماسیون کادر خیریه حضرت ام‌البنین (س)',
          phone: '021-55667788',
          address: 'تهران، منطقه ۱۷، خیابان ابوذر، نبش خیابان شهید فتحی، پلاک ۲۴',
          notice: 'تمامی اطلاعات ثبت‌شده توسط مددکاران معتمد خیریه بازبینی و راستی‌آزمایی می‌گردد.',
        },
      });
    }

    const needCatCount = await prisma.needCategory.count();
    if (needCatCount === 0) {
      const defaults = [
        'درمان و هزینه‌های پزشکی و جراحی',
        'ودیعه و اجاره‌بهای مسکن',
        'بسته‌های معیشتی و سبد غذایی',
        'کمک‌هزینه تحصیلی و دانشگاهی',
        'تأمین جهیزیه و ملزومات اساسی زندگی',
        'اشتغال‌زایی و توانمندسازی خانوار',
      ];
      for (const name of defaults) {
        await prisma.needCategory.upsert({ where: { name }, update: {}, create: { name } });
      }
    }

    const progCatCount = await prisma.programCategory.count();
    if (progCatCount === 0) {
      const defaults = [
        'عمرانی و مدرسه‌سازی',
        'پویش‌های فصلی و اطعام',
        'کاروان‌های سلامت و درمان رایگان',
        'توانمندسازی و کارآفرینی',
      ];
      for (const name of defaults) {
        await prisma.programCategory.upsert({ where: { name }, update: {}, create: { name } });
      }
    }

    const smsTemplateCount = await prisma.smsTemplate.count();
    if (smsTemplateCount === 0) {
      await prisma.smsTemplate.createMany({
        data: [
          {
            title: 'درخواست تکمیل مدارک پرونده',
            category: 'NEEDS_INFO',
            body: 'سلام {name} عزیز، پرونده شما ({formTitle}) با کد رهگیری {trackingCode} نیازمند تکمیل مدارک می‌باشد. لطفاً به پروفایل مددجویی خود مراجعه فرمایید. {instName}',
            isActive: true,
            createdBy: 'admin',
          },
          {
            title: 'ثبت پیام جدید کارشناس در پروفایل',
            category: 'EXPERT_MESSAGE',
            body: 'سلام {name} گرامی، پیام جدیدی از سوی کارشناس مددکاری برای پرونده {trackingCode} در پروفایل شما ثبت شد. لطفاً وارد سامانه شوید. {instName}',
            isActive: true,
            createdBy: 'admin',
          },
          {
            title: 'تأیید و تصویب پرونده مددجویی',
            category: 'APPROVED',
            body: 'سلام {name} گرامی، درخواست شما ({formTitle}) با کد رهگیری {trackingCode} در {instName} تأیید گردید. جزئیات در پروفایل شما قابل مشاهده است.',
            isActive: true,
            createdBy: 'admin',
          },
          {
            title: 'دعوت به تماس یا مراجعه به واحد مددکاری',
            category: 'FOLLOWUP',
            body: 'سلام {name} عزیز، جهت بررسی تکمیلی پرونده {trackingCode} لطفاً با واحد مددکاری {instName} تماس حاصل فرمایید.',
            isActive: true,
            createdBy: 'admin',
          },
        ],
      });
    }
  } catch (err) {
    console.error('[DB Bootstrap] Non-fatal bootstrap error:', err);
  }
}

// --- Auth & Phone Helpers ---
function normalizeDigits(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizeIranMobile(phone: string): string {
  if (!phone) return '';
  let p = normalizeDigits(phone).trim().replace(/[\s\-\(\)\+]/g, '');
  if (p.startsWith('0098')) p = '0' + p.substring(4);
  else if (p.startsWith('98') && p.length >= 12) p = '0' + p.substring(2);
  else if (p.startsWith('9') && p.length === 10) p = '0' + p;
  return p;
}

function isValidIranMobile(phone: string): boolean {
  return /^09\d{9}$/.test(phone);
}

function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) return phone;
  return `${phone.slice(0, 4)}***${phone.slice(-4)}`;
}

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain: string, stored: string): { valid: boolean; needsUpgrade: boolean } {
  if (!stored) return { valid: false, needsUpgrade: false };
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, hashHex] = parts;
    const derived = crypto.scryptSync(plain, salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return { valid: false, needsUpgrade: false };
    return { valid: crypto.timingSafeEqual(derived, storedBuf), needsUpgrade: false };
  }
  // Legacy plaintext compatibility for existing DB records without deleting/breaking data
  return { valid: stored === plain, needsUpgrade: stored === plain };
}

function createAuthToken(userId: string, username: string): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const payload = Buffer.from(JSON.stringify({ userId, username, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token: string): { userId: string; username: string; exp: number } | null {
  try {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded?.userId || !decoded?.exp || Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

function formatUserResponse(user: any) {
  let parsedPerms = {};
  try {
    parsedPerms = JSON.parse(user.perms || '{}');
  } catch {
    parsedPerms = {};
  }
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    phone: user.phone || null,
    role: user.role,
    perms: parsedPerms,
    isActive: user.isActive,
  };
}

async function findUserByNormalizedPhone(cleanPhone: string) {
  const exact = await prisma.user.findFirst({ where: { phone: cleanPhone } });
  if (exact) return exact;
  const withPhones = await prisma.user.findMany({ where: { phone: { not: null } } });
  return withPhones.find((u) => u.phone && normalizeIranMobile(u.phone) === cleanPhone) || null;
}

// --- Brute-force Rate Limiter for Password Login ---
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_LOCK_MS = 2 * 60 * 1000;
const loginAttempts = new Map<string, { count: number; firstAttempt: number; lockUntil: number }>();

function getLoginThrottleKey(req: express.Request, identifier: string): string {
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'local';
  return `${ip}:${identifier.toLowerCase()}`;
}

function checkLoginLock(key: string): number {
  const rec = loginAttempts.get(key);
  if (!rec) return 0;
  if (rec.lockUntil > Date.now()) {
    return Math.ceil((rec.lockUntil - Date.now()) / 1000);
  }
  if (Date.now() - rec.firstAttempt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(key);
  }
  return 0;
}

function recordFailedLogin(key: string): number {
  const now = Date.now();
  const prev = loginAttempts.get(key);
  if (!prev || now - prev.firstAttempt > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAttempt: now, lockUntil: 0 });
    return 0;
  }
  const nextCount = prev.count + 1;
  const lockUntil = nextCount >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_LOCK_MS : 0;
  loginAttempts.set(key, { count: nextCount, firstAttempt: prev.firstAttempt, lockUntil });
  return lockUntil ? Math.ceil(LOGIN_LOCK_MS / 1000) : 0;
}

function clearFailedLogins(key: string) {
  loginAttempts.delete(key);
}

// --- Express Auth & RBAC Middlewares ---
interface AuthenticatedRequest extends express.Request {
  authUser?: ReturnType<typeof formatUserResponse>;
}

async function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const decoded = verifyAuthToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'نشست کاربری معتبر نیست یا منقضی شده است. لطفاً وارد شوید.' });
    }
    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'کاربر یافت نشد یا حساب کاربری غیرفعال است.' });
    }
    req.authUser = formatUserResponse(user);
    next();
  } catch (error) {
    res.status(500).json({ error: 'خطا در احراز هویت نشست', details: String(error) });
  }
}

function userHasPerm(user: any, key: string): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  const perms = (user.perms || {}) as Record<string, any>;

  // Strictly restricted to main admin or explicit grant
  if (key === 'manageSmsTemplates') {
    return perms.manageSmsTemplates === true;
  }
  if (key === 'viewManagementCartable') {
    return perms.viewManagementCartable === true;
  }

  if (typeof perms[key] === 'boolean') {
    return Boolean(perms[key]);
  }

  // Backwards-compatible fallbacks ONLY when the granular key is undefined
  switch (key) {
    case 'createRequest':
    case 'exportInbox':
      return Boolean(perms.viewInbox || perms.decideInbox);
    case 'editInspectionStatus':
    case 'editProposedBudget':
    case 'deleteInbox':
    case 'sendToManagementCartable':
    case 'approveManagementCartable':
    case 'sendManagementAlert':
      return Boolean(perms.decideInbox);
    case 'sendBeneficiaryBell':
    case 'sendBeneficiarySms':
    case 'sendBeneficiaryPush':
      return Boolean(perms.decideInbox || perms.viewInbox);
    case 'viewForms':
    case 'manageForms':
    case 'manageUsers':
    case 'manageSms':
      return Boolean(perms.manageSettings);
    case 'manageEntities':
      return Boolean(perms.manageForms || perms.manageSettings);
    case 'viewPortals':
      return Boolean(
        perms.viewForms ||
          perms.manageForms ||
          perms.viewProg ||
          perms.createProg ||
          perms.decideProg ||
          perms.manageSettings
      );
    case 'managePortals':
      return Boolean(perms.manageForms || perms.manageSettings || perms.createProg || perms.decideProg);
    case 'submitProgramReport':
      return Boolean(perms.createProg || perms.decideProg || perms.viewProg);
    case 'reviewProgramReports':
      return Boolean(perms.decideProg);
    case 'viewProjectParticipants':
      return Boolean(perms.viewProg || perms.createProg || perms.decideProg);
    case 'manageProjectNotifications':
      return Boolean(perms.createProg || perms.decideProg);
    case 'manageProgramBuilder':
      return Boolean(perms.manageSettings || perms.createProg || perms.decideProg);
    case 'viewCalendar':
      return true;
    default:
      return false;
  }
}

function userCanAccessForm(user: any, formId: string): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  const perms = (user.perms || {}) as Record<string, any>;
  if (perms.formAccessScope !== 'SELECTED') return true;
  const normalizedTarget =
    formId === 'PUBLIC_REQUEST' ? 'PUBLIC' : String(formId || '').trim();
  if (!normalizedTarget) return false;
  const allowed = Array.isArray(perms.allowedFormIds)
    ? perms.allowedFormIds.map((x: any) => String(x || '').trim()).filter(Boolean)
    : [];
  return allowed.includes(normalizedTarget);
}

function getProgramVisibilityScopeServer(user: any): 'ALL' | 'OWN_ONLY' | 'SELECTED' {
  if (!user) return 'ALL';
  if (user.username === 'admin') return 'ALL';
  const perms = (user.perms || {}) as Record<string, any>;
  if (perms.programVisibilityScope === 'OWN_ONLY') return 'OWN_ONLY';
  if (perms.programVisibilityScope === 'SELECTED') return 'SELECTED';
  return 'ALL';
}

function getAllowedProgramIdsServer(user: any): number[] {
  if (!user) return [];
  const perms = (user.perms || {}) as Record<string, any>;
  if (!Array.isArray(perms.allowedProgramIds)) return [];
  return Array.from(
    new Set(
      perms.allowedProgramIds
        .map((x: any) => Number(x))
        .filter((n: number) => Number.isFinite(n) && n > 0)
    )
  ) as number[];
}

function programOwnedByUser(program: any, user: any): boolean {
  if (!program || !user) return false;
  const ownerId = program.ownerId ? String(program.ownerId) : '';
  const ownerUsername = program.ownerUsername ? String(program.ownerUsername) : '';
  const userId = user.id ? String(user.id) : '';
  const username = user.username ? String(user.username) : '';
  if (ownerId && userId && ownerId === userId) return true;
  if (ownerUsername && username && ownerUsername.toLowerCase() === username.toLowerCase()) return true;
  return false;
}

/** آیا کاربر مجاز به دیدن این پروژه است؟ (محدودسازی «فقط پروژه‌های خودم») */
function canViewProgramRecord(user: any, program: any): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  const scope = getProgramVisibilityScopeServer(user);
  if (scope === 'ALL') return true;
  if (userHasPerm(user, 'reviewProgramReports') || userHasPerm(user, 'decideProg')) return true;
  if (scope === 'OWN_ONLY') return programOwnedByUser(program, user);
  if (scope === 'SELECTED') return getAllowedProgramIdsServer(user).includes(Number(program?.id));
  return true;
}

/** محدودسازی «ثبت گزارش/ویرایش» روی پروژه‌های خود کاربر */
function canOperateOnProgram(user: any, program: any): boolean {
  if (!user) return false;
  if (user.username === 'admin') return true;
  if (!userHasPerm(user, 'reportOwnProgramsOnly')) return true;
  return programOwnedByUser(program, user);
}

function sanitizeUserPermissions(
  rawPerms: any,
  canGrantSmsTemplates: boolean,
  existingSmsTemplates = false
): Record<string, any> {
  const src = rawPerms && typeof rawPerms === 'object' ? rawPerms : {};
  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(src)) {
    if (key === 'formAccessScope' || key === 'allowedFormIds') continue;
    if (key === 'programVisibilityScope' || key === 'allowedProgramIds') continue;
    if (key === 'manageSmsTemplates') continue;
    out[key] = Boolean(val);
  }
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
  out.manageSmsTemplates = canGrantSmsTemplates
    ? Boolean(src.manageSmsTemplates)
    : Boolean(existingSmsTemplates);
  out.formAccessScope = src.formAccessScope === 'SELECTED' ? 'SELECTED' : 'ALL';
  out.allowedFormIds =
    out.formAccessScope === 'SELECTED' && Array.isArray(src.allowedFormIds)
      ? Array.from(
          new Set(
            src.allowedFormIds
              .map((x: any) => String(x || '').trim())
              .filter(Boolean)
          )
        )
      : [];
  return out;
}

function requirePerm(...permKeys: string[]) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    const user = req.authUser;
    if (!user) {
      return res.status(401).json({ error: 'ابتدا باید وارد سامانه شوید.' });
    }
    if (user.username === 'admin') {
      return next();
    }
    const hasAccess = permKeys.some((key) => userHasPerm(user, key));
    if (!hasAccess) {
      return res.status(403).json({ error: 'شما مجوز دسترسی به این بخش یا عملیات را ندارید.' });
    }
    next();
  };
}

function createBeneficiaryToken(beneficiaryId: string, phone: string): string {
  const exp = Date.now() + 14 * 24 * 60 * 60 * 1000; // 14 days
  const payload = Buffer.from(
    JSON.stringify({ kind: 'BENEFICIARY', beneficiaryId, phone, exp })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyBeneficiaryToken(
  token: string
): { kind: string; beneficiaryId: string; phone: string; exp: number } | null {
  try {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      decoded?.kind !== 'BENEFICIARY' ||
      !decoded?.beneficiaryId ||
      !decoded?.exp ||
      Date.now() > decoded.exp
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

interface BeneficiaryRequestContext extends express.Request {
  authBeneficiary?: {
    id: string;
    firstName: string;
    lastName: string;
    fullName: string;
    phone: string;
    isActive: boolean;
  };
}

async function requireBeneficiaryAuth(
  req: BeneficiaryRequestContext,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const decoded = verifyBeneficiaryToken(token);
    if (!decoded) {
      return res.status(401).json({
        error: 'نشست کاربری مددجو معتبر نیست یا منقضی شده است. لطفاً مجدداً وارد شوید.',
      });
    }
    const account = await prisma.beneficiaryAccount.findUnique({
      where: { id: decoded.beneficiaryId },
    });
    if (!account || !account.isActive) {
      return res.status(401).json({ error: 'حساب مددجو یافت نشد یا غیرفعال است.' });
    }
    req.authBeneficiary = {
      id: account.id,
      firstName: account.firstName,
      lastName: account.lastName,
      fullName: account.fullName,
      phone: account.phone,
      isActive: account.isActive,
    };
    next();
  } catch (error) {
    res.status(500).json({ error: 'خطا در احراز هویت مددجو', details: String(error) });
  }
}

app.use(express.json({ limit: '40mb' }));
app.use(express.urlencoded({ extended: true, limit: '40mb' }));

// --- File Upload & Safe Serving Endpoints ---
const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.msi', '.js', '.mjs', '.cjs',
  '.html', '.htm', '.svg', '.php', '.asp', '.aspx', '.jsp', '.vbs',
]);

app.post('/api/uploads', async (req, res) => {
  try {
    const { fileName, mimeType, dataBase64, formId, formSlug, source, fieldId } = req.body || {};
    if (!fileName || !dataBase64) {
      return res.status(400).json({ error: 'اطلاعات فایل ارسالی ناقص است.' });
    }

    let maxFileSizeMB = 5;
    let matchedField: any = null;
    let matchedFormMaxMB: number | null = null;

    if (formId || formSlug) {
      const form = await prisma.customForm.findFirst({
        where: formId ? { id: String(formId) } : { slug: String(formSlug).trim().toLowerCase() },
        select: { maxFileSizeMB: true, fields: true },
      });
      if (form?.maxFileSizeMB && form.maxFileSizeMB > 0) {
        matchedFormMaxMB = form.maxFileSizeMB;
      }
      if (fieldId && form?.fields) {
        const fieldsList = safeJsonParseArray(form.fields);
        matchedField = fieldsList.find((f: any) => f && f.id === String(fieldId)) || null;
      }
    } else if (source === 'public_form') {
      const conf = await prisma.appConfig.findUnique({ where: { id: 1 } });
      const parsedPublic = parsePublicFormSchema(conf?.publicFormConfig);
      if (parsedPublic.maxFileSizeMB && parsedPublic.maxFileSizeMB > 0) {
        matchedFormMaxMB = parsedPublic.maxFileSizeMB;
      }
      if (fieldId && Array.isArray(parsedPublic.customFields)) {
        matchedField = parsedPublic.customFields.find((f: any) => f && f.id === String(fieldId)) || null;
      }
    } else if (source === 'program_custom_field') {
      const conf = await prisma.appConfig.findUnique({ where: { id: 1 } });
      const parsedProg = parseProgramFormSchema(conf?.programFormConfig);
      if (parsedProg.maxFileSizeMB && parsedProg.maxFileSizeMB > 0) {
        matchedFormMaxMB = parsedProg.maxFileSizeMB;
      }
      if (fieldId && Array.isArray(parsedProg.customFields)) {
        matchedField = parsedProg.customFields.find((f: any) => f && f.id === String(fieldId)) || null;
      }
    }

    if (matchedField && matchedField.type === 'file') {
      const fieldSingle = Number(matchedField.maxFileSizeMB);
      const fieldTotal = Number(matchedField.maxTotalSizeMB);
      if (Number.isFinite(fieldSingle) && fieldSingle > 0) {
        maxFileSizeMB = fieldSingle;
      } else if (Number.isFinite(fieldTotal) && fieldTotal > 0) {
        maxFileSizeMB = fieldTotal;
      } else {
        maxFileSizeMB = 25;
      }
    } else if (matchedFormMaxMB && matchedFormMaxMB > 0) {
      maxFileSizeMB = matchedFormMaxMB;
    }

    maxFileSizeMB = Math.min(25, Math.max(0.05, maxFileSizeMB));

    const rawBase64 = String(dataBase64).includes(',')
      ? String(dataBase64).split(',')[1]
      : String(dataBase64);
    const buffer = Buffer.from(rawBase64, 'base64');

    if (!buffer.length) {
      return res.status(400).json({ error: 'فایل انتخاب‌شده خالی یا نامعتبر است.' });
    }

    const maxBytes = Math.round(maxFileSizeMB * 1024 * 1024);
    if (buffer.length > maxBytes) {
      const actualMb = (buffer.length / (1024 * 1024)).toFixed(2);
      return res.status(413).json({
        error: `حجم فایل (${actualMb} مگابایت) بیشتر از سقف مجاز (${maxFileSizeMB} مگابایت) است.`,
      });
    }

    const originalName = path.basename(String(fileName)).replace(/[^\w.\-\u0600-\u06FF\s]/g, '_') || 'file';
    const ext = path.extname(originalName).toLowerCase();
    if (BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
      return res.status(400).json({ error: 'پسوند فایل انتخاب‌شده مجاز نیست.' });
    }

    const safeSavedName = `up-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, safeSavedName), buffer);

    res.json({
      url: `/api/uploads/${safeSavedName}`,
      name: originalName,
      size: buffer.length,
      mimeType: String(mimeType || 'application/octet-stream'),
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در بارگذاری فایل', details: String(error) });
  }
});

// Media extensions that must be streamed inline (gallery / slider playback needs Range support)
const INLINE_MEDIA_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
};

app.get('/api/uploads/:filename', (req, res) => {
  try {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName || safeName === '.' || safeName === '..') {
      return res.status(400).json({ error: 'نام فایل نامعتبر است.' });
    }
    const filePath = path.join(UPLOADS_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'فایل مورد نظر یافت نشد.' });
    }
    const ext = path.extname(safeName).toLowerCase();
    const inlineMime = INLINE_MEDIA_MIME[ext] || '';
    const isVideoOrAudio = inlineMime.startsWith('video/') || inlineMime.startsWith('audio/');
    const totalSize = fs.statSync(filePath).size;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    if (inlineMime) res.setHeader('Content-Type', inlineMime);
    res.setHeader(
      'Cache-Control',
      'private, max-age=86400'
    );
    res.setHeader(
      'Content-Disposition',
      inlineMime ? `inline; filename="${safeName}"` : `attachment; filename="${safeName}"`
    );

    // HTML5 <video> seeks via Range requests; without 206 responses some browsers
    // refuse to play or jump. Stream media in byte ranges when requested.
    if (isVideoOrAudio && req.headers.range && totalSize > 0) {
      const range = String(req.headers.range);
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (match) {
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
        if (Number.isNaN(start) || start < 0) start = 0;
        if (Number.isNaN(end) || end >= totalSize) end = totalSize - 1;
        if (start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`);
          return res.end();
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.end();
        });
        return stream.pipe(res);
      }
    }

    res.sendFile(filePath);
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت فایل', details: String(error) });
  }
});

// --- API Endpoints ---

const RESERVED_ACCESS_SLUGS = new Set([
  'api',
  'form',
  'forms',
  'public-form',
  'assets',
  'src',
  'uploads',
  'node_modules',
  'manifest.json',
  'sw.js',
  'favicon.ico',
]);

function sanitizeAccessSlug(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\s+/g, '-');
}

function validateAccessSlug(raw: unknown, labelFa: string): { slug?: string; error?: string } {
  const slug = sanitizeAccessSlug(raw);
  if (!slug || slug.length < 3 || slug.length > 60) {
    return { error: `آدرس «${labelFa}» باید بین ۳ تا ۶۰ کاراکتر باشد.` };
  }
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(slug)) {
    return {
      error: `آدرس «${labelFa}» فقط می‌تواند شامل حروف کوچک انگلیسی، اعداد، خط تیره (-) و زیرخط (_) باشد.`,
    };
  }
  if (RESERVED_ACCESS_SLUGS.has(slug)) {
    return { error: `آدرس «${slug}» رزرو شده است و نمی‌تواند برای «${labelFa}» استفاده شود.` };
  }
  return { slug };
}

function isStaffRequestAuthorized(req: express.Request): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  if (!token) return false;
  return Boolean(verifyAuthToken(token));
}

function shapeConfigForResponse(config: any, req: express.Request) {
  if (!config) return config;
  const extraFlags = {
    showApprovedAmountInBeneficiaryPortal: Boolean(config.showApprovedAmountInBeneficiaryPortal),
    showRejectionReasonInBeneficiaryPortal: Boolean(config.showRejectionReasonInBeneficiaryPortal),
  };
  if (isStaffRequestAuthorized(req)) {
    return {
      ...config,
      ...extraFlags,
      adminLoginSlug: config.adminLoginSlug || 'admin-portal',
      beneficiaryLoginSlug: config.beneficiaryLoginSlug || 'beneficiary',
      hideAdminLoginButton: config.hideAdminLoginButton !== false,
    };
  }
  const { adminLoginSlug: _hidden, ...publicSafeConfig } = config;
  return {
    ...publicSafeConfig,
    ...extraFlags,
    beneficiaryLoginSlug: config.beneficiaryLoginSlug || 'beneficiary',
    hideAdminLoginButton: config.hideAdminLoginButton !== false,
  };
}

// 1. App Configuration
app.get('/api/config', async (req, res) => {
  try {
    let config = await prisma.appConfig.findUnique({ where: { id: 1 } });
    if (!config) {
      config = await prisma.appConfig.create({
        data: {
          id: 1,
          instName: 'مؤسسه خیریه حضرت ام‌البنین (س)',
          automationTitle: 'سامانه اتوماسیون کادر خیریه حضرت ام‌البنین (س)',
        },
      });
    }
    res.json(shapeConfigForResponse(config, req));
  } catch (error: any) {
    if (error?.code === 'P2022' || /no such column/i.test(String(error))) {
      try {
        await ensureDatabaseSchema();
        const config = await prisma.appConfig.findUnique({ where: { id: 1 } });
        if (config) return res.json(shapeConfigForResponse(config, req));
      } catch (retryErr) {
        console.error('GET /api/config auto-heal retry error:', retryErr);
      }
    }
    console.error('GET /api/config error:', error);
    res.status(500).json(formatServerError(error, 'خطا در دریافت تنظیمات سامانه'));
  }
});

// Check if a URL path matches the hidden admin login slug (without ever revealing the slug)
app.get('/api/auth/check-admin-route', async (req, res) => {
  try {
    const candidate = sanitizeAccessSlug(req.query.slug);
    if (!candidate) return res.json({ isAdminRoute: false });
    const config = await prisma.appConfig.findUnique({
      where: { id: 1 },
      select: { adminLoginSlug: true },
    });
    const actualSlug = sanitizeAccessSlug(config?.adminLoginSlug || 'admin-portal') || 'admin-portal';
    const a = Buffer.from(candidate);
    const b = Buffer.from(actualSlug);
    const isAdminRoute = a.length === b.length && crypto.timingSafeEqual(a, b);
    res.json({ isAdminRoute });
  } catch (error) {
    console.error('GET /api/auth/check-admin-route error:', error);
    res.json({ isAdminRoute: false });
  }
});

app.put('/api/config', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const bodyKeys = Object.keys(req.body || {}).filter((k) => req.body[k] !== undefined);
    const isPublicFormOnly = bodyKeys.length > 0 && bodyKeys.every((k) => k === 'publicFormConfig');
    const isProgramFormOnly = bodyKeys.length > 0 && bodyKeys.every((k) => k === 'programFormConfig');
    if (
      !userHasPerm(req.authUser, 'manageSettings') &&
      !(isPublicFormOnly && userHasPerm(req.authUser, 'manageForms')) &&
      !(isProgramFormOnly && userHasPerm(req.authUser, 'manageProgramBuilder'))
    ) {
      return res.status(403).json({ error: 'شما مجوز ویرایش تنظیمات سامانه را ندارید.' });
    }
    const allowedFields = [
      'instName',
      'automationTitle',
      'logoDataUrl',
      'phone',
      'address',
      'notice',
      'loginTitle',
      'loginSubtitle',
      'loginWelcomeNote',
      'loginFooterText',
      'loginTheme',
      'loginBgDataUrl',
      'loginShowLogo',
      'loginAllowPassword',
      'loginAllowOtp',
      'loginShowBackLink',
      'appDomain',
      'publicFormConfig',
      'adminLoginSlug',
      'beneficiaryLoginSlug',
      'hideAdminLoginButton',
      'beneficiaryLoginConfig',
      'programFormConfig',
      'showApprovedAmountInBeneficiaryPortal',
      'showRejectionReasonInBeneficiaryPortal',
    ];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        if (key === 'appDomain') {
          updateData[key] = normalizeAppDomain(req.body[key]);
        } else if (
          key === 'showApprovedAmountInBeneficiaryPortal' ||
          key === 'showRejectionReasonInBeneficiaryPortal'
        ) {
          updateData[key] = Boolean(req.body[key]);
        } else {
          updateData[key] = req.body[key];
        }
      }
    }

    if (updateData.adminLoginSlug !== undefined) {
      const check = validateAccessSlug(updateData.adminLoginSlug, 'لینک اختصاصی ورود مدیریت');
      if (check.error) {
        return res.status(400).json({ error: check.error, code: 'INVALID_ADMIN_SLUG' });
      }
      updateData.adminLoginSlug = check.slug;
    }

    if (updateData.beneficiaryLoginSlug !== undefined) {
      const check = validateAccessSlug(updateData.beneficiaryLoginSlug, 'لینک اختصاصی ورود مددجو');
      if (check.error) {
        return res.status(400).json({ error: check.error, code: 'INVALID_BENEFICIARY_SLUG' });
      }
      updateData.beneficiaryLoginSlug = check.slug;
    }

    if (updateData.adminLoginSlug !== undefined || updateData.beneficiaryLoginSlug !== undefined) {
      const existing = await prisma.appConfig.findUnique({ where: { id: 1 } }).catch(() => null);
      const nextAdmin = updateData.adminLoginSlug ?? existing?.adminLoginSlug ?? 'admin-portal';
      const nextBeneficiary =
        updateData.beneficiaryLoginSlug ?? existing?.beneficiaryLoginSlug ?? 'beneficiary';
      if (nextAdmin === nextBeneficiary) {
        return res.status(400).json({
          error: 'آدرس لینک ورود مدیریت و لینک ورود مددجو نمی‌توانند یکسان باشند.',
          code: 'DUPLICATE_ACCESS_SLUGS',
        });
      }
    }

    if (updateData.hideAdminLoginButton !== undefined) {
      updateData.hideAdminLoginButton = Boolean(updateData.hideAdminLoginButton);
    }

    const runUpsert = () =>
      prisma.appConfig.upsert({
        where: { id: 1 },
        update: updateData,
        create: { id: 1, ...updateData },
      });

    let config: any;
    try {
      config = await runUpsert();
    } catch (err: any) {
      if (err?.code === 'P2022' || /no such column/i.test(String(err))) {
        await ensureDatabaseSchema();
        config = await runUpsert();
      } else {
        throw err;
      }
    }
    res.json(shapeConfigForResponse(config, req));
  } catch (error) {
    console.error('PUT /api/config error:', error);
    res.status(500).json(formatServerError(error, 'خطا در ذخیره تنظیمات سامانه'));
  }
});

// 2. Categories
app.get('/api/categories', async (_req, res) => {
  try {
    const needCats = await prisma.needCategory.findMany({ orderBy: { id: 'asc' } });
    const progCats = await prisma.programCategory.findMany({ orderBy: { id: 'asc' } });
    res.json({
      needCategories: needCats,
      programCategories: progCats,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch categories', details: String(error) });
  }
});

app.post('/api/categories/need', requireAuth, requirePerm('manageSettings', 'manageForms', 'manageEntities'), async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'نام دسته الزامی است' });
    const cat = await prisma.needCategory.create({ data: { name: name.trim() } });
    res.json(cat);
  } catch (error) {
    res.status(400).json({ error: 'دسته‌بندی تکراری یا نامعتبر است', details: String(error) });
  }
});

app.put('/api/categories/need/:id', requireAuth, requirePerm('manageSettings', 'manageForms', 'manageEntities'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const nextName = String(req.body?.name || '').trim();
    if (!nextName) return res.status(400).json({ error: 'نام جدید دسته الزامی است' });
    const existing = await prisma.needCategory.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'دسته‌بندی مورد نظر یافت نشد' });
    const updated = await prisma.needCategory.update({
      where: { id },
      data: { name: nextName },
    });
    if (existing.name !== nextName) {
      await prisma.beneficiaryRequest.updateMany({
        where: { cat: existing.name },
        data: { cat: nextName },
      });
    }
    res.json(updated);
  } catch (error) {
    res.status(400).json({ error: 'نام دسته‌بندی تکراری یا نامعتبر است', details: String(error) });
  }
});

app.delete('/api/categories/need/:id', requireAuth, requirePerm('manageSettings', 'manageForms', 'manageEntities'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await prisma.needCategory.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete category', details: String(error) });
  }
});

app.post('/api/categories/program', requireAuth, requirePerm('manageSettings', 'manageProgramBuilder', 'createProg', 'decideProg'), async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'نام دسته الزامی است' });
    const cat = await prisma.programCategory.create({ data: { name: name.trim() } });
    res.json(cat);
  } catch (error) {
    res.status(400).json({ error: 'دسته‌بندی تکراری یا نامعتبر است', details: String(error) });
  }
});

app.put('/api/categories/program/:id', requireAuth, requirePerm('manageSettings', 'manageProgramBuilder', 'createProg', 'decideProg'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const nextName = String(req.body?.name || '').trim();
    if (!nextName) return res.status(400).json({ error: 'نام جدید دسته الزامی است' });
    const existing = await prisma.programCategory.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'دسته‌بندی مورد نظر یافت نشد' });
    const updated = await prisma.programCategory.update({
      where: { id },
      data: { name: nextName },
    });
    if (existing.name !== nextName) {
      await prisma.program.updateMany({
        where: { cat: existing.name },
        data: { cat: nextName },
      });
    }
    res.json(updated);
  } catch (error) {
    res.status(400).json({ error: 'نام دسته‌بندی تکراری یا نامعتبر است', details: String(error) });
  }
});

app.delete('/api/categories/program/:id', requireAuth, requirePerm('manageSettings', 'manageProgramBuilder', 'createProg', 'decideProg'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await prisma.programCategory.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete category', details: String(error) });
  }
});

// 3. Authentication & Users
app.post('/api/auth/login', async (req, res) => {
  try {
    const rawIdentifier = normalizeDigits(String(req.body?.username || '')).trim();
    const password = String(req.body?.password || '');

    if (!rawIdentifier || !password) {
      return res.status(400).json({ error: 'نام کاربری و رمز عبور را وارد نمایید.' });
    }

    const throttleKey = getLoginThrottleKey(req, rawIdentifier);
    const lockedSec = checkLoginLock(throttleKey);
    if (lockedSec > 0) {
      return res.status(429).json({
        error: `تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً ${lockedSec} ثانیه دیگر مجدداً تلاش کنید.`,
        retryAfter: lockedSec,
      });
    }

    let user = await prisma.user.findUnique({ where: { username: rawIdentifier } });
    if (!user) {
      const possiblePhone = normalizeIranMobile(rawIdentifier);
      if (isValidIranMobile(possiblePhone)) {
        user = await findUserByNormalizedPhone(possiblePhone);
      }
    }

    if (!user) {
      const waitSec = recordFailedLogin(throttleKey);
      if (waitSec > 0) {
        return res.status(429).json({
          error: `تعداد تلاش‌های ناموفق بیش از حد مجاز است. حساب به مدت ${waitSec} ثانیه موقتاً قفل شد.`,
        });
      }
      return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    }

    const check = verifyPassword(password, user.password);
    if (!check.valid) {
      const waitSec = recordFailedLogin(throttleKey);
      if (waitSec > 0) {
        return res.status(429).json({
          error: `تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً ${waitSec} ثانیه دیگر تلاش کنید.`,
        });
      }
      return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
    }

    clearFailedLogins(throttleKey);

    // Upgrade legacy plaintext password transparently on login without breaking existing records
    if (check.needsUpgrade) {
      prisma.user
        .update({
          where: { id: user.id },
          data: { password: hashPassword(password) },
        })
        .catch((err) => console.error('Password hash upgrade error:', err));
    }

    smsService
      .handleTrigger({
        eventType: 'USER_LOGIN',
        data: user,
        currentUser: { id: user.id, username: user.username, name: user.name },
      })
      .catch((e) => console.error('SMS Trigger Error on Login:', e));

    const token = createAuthToken(user.id, user.username);
    res.json({
      user: formatUserResponse(user),
      token,
    });
  } catch (error) {
    res.status(500).json({ error: 'Login error', details: String(error) });
  }
});

// Verify active session token
app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

// Self-service password change for logged-in staff
app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'رمز عبور فعلی و رمز عبور جدید الزامی است.' });
    }
    if (newPassword.length < 4) {
      return res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.authUser!.id } });
    if (!user) {
      return res.status(404).json({ error: 'کاربر یافت نشد.' });
    }

    const check = verifyPassword(currentPassword, user.password);
    if (!check.valid) {
      return res.status(400).json({ error: 'رمز عبور فعلی واردشده صحیح نیست.' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashPassword(newPassword) },
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در تغییر رمز عبور', details: String(error) });
  }
});

// Send OTP code to registered staff mobile number
app.post('/api/auth/otp/send', async (req, res) => {
  try {
    const cleanPhone = normalizeIranMobile(String(req.body?.phone || ''));
    if (!isValidIranMobile(cleanPhone)) {
      return res.status(400).json({ error: 'شماره موبایل واردشده معتبر نیست (مثال: 09123456789).' });
    }

    const user = await findUserByNormalizedPhone(cleanPhone);
    if (!user) {
      return res.status(404).json({
        error: 'کاربری با این شماره موبایل در سامانه ثبت نشده است. لطفاً از مدیر سیستم بخواهید شماره موبایل شما را در بخش کاربران ثبت کند.',
      });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
    }

    // Cooldown check (60 seconds between OTP requests)
    const lastOtp = await prisma.otpCode.findFirst({
      where: { phone: cleanPhone, purpose: 'LOGIN', used: false },
      orderBy: { createdAt: 'desc' },
    });
    if (lastOtp) {
      const elapsedSec = Math.floor((Date.now() - lastOtp.createdAt.getTime()) / 1000);
      if (elapsedSec < 60 && lastOtp.expiresAt > new Date()) {
        const waitSec = 60 - elapsedSec;
        return res.status(429).json({
          error: `لطفاً ${waitSec} ثانیه دیگر برای درخواست مجدد کد صبر کنید.`,
          retryAfter: waitSec,
        });
      }
    }

    const appConf = await prisma.appConfig.findUnique({ where: { id: 1 } });
    if (appConf && appConf.loginAllowOtp === false) {
      return res.status(403).json({
        error: 'ورود با پیامک یک‌بارمصرف (OTP) توسط مدیر سیستم غیرفعال شده است.',
      });
    }

    const smsConf = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    const cleanApiKey = smsConf?.apiKey?.trim() || '';
    const cleanSenderLine = smsConf?.senderLine?.trim() || '';
    const cleanOtpTemplate = smsConf?.loginOtpTemplate?.trim() || '';

    if (!smsConf || !smsConf.isEnabled || !cleanApiKey || cleanApiKey === 'DEMO_KEY') {
      await prisma.smsLog.create({
        data: {
          ruleTitle: 'ورود با شماره موبایل (OTP)',
          eventType: 'USER_LOGIN_OTP',
          receptor: cleanPhone,
          message: 'تلاش برای ارسال کد تایید ورود با موبایل',
          status: 'FAILED',
          errorDetails: 'توکن واقعی قاصدک تنظیم نشده یا سرویس پیامک OTP غیرفعال است.',
        },
      });
      return res.status(503).json({
        error: 'سرویس پیامک OTP پیکربندی یا فعال نشده است. لطفاً در بخش «تنظیمات و هویت» توکن و خط ارتباطی قاصدک را ثبت و فعال کنید.',
      });
    }

    const instName = appConf?.instName || 'مؤسسه خیریه';

    // Generate cryptographically random 6-digit code
    const otpCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 120 * 1000); // 2 minutes validity

    // Invalidate previous unused OTPs for this phone
    await prisma.otpCode.updateMany({
      where: { phone: cleanPhone, purpose: 'LOGIN', used: false },
      data: { used: true },
    });

    const createdOtp = await prisma.otpCode.create({
      data: {
        phone: cleanPhone,
        code: otpCode,
        purpose: 'LOGIN',
        expiresAt,
      },
    });

    const messageText = buildOtpSmsMessage({
      code: otpCode,
      instName,
      customTemplate: smsConf.loginOtpMessage,
      audience: 'STAFF',
      appDomain: appConf?.appDomain,
    });
    const usePattern = Boolean(cleanOtpTemplate);

    const sendRes = await smsService.sendGhasedak(
      cleanApiKey,
      cleanSenderLine,
      cleanPhone,
      messageText,
      usePattern
        ? {
            templateType: 'OTP',
            templateName: cleanOtpTemplate,
            param1: otpCode,
          }
        : undefined
    );

    await prisma.smsLog.create({
      data: {
        ruleTitle: 'ورود با شماره موبایل (OTP)',
        eventType: 'USER_LOGIN_OTP',
        receptor: cleanPhone,
        message: usePattern
          ? `ارسال کد ورود با الگوی ${cleanOtpTemplate}`
          : `ارسال کد تایید یک‌بارمصرف ورود برای ${user.name}`,
        status: sendRes.success ? 'SUCCESS' : 'FAILED',
        providerMsgId: sendRes.messageId || null,
        cost: sendRes.cost || null,
        errorDetails: sendRes.error || null,
      },
    });

    if (!sendRes.success) {
      await prisma.otpCode.update({ where: { id: createdOtp.id }, data: { used: true } });
      return res.status(502).json({
        error: `خطا در ارسال پیامک کد تایید: ${sendRes.error || 'خطای ارتباط با پنل قاصدک'}`,
      });
    }

    res.json({
      success: true,
      expiresIn: 120,
      maskedPhone: maskPhone(cleanPhone),
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در ارسال کد تایید موبایل', details: String(error) });
  }
});

// Verify mobile OTP code and issue real session
app.post('/api/auth/otp/verify', async (req, res) => {
  try {
    const appConf = await prisma.appConfig.findUnique({ where: { id: 1 } });
    if (appConf && appConf.loginAllowOtp === false) {
      return res.status(403).json({ error: 'ورود با پیامک یک‌بارمصرف غیرفعال شده است.' });
    }

    const cleanPhone = normalizeIranMobile(String(req.body?.phone || ''));
    const cleanCode = normalizeDigits(String(req.body?.code || '')).trim();

    if (!isValidIranMobile(cleanPhone)) {
      return res.status(400).json({ error: 'شماره موبایل معتبر نیست.' });
    }
    if (!/^\d{4,8}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'کد تایید واردشده معتبر نیست.' });
    }

    const otpRecord = await prisma.otpCode.findFirst({
      where: { phone: cleanPhone, purpose: 'LOGIN', used: false },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord) {
      return res.status(401).json({ error: 'کد تایید فعالی یافت نشد. لطفاً مجدداً درخواست کد دهید.' });
    }

    if (otpRecord.expiresAt < new Date()) {
      await prisma.otpCode.update({ where: { id: otpRecord.id }, data: { used: true } });
      return res.status(401).json({ error: 'اعتبار کد تایید به پایان رسیده است. لطفاً کد جدید دریافت کنید.' });
    }

    if (otpRecord.attempts >= 5) {
      await prisma.otpCode.update({ where: { id: otpRecord.id }, data: { used: true } });
      return res.status(429).json({ error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً کد جدید دریافت کنید.' });
    }

    if (otpRecord.code !== cleanCode) {
      await prisma.otpCode.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      return res.status(401).json({ error: 'کد تایید واردشده صحیح نیست.' });
    }

    const user = await findUserByNormalizedPhone(cleanPhone);
    if (!user || !user.isActive) {
      return res.status(403).json({ error: 'حساب کاربری یافت نشد یا غیرفعال است.' });
    }

    await prisma.otpCode.update({
      where: { id: otpRecord.id },
      data: { used: true },
    });

    clearFailedLogins(getLoginThrottleKey(req, user.username));
    clearFailedLogins(getLoginThrottleKey(req, cleanPhone));

    smsService
      .handleTrigger({
        eventType: 'USER_LOGIN',
        data: user,
        currentUser: { id: user.id, username: user.username, name: user.name },
      })
      .catch((e) => console.error('SMS Trigger Error on OTP Login:', e));

    const token = createAuthToken(user.id, user.username);
    res.json({
      user: formatUserResponse(user),
      token,
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در تایید کد ورود', details: String(error) });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim();
    const { note, requestDate } = req.body;
    let user = await prisma.user.findUnique({ where: { username: rawUsername } });
    if (!user) {
      const possiblePhone = normalizeIranMobile(rawUsername);
      if (isValidIranMobile(possiblePhone)) {
        user = await findUserByNormalizedPhone(possiblePhone);
      }
    }
    const record = await prisma.passwordReset.create({
      data: {
        username: user?.username || rawUsername,
        name: user?.name || 'ناشناس',
        note: note || 'درخواست بازنشانی کلمه عبور از صفحه ورود',
        requestDate: requestDate || new Date().toISOString().slice(0, 10),
      },
    });

    smsService
      .handleTrigger({
        eventType: 'PASSWORD_RESET',
        data: record,
      })
      .catch((e) => console.error('SMS Trigger Error on Forgot Password:', e));

    res.json(record);
  } catch (error) {
    res.status(500).json({ error: 'Failed to register reset request', details: String(error) });
  }
});

app.get('/api/auth/password-resets', requireAuth, requirePerm('manageUsers', 'manageSettings'), async (_req, res) => {
  try {
    const resets = await prisma.passwordReset.findMany({ orderBy: { id: 'desc' } });
    res.json(resets);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch password resets', details: String(error) });
  }
});

app.patch('/api/auth/password-resets/:id', requireAuth, requirePerm('manageUsers', 'manageSettings'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { status } = req.body;
    const updated = await prisma.passwordReset.update({
      where: { id },
      data: { status },
    });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update reset request', details: String(error) });
  }
});

app.get('/api/users', requireAuth, requirePerm('manageUsers', 'manageSms', 'manageSettings'), async (_req, res) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        username: true,
        name: true,
        phone: true,
        role: true,
        perms: true,
        isActive: true,
        createdAt: true,
      },
    });
    const parsed = users.map((u) => ({
      ...u,
      perms: JSON.parse(u.perms || '{}'),
    }));
    res.json(parsed);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch users', details: String(error) });
  }
});

app.post('/api/users', requireAuth, requirePerm('manageUsers'), async (req: AuthenticatedRequest, res) => {
  try {
    const { username, password, name, phone, role, perms } = req.body;
    if (!username || !password || !name) {
      return res.status(400).json({ error: 'اطلاعات کاربری ناقص است' });
    }

    let cleanPhone: string | null = null;
    if (phone && String(phone).trim()) {
      cleanPhone = normalizeIranMobile(String(phone));
      if (!isValidIranMobile(cleanPhone)) {
        return res.status(400).json({ error: 'شماره موبایل واردشده معتبر نیست (مثال: 09123456789).' });
      }
      const existingPhoneUser = await findUserByNormalizedPhone(cleanPhone);
      if (existingPhoneUser) {
        return res.status(400).json({ error: 'این شماره موبایل قبلاً برای کاربر دیگری ثبت شده است.' });
      }
    }

    const sanitizedPerms = sanitizeUserPermissions(
      perms,
      userHasPerm(req.authUser, 'manageSmsTemplates'),
      false
    );

    const user = await prisma.user.create({
      data: {
        username: String(username).trim(),
        password: hashPassword(String(password)),
        name: String(name).trim(),
        phone: cleanPhone,
        role: role || 'کارشناس',
        perms: JSON.stringify(sanitizedPerms),
      },
    });
    res.json({
      id: user.id,
      username: user.username,
      name: user.name,
      phone: user.phone,
      role: user.role,
      perms: sanitizedPerms,
      isActive: user.isActive,
    });
  } catch (error) {
    res.status(400).json({ error: 'نام کاربری از قبل وجود دارد یا نامعتبر است', details: String(error) });
  }
});

app.put('/api/users/:id', requireAuth, requirePerm('manageUsers'), async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser) {
      return res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    }
    const { name, phone, role, perms, password, isActive } = req.body;
    if (targetUser.username === 'admin' && isActive === false) {
      return res.status(400).json({ error: 'غیرفعال کردن مدیرعامل اصلی مجاز نیست.' });
    }
    const updateData: any = {};
    if (name !== undefined) updateData.name = String(name).trim();
    if (role !== undefined) updateData.role = role;
    if (password && String(password).trim()) {
      updateData.password = hashPassword(String(password));
    }
    if (perms !== undefined) {
      const existingPerms = JSON.parse(targetUser.perms || '{}');
      const nextPerms = sanitizeUserPermissions(
        perms,
        userHasPerm(req.authUser, 'manageSmsTemplates'),
        Boolean(existingPerms.manageSmsTemplates === true)
      );
      updateData.perms = JSON.stringify(nextPerms);
    }
    if (isActive !== undefined) updateData.isActive = targetUser.username === 'admin' ? true : Boolean(isActive);

    if (phone !== undefined) {
      if (phone === null || String(phone).trim() === '') {
        updateData.phone = null;
      } else {
        const cleanPhone = normalizeIranMobile(String(phone));
        if (!isValidIranMobile(cleanPhone)) {
          return res.status(400).json({ error: 'شماره موبایل واردشده معتبر نیست (مثال: 09123456789).' });
        }
        const existingPhoneUser = await findUserByNormalizedPhone(cleanPhone);
        if (existingPhoneUser && existingPhoneUser.id !== id) {
          return res.status(400).json({ error: 'این شماره موبایل قبلاً برای کاربر دیگری ثبت شده است.' });
        }
        updateData.phone = cleanPhone;
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: updateData,
    });
    res.json({
      id: user.id,
      username: user.username,
      name: user.name,
      phone: user.phone,
      role: user.role,
      perms: JSON.parse(user.perms || '{}'),
      isActive: user.isActive,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user', details: String(error) });
  }
});

app.delete('/api/users/:id', requireAuth, requirePerm('manageUsers'), async (req, res) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({ where: { id } });
    if (user?.username === 'admin') {
      return res.status(400).json({ error: 'حذف کاربر مدیر عامل اصلی مجاز نیست.' });
    }
    await prisma.user.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete user', details: String(error) });
  }
});

// 3.b Dynamic Role Presets (data-driven, editable from the permissions UI)
function formatRolePresetRecord(preset: any) {
  let parsedPerms: Record<string, any> = {};
  try {
    parsedPerms = JSON.parse(preset.perms || '{}');
  } catch {
    parsedPerms = {};
  }
  return {
    id: preset.id,
    label: preset.label,
    roleTitle: preset.roleTitle || '',
    perms: parsedPerms,
    sortOrder: preset.sortOrder || 0,
    isSystem: Boolean(preset.isSystem),
    isActive: preset.isActive !== false,
  };
}

app.get('/api/role-presets', requireAuth, async (_req, res) => {
  try {
    const presets = await prisma.rolePreset.findMany({ orderBy: { sortOrder: 'asc' } });
    res.json(presets.filter((p) => p.isActive !== false).map(formatRolePresetRecord));
  } catch (error) {
    // جدول ممکن است هنوز ساخته نشده باشد — خروجی خالی کافی است
    res.json([]);
  }
});

app.post('/api/role-presets', requireAuth, requirePerm('manageUsers'), async (req, res) => {
  try {
    const { label, roleTitle, perms } = req.body || {};
    const cleanLabel = String(label || '').trim().slice(0, 120);
    if (!cleanLabel) return res.status(400).json({ error: 'نام الگو الزامی است.' });
    const payloadPerms =
      perms && typeof perms === 'object' ? sanitizeUserPermissions(perms, true, false) : {};
    const maxOrder = await prisma.rolePreset
      .aggregate({ _max: { sortOrder: true } })
      .catch(() => ({ _max: { sortOrder: 0 } } as any));
    const created = await prisma.rolePreset.create({
      data: {
        label: cleanLabel,
        roleTitle: String(roleTitle || cleanLabel).trim().slice(0, 120),
        perms: JSON.stringify(payloadPerms),
        sortOrder: Number(maxOrder?._max?.sortOrder || 0) + 1,
        isSystem: false,
      },
    });
    res.json(formatRolePresetRecord(created));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ذخیره الگوی دسترسی', details: String(error) });
  }
});

app.put('/api/role-presets/:id', requireAuth, requirePerm('manageUsers'), async (req, res) => {
  try {
    const existing = await prisma.rolePreset.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'الگوی دسترسی یافت نشد.' });
    if (existing.isSystem) {
      return res.status(400).json({ error: 'الگوهای پیش‌فرض سامانه قابل ویرایش نیستند.' });
    }
    const { label, roleTitle, perms } = req.body || {};
    const data: any = {};
    if (label !== undefined) {
      const cleanLabel = String(label || '').trim().slice(0, 120);
      if (!cleanLabel) return res.status(400).json({ error: 'نام الگو الزامی است.' });
      data.label = cleanLabel;
    }
    if (roleTitle !== undefined) data.roleTitle = String(roleTitle || '').trim().slice(0, 120);
    if (perms !== undefined && perms && typeof perms === 'object') {
      data.perms = JSON.stringify(sanitizeUserPermissions(perms, true, false));
    }
    const updated = await prisma.rolePreset.update({ where: { id: req.params.id }, data });
    res.json(formatRolePresetRecord(updated));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ویرایش الگوی دسترسی', details: String(error) });
  }
});

app.delete('/api/role-presets/:id', requireAuth, requirePerm('manageUsers'), async (req, res) => {
  try {
    const existing = await prisma.rolePreset.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'الگوی دسترسی یافت نشد.' });
    if (existing.isSystem) {
      return res.status(400).json({ error: 'الگوهای پیش‌فرض سامانه قابل حذف نیستند.' });
    }
    await prisma.rolePreset.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در حذف الگوی دسترسی', details: String(error) });
  }
});

// 4. Beneficiary Requests
app.get(
  '/api/requests',
  requireAuth,
  requirePerm('viewInbox', 'decideInbox', 'editInspectionStatus', 'editProposedBudget', 'viewFin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      if (!userCanAccessForm(req.authUser, 'PUBLIC') && !userHasPerm(req.authUser, 'viewFin')) {
        return res.status(403).json({ error: 'شما مجوز مشاهده فهرست فرم درخواست عمومی را ندارید.' });
      }
      const { search, status, cat } = req.query;
      const where: any = {};
    if (status && status !== 'ALL') {
      where.status = String(status);
    }
    if (cat && cat !== 'ALL') {
      where.cat = String(cat);
    }
    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { name: { contains: q } },
        { nid: { contains: q } },
        { phone: { contains: q } },
        { trackingCode: { contains: q } },
      ];
    }
    const requests = await prisma.beneficiaryRequest.findMany({
      where,
      orderBy: { id: 'desc' },
    });
    res.json(requests);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch requests', details: String(error) });
  }
});

// Public single request tracking
app.get('/api/requests/track/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const request = await prisma.beneficiaryRequest.findFirst({
      where: {
        OR: [
          { trackingCode: code.trim() },
          { nid: code.trim() },
        ],
      },
      select: {
        trackingCode: true,
        name: true,
        cat: true,
        status: true,
        requestedAmount: true,
        approvedAmount: true,
        note: true,
        approvedDate: true,
        createdAt: true,
      },
    });
    if (!request) {
      return res.status(404).json({ error: 'درخواستی با این کد رهگیری یا کد ملی یافت نشد.' });
    }
    res.json(request);
  } catch (error) {
    res.status(500).json({ error: 'Failed to track request', details: String(error) });
  }
});

app.post('/api/requests', async (req, res) => {
  try {
    const {
      name,
      nid,
      phone,
      birthDate,
      guardian,
      dependents,
      housing,
      cat,
      requestedAmount,
      desc,
      address,
      customFields,
    } = req.body;

    const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
    let builtinCfg: Record<string, any> = {};
    try {
      if (appCfg?.publicFormConfig) {
        const parsedCfg = JSON.parse(appCfg.publicFormConfig);
        if (parsedCfg?.builtin && typeof parsedCfg.builtin === 'object') {
          builtinCfg = parsedCfg.builtin;
        }
      }
    } catch {
      builtinCfg = {};
    }

    const reqName = builtinCfg.showName !== false && builtinCfg.requiredName !== false;
    const reqNid = builtinCfg.showNid !== false && builtinCfg.requiredNid !== false;
    const reqPhone = builtinCfg.showPhone !== false && builtinCfg.requiredPhone !== false;
    const reqCat = builtinCfg.showCat !== false && builtinCfg.requiredCat !== false;

    const cleanName = String(name || '').trim();
    const cleanNid = String(nid || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanCat = String(cat || '').trim();

    if (
      (reqName && !cleanName) ||
      (reqNid && !cleanNid) ||
      (reqPhone && !cleanPhone) ||
      (reqCat && !cleanCat)
    ) {
      return res.status(400).json({ error: 'لطفاً فیلدهای الزامی فرم را تکمیل نمایید.' });
    }

    // Generate random 4-digit tracking number
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const trackingCode = `REQ-1405-${randomSuffix}`;

    let serializedCustomFields = '[]';
    if (Array.isArray(customFields)) {
      serializedCustomFields = JSON.stringify(customFields);
    } else if (typeof customFields === 'string' && customFields.trim()) {
      serializedCustomFields = customFields;
    }

    const publicInspectionOpts = parsePublicFormSchema(appCfg?.publicFormConfig).inspectionOptions || DEFAULT_INSPECTION_OPTIONS;
    const defaultInspectionStatus = publicInspectionOpts.includes('انجام نشده')
      ? 'انجام نشده'
      : publicInspectionOpts[0] || 'انجام نشده';

    const newReq = await prisma.beneficiaryRequest.create({
      data: {
        trackingCode,
        name: cleanName || '-',
        nid: cleanNid || '',
        phone: cleanPhone || '',
        birthDate: birthDate || '',
        guardian: guardian !== undefined && String(guardian).trim() !== '' ? String(guardian) : '-',
        dependents: parseInt(dependents) || 0,
        housing: housing !== undefined && String(housing).trim() !== '' ? String(housing) : '-',
        cat: cleanCat || '-',
        requestedAmount: parseFloat(requestedAmount) || 0,
        approvedAmount: 0,
        desc: desc || '',
        address: address || '',
        customFields: serializedCustomFields,
        status: 'PENDING',
        inspectionStatus: defaultInspectionStatus,
      },
    });

    // Fire SMS Triggers asynchronously
    smsService.handleTrigger({
      eventType: 'REQUEST_CREATED',
      data: newReq,
    }).catch(e => console.error('SMS Trigger Error:', e));

    res.json(newReq);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create request', details: String(error) });
  }
});

app.put(
  '/api/requests/:id',
  requireAuth,
  requirePerm(
    'decideInbox',
    'editInspectionStatus',
    'editProposedBudget',
    'approveManagementCartable',
    'sendToManagementCartable',
    'viewManagementCartable'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const canAccessViaCartable =
        userHasPerm(req.authUser, 'approveManagementCartable') ||
        userHasPerm(req.authUser, 'viewManagementCartable');
      if (!userCanAccessForm(req.authUser, 'PUBLIC') && !canAccessViaCartable) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست فرم درخواست عمومی را ندارید.' });
      }
      const id = parseInt(req.params.id);
      const {
        status,
        approvedAmount,
        note,
        approvedDate,
        approvedBy,
        inspectionStatus,
        proposedBudget,
        proposedBudgetNote,
        paymentType,
        sentToManagement,
        managementNote,
        name,
        phone,
        cat,
        requestedAmount,
        desc,
        address,
        dependents,
        housing,
        guardian,
      } = req.body;

      const touchesCoreDecisionFields =
        name !== undefined ||
        phone !== undefined ||
        cat !== undefined ||
        requestedAmount !== undefined ||
        desc !== undefined ||
        address !== undefined ||
        dependents !== undefined ||
        housing !== undefined ||
        guardian !== undefined;

      const touchesApprovalFields =
        status !== undefined ||
        approvedAmount !== undefined ||
        note !== undefined ||
        approvedDate !== undefined ||
        approvedBy !== undefined;

      if (touchesCoreDecisionFields && !userHasPerm(req.authUser, 'decideInbox')) {
        return res.status(403).json({ error: 'شما مجوز ویرایش مشخصات یا وضعیت اصلی پرونده را ندارید.' });
      }
      if (
        touchesApprovalFields &&
        !userHasPerm(req.authUser, 'decideInbox') &&
        !userHasPerm(req.authUser, 'approveManagementCartable')
      ) {
        return res.status(403).json({ error: 'شما مجوز تغییر وضعیت یا تصویب مبلغ پرونده را ندارید.' });
      }
      if (
        inspectionStatus !== undefined &&
        !userHasPerm(req.authUser, 'editInspectionStatus') &&
        !userHasPerm(req.authUser, 'decideInbox')
      ) {
        return res.status(403).json({ error: 'شما مجوز ثبت یا تغییر وضعیت بازرسی میدانی را ندارید.' });
      }
      if (
        (proposedBudget !== undefined || proposedBudgetNote !== undefined || paymentType !== undefined) &&
        !userHasPerm(req.authUser, 'editProposedBudget') &&
        !userHasPerm(req.authUser, 'decideInbox')
      ) {
        return res.status(403).json({ error: 'شما مجوز ثبت یا ویرایش بودجه پیشنهادی، نوع پرداخت و توضیحات آن را ندارید.' });
      }
      if (
        (sentToManagement !== undefined || managementNote !== undefined) &&
        !userHasPerm(req.authUser, 'sendToManagementCartable') &&
        !userHasPerm(req.authUser, 'viewManagementCartable') &&
        !userHasPerm(req.authUser, 'approveManagementCartable') &&
        !userHasPerm(req.authUser, 'decideInbox')
      ) {
        return res.status(403).json({ error: 'شما مجوز ارسال یا ویرایش یادداشت کارتابل مدیریت را ندارید.' });
      }

    const data: any = {};
    if (status !== undefined) data.status = status;
    if (approvedAmount !== undefined) {
      const parsedApproved = Number(approvedAmount);
      if (!Number.isFinite(parsedApproved) || parsedApproved < 0) {
        return res.status(400).json({ error: 'مبلغ مصوب نامعتبر است.' });
      }
      data.approvedAmount = parsedApproved;
      if (approvedDate === undefined && parsedApproved > 0) {
        data.approvedDate = getNowTehranShamsi().date;
      }
      if (approvedBy === undefined && parsedApproved > 0) {
        data.approvedBy = req.authUser?.name || req.authUser?.username || 'مدیریت';
      }
    }
    if (note !== undefined) data.note = note;
    if (approvedDate !== undefined) data.approvedDate = approvedDate;
    if (approvedBy !== undefined) data.approvedBy = approvedBy;
    if (inspectionStatus !== undefined) {
      data.inspectionStatus = String(inspectionStatus || '').trim() || 'انجام نشده';
    }
    if (proposedBudget !== undefined) {
      if (proposedBudget === null || proposedBudget === '') {
        data.proposedBudget = null;
      } else {
        const parsedBudget = Number(proposedBudget);
        if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
          return res.status(400).json({ error: 'مبلغ بودجه پیشنهادی نامعتبر است.' });
        }
        data.proposedBudget = parsedBudget;
      }
    }
    if (proposedBudgetNote !== undefined) {
      data.proposedBudgetNote =
        proposedBudgetNote === null ? null : String(proposedBudgetNote).trim().slice(0, 4000) || null;
    }
    if (paymentType !== undefined) {
      const normalizedPayType = paymentType === null ? '' : String(paymentType).trim();
      if (!normalizedPayType) {
        data.paymentType = null;
      } else if (normalizedPayType === 'موردی' || normalizedPayType === 'مستمری بگیر') {
        data.paymentType = normalizedPayType;
      } else {
        return res.status(400).json({ error: 'نوع پرداخت باید یکی از گزینه‌های «موردی» یا «مستمری بگیر» باشد.' });
      }
    }
    if (sentToManagement !== undefined) {
      const isSent = Boolean(sentToManagement);
      data.sentToManagement = isSent;
      if (isSent) {
        data.sentToManagementAt = new Date();
        data.sentToManagementBy = req.authUser?.name || req.authUser?.username || 'کارشناس';
      } else {
        data.sentToManagementAt = null;
        data.sentToManagementBy = null;
      }
    }
    if (managementNote !== undefined) {
      data.managementNote =
        managementNote === null ? null : String(managementNote).trim().slice(0, 2000) || null;
    }
    if (name) data.name = name;
    if (phone) data.phone = phone;
    if (cat) data.cat = cat;
    if (requestedAmount !== undefined) data.requestedAmount = parseFloat(requestedAmount) || 0;
    if (desc !== undefined) data.desc = desc;
    if (address !== undefined) data.address = address;
    if (dependents !== undefined) data.dependents = parseInt(dependents) || 0;
    if (housing !== undefined) data.housing = housing;
    if (guardian !== undefined) data.guardian = guardian;

    const prevReq = await prisma.beneficiaryRequest.findUnique({ where: { id } });

    const updated = await prisma.beneficiaryRequest.update({
      where: { id },
      data,
    });

    if (prevReq && status && status !== prevReq.status) {
      smsService.handleTrigger({
        eventType: 'REQUEST_STATUS_CHANGED',
        data: updated,
        previousStatus: prevReq.status,
        currentUser: approvedBy ? { id: '', username: approvedBy, name: approvedBy } : undefined,
      }).catch(e => console.error('SMS Trigger Error on Update:', e));
    }

    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update request', details: String(error) });
  }
});

app.delete('/api/requests/:id', requireAuth, requirePerm('deleteInbox'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!userCanAccessForm(req.authUser, 'PUBLIC')) {
      return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست فرم درخواست عمومی را ندارید.' });
    }
    const id = parseInt(req.params.id);
    await prisma.beneficiaryRequest.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete request', details: String(error) });
  }
});

// 5. Programs & Projects
function toEnDigitsServer(str: string): string {
  return String(str || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

function getNowTehranShamsi(): { date: string; time: string; formatted: string } {
  const now = new Date();
  try {
    const dParts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(now);
    const y = toEnDigitsServer(dParts.find((p) => p.type === 'year')?.value || '1405');
    const m = toEnDigitsServer(dParts.find((p) => p.type === 'month')?.value || '01').padStart(2, '0');
    const d = toEnDigitsServer(dParts.find((p) => p.type === 'day')?.value || '01').padStart(2, '0');

    const tParts = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hh = toEnDigitsServer(tParts.find((p) => p.type === 'hour')?.value || '00').padStart(2, '0');
    const mm = toEnDigitsServer(tParts.find((p) => p.type === 'minute')?.value || '00').padStart(2, '0');

    const date = `${y}/${m}/${d}`;
    const time = `${hh}:${mm}`;
    return { date, time, formatted: `${date} - ${time}` };
  } catch {
    const iso = now.toISOString();
    const date = iso.slice(0, 10);
    const time = iso.slice(11, 16);
    return { date, time, formatted: `${date} - ${time}` };
  }
}

function sanitizeProgramAttachments(raw: any): string {
  let list: any[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const clean: Array<{ fileUrl: string; fileName: string; fileSize?: number; mimeType?: string }> = [];
  for (const item of list.slice(0, 20)) {
    const fileUrl = String(item?.fileUrl || item?.url || '').trim();
    const isSafeUrl =
      fileUrl.startsWith('/api/uploads/') ||
      fileUrl.startsWith('https://') ||
      fileUrl.startsWith('http://');
    if (!isSafeUrl) continue;
    const fileName = String(item?.fileName || item?.name || 'فایل پیوست').trim().slice(0, 200);
    const fileSize =
      typeof item?.fileSize === 'number' && Number.isFinite(item.fileSize) && item.fileSize >= 0
        ? item.fileSize
        : typeof item?.size === 'number' && Number.isFinite(item.size) && item.size >= 0
        ? item.size
        : undefined;
    const mimeType = typeof item?.mimeType === 'string' ? item.mimeType.slice(0, 100) : undefined;
    clean.push({ fileUrl, fileName, fileSize, mimeType });
  }
  return JSON.stringify(clean);
}

function hydrateProgramLogsChain(program: any) {
  const stages = parseProjectStages(program?.pipelineStages, DEFAULT_PROJECT_STAGES);
  const rawLogs = Array.isArray(program?.logs) ? [...program.logs] : [];
  rawLogs.sort((a: any, b: any) => {
    const seqDiff = (Number(a.seqNumber) || 0) - (Number(b.seqNumber) || 0);
    if (seqDiff !== 0) return seqDiff;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
  // Ensure clean monotonic seqNumbers for legacy rows
  const logs = rawLogs.map((l: any, idx: number) => {
    const matchedStage = stages.find((s) => s.id === l.stageId);
    return {
      ...l,
      seqNumber: idx === 0 && (Number(l.seqNumber) || 0) <= 1 ? 1 : Math.max(idx + 1, Number(l.seqNumber) || idx + 1),
      stageTitle: l.stageTitle || matchedStage?.title || '',
    };
  });
  return { ...program, logs };
}

async function fetchFullProgramWithCount(programId: number) {
  const [program, participantsCount] = await Promise.all([
    prisma.program.findUnique({
      where: { id: programId },
      include: { logs: { orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }] } },
    }),
    prisma.customFormSubmission.count({ where: { programId } }).catch(() => 0),
  ]);
  if (!program) return null;
  return { ...hydrateProgramLogsChain(program), participantsCount };
}

app.get(
  '/api/programs',
  requireAuth,
  requirePerm(
    'viewProg',
    'createProg',
    'submitProgramReport',
    'reviewProgramReports',
    'decideProg',
    'viewProjectParticipants',
    'manageProgramBuilder',
    'viewFin'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      const scope = getProgramVisibilityScopeServer(authUser);
      const isReviewer =
        userHasPerm(authUser, 'reviewProgramReports') || userHasPerm(authUser, 'decideProg');
      let programWhere: any = undefined;
      if (scope === 'OWN_ONLY' && !isReviewer) {
        programWhere = {
          OR: [
            { ownerId: String(authUser?.id || '__none__') },
            { ownerUsername: String(authUser?.username || '__none__') },
          ],
        };
      } else if (scope === 'SELECTED' && !isReviewer) {
        // فقط پروژه‌های دستچین‌شده؛ اگر هیچ پروژه‌ای انتخاب نشده باشد، فهرست خالی برمی‌گردد
        programWhere = { id: { in: getAllowedProgramIdsServer(authUser) } };
      }
      const [programs, groupedCounts] = await Promise.all([
        prisma.program.findMany({
          where: programWhere,
          include: {
            logs: {
              orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }],
            },
          },
          orderBy: { id: 'desc' },
        }),
        prisma.customFormSubmission
          .groupBy({
            by: ['programId'],
            where: { programId: { not: null } },
            _count: { _all: true },
          })
          .catch(() => [] as Array<{ programId: number | null; _count: { _all: number } }>),
      ]);

      const countMap = new Map<number, number>();
      for (const g of groupedCounts) {
        if (typeof g.programId === 'number') {
          countMap.set(g.programId, g._count._all);
        }
      }

      res.json(
        programs.map((p) => ({
          ...hydrateProgramLogsChain(p),
          participantsCount: countMap.get(p.id) || 0,
        }))
      );
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch programs', details: String(error) });
    }
  }
);

app.post('/api/programs', requireAuth, requirePerm('createProg'), async (req: AuthenticatedRequest, res) => {
  try {
    const {
      title,
      cat,
      requestedBudget,
      volunteers,
      roles,
      desc,
      startDate,
      endDate,
      customFields,
      fieldSchema,
      loginPortalId,
      registrationFormIds,
      notificationRules,
      pipelineStages,
      pipelineStage,
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'عنوان طرح / پروژه الزامی است.' });
    }

    const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } }).catch(() => null);
    const defaultStages = parseProgramFormSchema(appCfg?.programFormConfig).defaultStages;
    const normalizedStages = pipelineStages
      ? parseProjectStages(pipelineStages, defaultStages)
      : normalizeProjectStagesList(defaultStages, DEFAULT_PROJECT_STAGES);
    const pipelineStagesStr = JSON.stringify(normalizedStages);

    const requestedInitialStageId = parseInt(pipelineStage, 10);
    const initialStage =
      normalizedStages.find((s) => s.id === requestedInitialStageId) || normalizedStages[0];

    const customFieldsStr =
      typeof customFields === 'string'
        ? customFields
        : Array.isArray(customFields)
        ? JSON.stringify(customFields)
        : '[]';

    const fieldSchemaStr =
      typeof fieldSchema === 'string'
        ? fieldSchema
        : fieldSchema && typeof fieldSchema === 'object'
        ? JSON.stringify(fieldSchema)
        : '';

    const regFormsStr =
      typeof registrationFormIds === 'string'
        ? registrationFormIds
        : Array.isArray(registrationFormIds)
        ? JSON.stringify(registrationFormIds.map((x: any) => String(x)).filter(Boolean))
        : '[]';

    const notifRulesStr =
      typeof notificationRules === 'string'
        ? notificationRules
        : Array.isArray(notificationRules)
        ? JSON.stringify(notificationRules)
        : '[]';

    const cleanPortalId =
      typeof loginPortalId === 'string' && loginPortalId.trim() ? loginPortalId.trim() : null;

    const nowShamsi = getNowTehranShamsi();
    const authorName = req.authUser?.name || req.authUser?.username || 'مدیر سیستم';
    const authorRole = req.authUser?.role || '';

    const runCreate = async () => {
      const created = await prisma.program.create({
        data: {
          title: String(title).trim(),
          cat: typeof cat === 'string' ? cat.trim() : '',
          requestedBudget: parseFloat(requestedBudget) || 0,
          approvedBudget: 0,
          volunteers: parseInt(volunteers) || 0,
          roles: roles || '',
          desc: desc || '',
          startDate: startDate || '',
          endDate: endDate || '',
          customFields: customFieldsStr,
          fieldSchema: fieldSchemaStr,
          loginPortalId: cleanPortalId,
          registrationFormIds: regFormsStr,
          notificationRules: notifRulesStr,
          ownerId: req.authUser?.id ? String(req.authUser.id) : null,
          ownerUsername: req.authUser?.username ? String(req.authUser.username) : null,
          ownerName: req.authUser?.name || req.authUser?.username || null,
          status: 'PENDING',
          pipelineStage: initialStage.id,
          pipelineStages: pipelineStagesStr,
          progressPercent: 0,
          logs: {
            create: {
              seqNumber: 1,
              entryType: 'STAGE_CHANGE',
              date: nowShamsi.date,
              time: nowShamsi.time,
              note: `تعریف پروژه و ثبت اولیه در وضعیت «${initialStage.title}»`,
              stageId: initialStage.id,
              stageTitle: initialStage.title,
              toStageId: initialStage.id,
              toStageTitle: initialStage.title,
              progressPercent: 0,
              attachments: '[]',
              authorId: req.authUser?.id || null,
              authorName,
              authorRole,
              reviewStatus: 'APPROVED',
              reviewedBy: authorName,
              reviewedAt: nowShamsi.formatted,
            },
          },
        },
        include: { logs: { orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }] } },
      });
      return created;
    };

    let program: any;
    try {
      program = await runCreate();
    } catch (err: any) {
      if (err?.code === 'P2022' || /no such column/i.test(String(err))) {
        await ensureDatabaseSchema();
        program = await runCreate();
      } else {
        throw err;
      }
    }

    res.json({ ...hydrateProgramLogsChain(program), participantsCount: 0 });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create program', details: String(error) });
  }
});

app.put(
  '/api/programs/:id',
  requireAuth,
  requirePerm('decideProg', 'createProg', 'reviewProgramReports', 'manageProjectNotifications'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = parseInt(req.params.id);
      if (Number.isNaN(id)) return res.status(400).json({ error: 'شناسه طرح نامعتبر است.' });
      const {
        status,
        approvedBudget,
        pipelineStage,
        pipelineStages,
        progressPercent,
        approvedDate,
        approvedBy,
        title,
        cat,
        requestedBudget,
        volunteers,
        roles,
        desc,
        startDate,
        endDate,
        customFields,
        fieldSchema,
        loginPortalId,
        registrationFormIds,
        notificationRules,
        ownerUsername,
      } = req.body;

      const touchesDecisionFields =
        status !== undefined ||
        approvedBudget !== undefined ||
        pipelineStage !== undefined ||
        approvedDate !== undefined ||
        approvedBy !== undefined;

      if (ownerUsername !== undefined && !userHasPerm(req.authUser, 'decideProg')) {
        return res.status(403).json({ error: 'واگذاری مالکیت پروژه صرفاً توسط مدیر پروژه مجاز است.' });
      }

      const touchesProgramDetails =
        progressPercent !== undefined ||
        pipelineStages !== undefined ||
        title !== undefined ||
        cat !== undefined ||
        requestedBudget !== undefined ||
        volunteers !== undefined ||
        roles !== undefined ||
        desc !== undefined ||
        startDate !== undefined ||
        endDate !== undefined ||
        customFields !== undefined ||
        fieldSchema !== undefined ||
        loginPortalId !== undefined ||
        registrationFormIds !== undefined;

      const targetProgram = await prisma.program.findUnique({ where: { id } });
      if (!targetProgram) {
        return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
      }
      if (!canViewProgramRecord(req.authUser, targetProgram)) {
        return res.status(403).json({ error: 'شما به این پروژه دسترسی ندارید.' });
      }

      if (
        touchesDecisionFields &&
        !userHasPerm(req.authUser, 'reviewProgramReports') &&
        !userHasPerm(req.authUser, 'decideProg')
      ) {
        return res
          .status(403)
          .json({ error: 'تغییر وضعیت/استیت پروژه و تصویب بودجه صرفاً توسط مدیر پروژه مجاز است.' });
      }

      if (
        touchesProgramDetails &&
        !userHasPerm(req.authUser, 'createProg') &&
        !userHasPerm(req.authUser, 'reviewProgramReports') &&
        !userHasPerm(req.authUser, 'decideProg')
      ) {
        return res.status(403).json({ error: 'شما مجوز ویرایش مشخصات یا مراحل طرح را ندارید.' });
      }
      if (
        notificationRules !== undefined &&
        !userHasPerm(req.authUser, 'manageProjectNotifications') &&
        !userHasPerm(req.authUser, 'createProg') &&
        !userHasPerm(req.authUser, 'decideProg')
      ) {
        return res.status(403).json({ error: 'شما مجوز تغییر قوانین اطلاع‌رسانی پروژه را ندارید.' });
      }

      const data: any = {};
      if (status !== undefined) data.status = status;
      if (approvedBudget !== undefined) data.approvedBudget = parseFloat(approvedBudget) || 0;
      if (pipelineStage !== undefined) data.pipelineStage = parseInt(pipelineStage) || 1;
      if (pipelineStages !== undefined) {
        const normalized = parseProjectStages(pipelineStages, DEFAULT_PROJECT_STAGES);
        data.pipelineStages = JSON.stringify(normalized);
      }
      if (progressPercent !== undefined) {
        data.progressPercent = Math.min(100, Math.max(0, parseInt(progressPercent) || 0));
      }
      if (approvedDate !== undefined) data.approvedDate = approvedDate;
      if (approvedBy !== undefined) data.approvedBy = approvedBy;
      if (title !== undefined && String(title).trim()) data.title = String(title).trim();
      if (cat !== undefined) data.cat = typeof cat === 'string' ? cat.trim() : '';
      if (requestedBudget !== undefined) data.requestedBudget = parseFloat(requestedBudget) || 0;
      if (volunteers !== undefined) data.volunteers = parseInt(volunteers) || 0;
      if (roles !== undefined) data.roles = roles;
      if (desc !== undefined) data.desc = desc;
      if (startDate !== undefined) data.startDate = startDate;
      if (endDate !== undefined) data.endDate = endDate;
      if (customFields !== undefined) {
        data.customFields =
          typeof customFields === 'string'
            ? customFields
            : Array.isArray(customFields)
            ? JSON.stringify(customFields)
            : '[]';
      }
      if (fieldSchema !== undefined) {
        data.fieldSchema =
          typeof fieldSchema === 'string'
            ? fieldSchema
            : fieldSchema && typeof fieldSchema === 'object'
            ? JSON.stringify(fieldSchema)
            : '';
      }
      if (loginPortalId !== undefined) {
        data.loginPortalId =
          typeof loginPortalId === 'string' && loginPortalId.trim() ? loginPortalId.trim() : null;
      }
      if (registrationFormIds !== undefined) {
        data.registrationFormIds =
          typeof registrationFormIds === 'string'
            ? registrationFormIds
            : Array.isArray(registrationFormIds)
            ? JSON.stringify(registrationFormIds.map((x: any) => String(x)).filter(Boolean))
            : '[]';
      }
      if (notificationRules !== undefined) {
        data.notificationRules =
          typeof notificationRules === 'string'
            ? notificationRules
            : Array.isArray(notificationRules)
            ? JSON.stringify(notificationRules)
            : '[]';
      }
      // واگذاری مالکیت پروژه (اختیاری و فقط توسط مدیر): برای پروژه‌های قدیمی بدون مالک
      if (ownerUsername !== undefined) {
        const targetUsername = String(ownerUsername || '').trim();
        if (!targetUsername) {
          data.ownerId = null;
          data.ownerUsername = null;
          data.ownerName = null;
        } else {
          const ownerUser = await prisma.user.findFirst({ where: { username: targetUsername } });
          if (!ownerUser) {
            return res.status(400).json({ error: 'کاربر انتخاب‌شده برای مالکیت پروژه یافت نشد.' });
          }
          data.ownerId = String(ownerUser.id);
          data.ownerUsername = ownerUser.username;
          data.ownerName = ownerUser.name || ownerUser.username;
        }
      }

      const runUpdate = () =>
        prisma.program.update({
          where: { id },
          data,
          include: { logs: { orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }] } },
        });

      let updated: any;
      try {
        updated = await runUpdate();
      } catch (err: any) {
        if (err?.code === 'P2022' || /no such column/i.test(String(err))) {
          await ensureDatabaseSchema();
          updated = await runUpdate();
        } else {
          throw err;
        }
      }
      const participantsCount = await prisma.customFormSubmission
        .count({ where: { programId: id } })
        .catch(() => 0);
      res.json({ ...hydrateProgramLogsChain(updated), participantsCount });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update program', details: String(error) });
    }
  }
);

async function handleSubmitProgramReport(req: AuthenticatedRequest, res: express.Response) {
  try {
    const programId = parseInt(req.params.id);
    if (Number.isNaN(programId)) {
      return res.status(400).json({ error: 'شناسه پروژه نامعتبر است.' });
    }
    const { note, date, time, progressPercent, attachments, autoApprove } = req.body || {};
    const cleanNote = String(note || '').trim();
    if (!cleanNote) {
      return res.status(400).json({ error: 'شرح گزارش روند پیشرفت پروژه الزامی است.' });
    }

    const program = await prisma.program.findUnique({
      where: { id: programId },
      include: { logs: { orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }] } },
    });
    if (!program) {
      return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
    }

    // گرانولار: اگر کاربر فقط مجاز به فعالیت روی پروژه‌های خودش است، جلوی ثبت گزارش روی پروژه دیگران گرفته شود
    if (!canOperateOnProgram(req.authUser, program)) {
      return res
        .status(403)
        .json({ error: 'شما مجاز به ثبت گزارش تنها برای پروژه‌هایی هستید که خودتان ایجاد کرده‌اید.' });
    }

    const stages = parseProjectStages(program.pipelineStages, DEFAULT_PROJECT_STAGES);
    const activeStage = stages.find((s) => s.id === program.pipelineStage) || stages[0];
    const nowShamsi = getNowTehranShamsi();
    const maxSeq = program.logs.reduce(
      (max, l, idx) => Math.max(max, Number(l.seqNumber) || idx + 1),
      0
    );
    const nextSeq = Math.max(program.logs.length, maxSeq) + 1;

    const cleanAttachments = sanitizeProgramAttachments(attachments);
    const parsedPct =
      progressPercent !== undefined && progressPercent !== null && progressPercent !== ''
        ? Math.min(100, Math.max(0, Math.round(Number(progressPercent))))
        : null;

    const isManager =
      userHasPerm(req.authUser, 'reviewProgramReports') ||
      userHasPerm(req.authUser, 'decideProg');
    const shouldAutoApprove = isManager && autoApprove === true;

    const authorName = req.authUser?.name || req.authUser?.username || 'کاربر سیستم';
    const authorRole = req.authUser?.role || '';

    const createdLog = await prisma.programLog.create({
      data: {
        programId,
        seqNumber: nextSeq,
        entryType: 'WORK_REPORT',
        date: typeof date === 'string' && date.trim() ? date.trim() : nowShamsi.date,
        time: typeof time === 'string' && time.trim() ? time.trim() : nowShamsi.time,
        note: cleanNote,
        stageId: activeStage.id,
        stageTitle: activeStage.title,
        progressPercent: Number.isFinite(parsedPct as number) ? parsedPct : null,
        attachments: cleanAttachments,
        authorId: req.authUser?.id || null,
        authorName,
        authorRole,
        reviewStatus: shouldAutoApprove ? 'APPROVED' : 'PENDING',
        reviewedBy: shouldAutoApprove ? authorName : null,
        reviewedAt: shouldAutoApprove ? nowShamsi.formatted : null,
      },
    });

    if (shouldAutoApprove && parsedPct !== null && Number.isFinite(parsedPct)) {
      await prisma.program.update({
        where: { id: programId },
        data: { progressPercent: parsedPct },
      });
    }

    const fullProgram = await fetchFullProgramWithCount(programId);
    res.json({ ...createdLog, program: fullProgram });
  } catch (error) {
    res.status(500).json(formatServerError(error, 'خطا در ثبت گزارش روند پروژه'));
  }
}

/**
 * ویرایش گزارش ثبت‌شده توسط خود کاربر، تا زمانی که مدیر آن را تایید/رد نکرده است.
 * برای مدیرانی که دسترسی reviewProgramReports/decideProg دارند این محدودیت اعمال نمی‌شود.
 */
app.patch(
  '/api/programs/:id/logs/:logId',
  requireAuth,
  requirePerm('submitProgramReport', 'createProg', 'reviewProgramReports', 'decideProg'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const programId = parseInt(req.params.id);
      const logId = parseInt(req.params.logId);
      if (Number.isNaN(programId) || Number.isNaN(logId)) {
        return res.status(400).json({ error: 'شناسه پروژه یا گزارش نامعتبر است.' });
      }

      const program = await prisma.program.findUnique({ where: { id: programId } });
      if (!program) return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });

      const log = await prisma.programLog.findUnique({ where: { id: logId } });
      if (!log || log.programId !== programId) {
        return res.status(404).json({ error: 'گزارش مورد نظر در این پروژه یافت نشد.' });
      }
      if (log.entryType === 'STAGE_CHANGE') {
        return res.status(400).json({ error: 'گزارش‌های تغییر مرحله قابل ویرایش نیستند.' });
      }

      const user = req.authUser;
      const isManager = userHasPerm(user, 'reviewProgramReports') || userHasPerm(user, 'decideProg');
      const isAuthor =
        String(log.authorId || '') !== '' && String(log.authorId) === String(user?.id || '');
      const reviewStatus = String(log.reviewStatus || 'PENDING').toUpperCase();

      if (!isManager) {
        if (!isAuthor) {
          return res.status(403).json({ error: 'فقط ثبت‌کننده گزارش یا مدیر پروژه می‌تواند آن را ویرایش کند.' });
        }
        if (!canOperateOnProgram(user, program)) {
          return res
            .status(403)
            .json({ error: 'شما اجازه ویرایش گزارش پروژه‌هایی که خودتان ایجاد نکرده‌اید را ندارید.' });
        }
        if (!userHasPerm(user, 'editOwnReportUntilApproved')) {
          return res
            .status(403)
            .json({ error: 'شما مجوز ویرایش گزارش را ندارید. با مدیر سامانه تماس بگیرید.' });
        }
        if (reviewStatus === 'APPROVED') {
          return res
            .status(400)
            .json({ error: 'این گزارش توسط مدیر تایید شده و دیگر قابل ویرایش نیست.' });
        }
        if (reviewStatus === 'REJECTED') {
          return res
            .status(400)
            .json({ error: 'این گزارش رد شده است؛ لطفاً به‌جای ویرایش، گزارش جدید ثبت کنید.' });
        }
      }

      const { note, date, time, progressPercent, attachments } = req.body || {};
      const data: any = {};
      if (note !== undefined) {
        const cleanNote = String(note || '').trim();
        if (!cleanNote) return res.status(400).json({ error: 'شرح گزارش نمی‌تواند خالی باشد.' });
        data.note = cleanNote;
      }
      if (date !== undefined) data.date = String(date || '').trim() || log.date;
      if (time !== undefined) data.time = String(time || '').trim();
      if (attachments !== undefined) data.attachments = sanitizeProgramAttachments(attachments);
      if (progressPercent !== undefined && progressPercent !== null && progressPercent !== '') {
        const parsed = Math.min(100, Math.max(0, Math.round(Number(progressPercent))));
        if (Number.isFinite(parsed)) data.progressPercent = parsed;
      }

      if (Object.keys(data).length === 0) {
        return res.status(400).json({ error: 'هیچ تغییری برای ذخیره ارسال نشده است.' });
      }

      // ویرایش توسط کاربر عادی، گزارش را مجدداً در صف بررسی قرار می‌دهد
      if (!isManager) {
        data.reviewStatus = 'PENDING';
        data.reviewedBy = null;
        data.reviewedAt = null;
      }

      const updated = await prisma.programLog.update({ where: { id: logId }, data });
      const fullProgram = await fetchFullProgramWithCount(programId);
      res.json({ log: updated, program: fullProgram });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در ویرایش گزارش'));
    }
  }
);

app.post(
  '/api/programs/:id/logs',
  requireAuth,
  requirePerm('submitProgramReport', 'createProg', 'reviewProgramReports', 'decideProg'),
  handleSubmitProgramReport
);

app.post(
  '/api/programs/:id/reports',
  requireAuth,
  requirePerm('submitProgramReport', 'createProg', 'reviewProgramReports', 'decideProg'),
  handleSubmitProgramReport
);

app.patch(
  '/api/programs/:id/reports/:logId/review',
  requireAuth,
  requirePerm('reviewProgramReports', 'decideProg'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const programId = parseInt(req.params.id);
      const logId = parseInt(req.params.logId);
      if (Number.isNaN(programId) || Number.isNaN(logId)) {
        return res.status(400).json({ error: 'شناسه پروژه یا گزارش نامعتبر است.' });
      }

      const { reviewStatus, reviewNote, progressPercent } = req.body || {};
      if (reviewStatus !== 'APPROVED' && reviewStatus !== 'REJECTED') {
        return res.status(400).json({ error: 'وضعیت بررسی باید APPROVED یا REJECTED باشد.' });
      }

      const existingLog = await prisma.programLog.findUnique({ where: { id: logId } });
      if (!existingLog || existingLog.programId !== programId) {
        return res.status(404).json({ error: 'گزارش مورد نظر در این پروژه یافت نشد.' });
      }

      const nowShamsi = getNowTehranShamsi();
      const reviewerName = req.authUser?.name || req.authUser?.username || 'مدیر پروژه';

      const updatedLog = await prisma.programLog.update({
        where: { id: logId },
        data: {
          reviewStatus,
          reviewNote:
            typeof reviewNote === 'string' && reviewNote.trim() ? reviewNote.trim() : null,
          reviewedBy: reviewerName,
          reviewedAt: nowShamsi.formatted,
        },
      });

      if (reviewStatus === 'APPROVED') {
        const nextPct =
          progressPercent !== undefined && progressPercent !== null && progressPercent !== ''
            ? Math.min(100, Math.max(0, Math.round(Number(progressPercent))))
            : existingLog.progressPercent;
        if (typeof nextPct === 'number' && Number.isFinite(nextPct)) {
          await prisma.program.update({
            where: { id: programId },
            data: { progressPercent: nextPct },
          });
        }
      }

      const fullProgram = await fetchFullProgramWithCount(programId);
      res.json({ log: updatedLog, program: fullProgram });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در ثبت نظر مدیر روی گزارش'));
    }
  }
);

app.post(
  '/api/programs/:id/stage',
  requireAuth,
  requirePerm('reviewProgramReports', 'decideProg'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const programId = parseInt(req.params.id);
      if (Number.isNaN(programId)) {
        return res.status(400).json({ error: 'شناسه پروژه نامعتبر است.' });
      }

      const { stageId, note, approvedBudget, progressPercent, status } = req.body || {};
      const parsedStageId = parseInt(stageId, 10);
      if (Number.isNaN(parsedStageId)) {
        return res.status(400).json({ error: 'شناسه استیت مقصد الزامی است.' });
      }

      const program = await prisma.program.findUnique({
        where: { id: programId },
        include: { logs: { orderBy: [{ seqNumber: 'asc' }, { id: 'asc' }] } },
      });
      if (!program) {
        return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
      }

      const stages = parseProjectStages(program.pipelineStages, DEFAULT_PROJECT_STAGES);
      const targetStage = stages.find((s) => s.id === parsedStageId);
      if (!targetStage) {
        return res.status(400).json({ error: 'استیت انتخاب‌شده در فهرست مراحل این پروژه وجود ندارد.' });
      }
      const prevStage = stages.find((s) => s.id === program.pipelineStage) || stages[0];
      const targetIndex = stages.findIndex((s) => s.id === targetStage.id);

      const nowShamsi = getNowTehranShamsi();
      const managerName = req.authUser?.name || req.authUser?.username || 'مدیر پروژه';
      const managerRole = req.authUser?.role || 'مدیر پروژه';

      const maxSeq = program.logs.reduce(
        (max, l, idx) => Math.max(max, Number(l.seqNumber) || idx + 1),
        0
      );
      const nextSeq = Math.max(program.logs.length, maxSeq) + 1;

      const updateData: any = {
        pipelineStage: targetStage.id,
      };
      if (approvedBudget !== undefined && approvedBudget !== null && approvedBudget !== '') {
        updateData.approvedBudget = Math.max(0, parseFloat(approvedBudget) || 0);
      }
      if (progressPercent !== undefined && progressPercent !== null && progressPercent !== '') {
        updateData.progressPercent = Math.min(100, Math.max(0, Math.round(Number(progressPercent))));
      }
      if (typeof status === 'string' && status.trim()) {
        updateData.status = status.trim();
      } else if (targetIndex > 0 && program.status === 'PENDING') {
        updateData.status = 'APPROVED';
        if (!program.approvedDate) updateData.approvedDate = nowShamsi.date;
        if (!program.approvedBy) updateData.approvedBy = managerName;
      }

      const defaultTransitionNote =
        prevStage.id === targetStage.id
          ? `تأیید و تثبیت وضعیت پروژه در استیت «${targetStage.title}» توسط مدیر`
          : `انتقال وضعیت پروژه از «${prevStage.title}» به «${targetStage.title}» توسط مدیر`;
      const finalNote =
        typeof note === 'string' && note.trim() ? note.trim() : defaultTransitionNote;

      await prisma.$transaction([
        prisma.program.update({
          where: { id: programId },
          data: updateData,
        }),
        prisma.programLog.create({
          data: {
            programId,
            seqNumber: nextSeq,
            entryType: 'STAGE_CHANGE',
            date: nowShamsi.date,
            time: nowShamsi.time,
            note: finalNote,
            stageId: prevStage.id,
            stageTitle: prevStage.title,
            toStageId: targetStage.id,
            toStageTitle: targetStage.title,
            progressPercent:
              updateData.progressPercent !== undefined
                ? updateData.progressPercent
                : program.progressPercent,
            attachments: '[]',
            authorId: req.authUser?.id || null,
            authorName: managerName,
            authorRole: managerRole,
            reviewStatus: 'APPROVED',
            reviewedBy: managerName,
            reviewedAt: nowShamsi.formatted,
          },
        }),
      ]);

      const fullProgram = await fetchFullProgramWithCount(programId);
      res.json(fullProgram);
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در تغییر استیت پروژه'));
    }
  }
);

app.delete('/api/programs/:id', requireAuth, requirePerm('decideProg'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await prisma.program.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete program', details: String(error) });
  }
});

// 5B. Dedicated Custom Login Portals (صفحات ورود اختصاصی)
const RESERVED_PORTAL_SLUGS = new Set([
  'admin',
  'api',
  'form',
  'forms',
  'p',
  'portal',
  'uploads',
  'assets',
  'beneficiary',
  'login',
  'public-form',
  'admin-portal',
]);

function sanitizePortalSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

app.get(
  '/api/portals',
  requireAuth,
  requirePerm('viewPortals', 'managePortals', 'viewProg', 'createProg', 'decideProg', 'manageForms', 'manageSettings'),
  async (_req, res) => {
    try {
      const [portals, programs] = await Promise.all([
        prisma.loginPortal.findMany({ orderBy: { createdAt: 'desc' } }),
        prisma.program.findMany({
          where: { loginPortalId: { not: null } },
          select: { id: true, title: true, status: true, loginPortalId: true },
        }),
      ]);
      const progByPortal = new Map<string, Array<{ id: number; title: string; status: string }>>();
      for (const p of programs) {
        if (!p.loginPortalId) continue;
        const list = progByPortal.get(p.loginPortalId) || [];
        list.push({ id: p.id, title: p.title, status: p.status });
        progByPortal.set(p.loginPortalId, list);
      }
      res.json(
        portals.map((portal) => ({
          ...portal,
          connectedPrograms: progByPortal.get(portal.id) || [],
        }))
      );
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در دریافت لیست صفحات ورود اختصاصی'));
    }
  }
);

app.get('/api/portals/public/:slug', async (req, res) => {
  try {
    const slug = sanitizePortalSlug(req.params.slug);
    if (!slug) return res.status(404).json({ error: 'صفحه ورود مورد نظر یافت نشد.' });
    const portal = await prisma.loginPortal.findUnique({ where: { slug } });
    if (!portal || !portal.isActive) {
      return res.status(404).json({ error: 'این صفحه ورود اختصاصی یافت نشد یا غیرفعال است.' });
    }
    const connectedPrograms = await prisma.program.findMany({
      where: { loginPortalId: portal.id },
      select: { id: true, title: true, status: true },
    });
    res.json({
      ...portal,
      connectedPrograms,
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت اطلاعات صفحه ورود اختصاصی', details: String(error) });
  }
});

app.post(
  '/api/portals',
  requireAuth,
  requirePerm('managePortals'),
  async (req, res) => {
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim();
      const slug = sanitizePortalSlug(body.slug || '');
      if (!title) {
        return res.status(400).json({ error: 'عنوان صفحه ورود اختصاصی الزامی است.' });
      }
      if (!slug || slug.length < 2) {
        return res
          .status(400)
          .json({ error: 'شناسه آدرس (Slug) باید حداقل ۲ کاراکتر و شامل حروف انگلیسی، عدد یا خط تیره باشد.' });
      }
      if (RESERVED_PORTAL_SLUGS.has(slug)) {
        return res.status(400).json({ error: `آدرس «${slug}» رزرو شده است؛ لطفاً شناسه دیگری انتخاب کنید.` });
      }

      const existing = await prisma.loginPortal.findUnique({ where: { slug } });
      if (existing) {
        return res.status(409).json({ error: `آدرس «/p/${slug}» قبلاً ثبت شده است.` });
      }

      const created = await prisma.loginPortal.create({
        data: {
          slug,
          title,
          subtitle: String(body.subtitle || '').trim(),
          welcomeNote: String(body.welcomeNote || '').trim(),
          phoneLabel: String(body.phoneLabel || 'شماره موبایل').trim() || 'شماره موبایل',
          phoneHelperText: String(body.phoneHelperText || 'کد تایید ۶ رقمی به این شماره پیامک خواهد شد.').trim(),
          submitButtonText: String(body.submitButtonText || 'ارسال کد تایید پیامکی').trim() || 'ارسال کد تایید پیامکی',
          verifyButtonText: String(body.verifyButtonText || 'تایید کد و ورود').trim() || 'تایید کد و ورود',
          footerText: String(body.footerText || '').trim(),
          theme: ['emerald', 'teal', 'slate', 'amber', 'indigo'].includes(String(body.theme))
            ? String(body.theme)
            : 'emerald',
          bgDataUrl:
            typeof body.bgDataUrl === 'string' && body.bgDataUrl.trim().startsWith('data:image/')
              ? body.bgDataUrl.trim()
              : null,
          showLogo: body.showLogo !== false,
          showSupportPhone: Boolean(body.showSupportPhone),
          supportPhone: String(body.supportPhone || '').trim(),
          isActive: body.isActive !== false,
          headerBrandTitle: String(body.headerBrandTitle || '').trim(),
          headerBrandSubtitle: String(body.headerBrandSubtitle || '').trim(),
          headerLeftBadgeText: String(body.headerLeftBadgeText || '').trim(),
          headerIconType: ['default', 'icon', 'image'].includes(String(body.headerIconType))
            ? String(body.headerIconType)
            : 'default',
          headerIconName: String(body.headerIconName || 'HeartHandshake').trim() || 'HeartHandshake',
          headerIconDataUrl:
            typeof body.headerIconDataUrl === 'string' &&
            body.headerIconDataUrl.trim().startsWith('data:image/')
              ? body.headerIconDataUrl.trim()
              : null,
          footerBrandTitle: String(body.footerBrandTitle || '').trim(),
          footerBrandSubtitle: String(body.footerBrandSubtitle || '').trim(),
          footerLeftText1: String(body.footerLeftText1 || '').trim(),
          footerLeftText2: String(body.footerLeftText2 || '').trim(),
          footerIconType: ['default', 'icon', 'image'].includes(String(body.footerIconType))
            ? String(body.footerIconType)
            : 'default',
          footerIconName: String(body.footerIconName || 'HeartHandshake').trim() || 'HeartHandshake',
          footerIconDataUrl:
            typeof body.footerIconDataUrl === 'string' &&
            body.footerIconDataUrl.trim().startsWith('data:image/')
              ? body.footerIconDataUrl.trim()
              : null,
        },
      });
      res.json({ ...created, connectedPrograms: [] });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در ایجاد صفحه ورود اختصاصی'));
    }
  }
);

app.put(
  '/api/portals/:id',
  requireAuth,
  requirePerm('managePortals'),
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const existing = await prisma.loginPortal.findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: 'صفحه ورود مورد نظر یافت نشد.' });

      const body = req.body || {};
      const data: any = {};
      if (body.title !== undefined) {
        const t = String(body.title).trim();
        if (!t) return res.status(400).json({ error: 'عنوان صفحه ورود نمی‌تواند خالی باشد.' });
        data.title = t;
      }
      if (body.slug !== undefined) {
        const slug = sanitizePortalSlug(body.slug);
        if (!slug || slug.length < 2) {
          return res.status(400).json({ error: 'شناسه آدرس (Slug) معتبر نیست.' });
        }
        if (RESERVED_PORTAL_SLUGS.has(slug)) {
          return res.status(400).json({ error: `آدرس «${slug}» رزرو شده است.` });
        }
        const dup = await prisma.loginPortal.findUnique({ where: { slug } });
        if (dup && dup.id !== id) {
          return res.status(409).json({ error: `آدرس «/p/${slug}» قبلاً استفاده شده است.` });
        }
        data.slug = slug;
      }
      if (body.subtitle !== undefined) data.subtitle = String(body.subtitle || '').trim();
      if (body.welcomeNote !== undefined) data.welcomeNote = String(body.welcomeNote || '').trim();
      if (body.phoneLabel !== undefined) data.phoneLabel = String(body.phoneLabel || 'شماره موبایل').trim();
      if (body.phoneHelperText !== undefined) data.phoneHelperText = String(body.phoneHelperText || '').trim();
      if (body.submitButtonText !== undefined) data.submitButtonText = String(body.submitButtonText || 'ارسال کد تایید پیامکی').trim();
      if (body.verifyButtonText !== undefined) data.verifyButtonText = String(body.verifyButtonText || 'تایید کد و ورود').trim();
      if (body.footerText !== undefined) data.footerText = String(body.footerText || '').trim();
      if (
        body.theme !== undefined &&
        ['emerald', 'teal', 'slate', 'amber', 'indigo'].includes(String(body.theme))
      ) {
        data.theme = String(body.theme);
      }
      if (body.bgDataUrl !== undefined) {
        data.bgDataUrl =
          typeof body.bgDataUrl === 'string' && body.bgDataUrl.trim().startsWith('data:image/')
            ? body.bgDataUrl.trim()
            : null;
      }
      if (body.showLogo !== undefined) data.showLogo = Boolean(body.showLogo);
      if (body.showSupportPhone !== undefined) data.showSupportPhone = Boolean(body.showSupportPhone);
      if (body.supportPhone !== undefined) data.supportPhone = String(body.supportPhone || '').trim();
      if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);
      if (body.headerBrandTitle !== undefined) {
        data.headerBrandTitle = String(body.headerBrandTitle || '').trim();
      }
      if (body.headerBrandSubtitle !== undefined) {
        data.headerBrandSubtitle = String(body.headerBrandSubtitle || '').trim();
      }
      if (body.headerLeftBadgeText !== undefined) {
        data.headerLeftBadgeText = String(body.headerLeftBadgeText || '').trim();
      }
      if (
        body.headerIconType !== undefined &&
        ['default', 'icon', 'image'].includes(String(body.headerIconType))
      ) {
        data.headerIconType = String(body.headerIconType);
      }
      if (body.headerIconName !== undefined) {
        data.headerIconName =
          String(body.headerIconName || 'HeartHandshake').trim() || 'HeartHandshake';
      }
      if (body.headerIconDataUrl !== undefined) {
        data.headerIconDataUrl =
          typeof body.headerIconDataUrl === 'string' &&
          body.headerIconDataUrl.trim().startsWith('data:image/')
            ? body.headerIconDataUrl.trim()
            : null;
      }
      if (body.footerBrandTitle !== undefined) {
        data.footerBrandTitle = String(body.footerBrandTitle || '').trim();
      }
      if (body.footerBrandSubtitle !== undefined) {
        data.footerBrandSubtitle = String(body.footerBrandSubtitle || '').trim();
      }
      if (body.footerLeftText1 !== undefined) {
        data.footerLeftText1 = String(body.footerLeftText1 || '').trim();
      }
      if (body.footerLeftText2 !== undefined) {
        data.footerLeftText2 = String(body.footerLeftText2 || '').trim();
      }
      if (
        body.footerIconType !== undefined &&
        ['default', 'icon', 'image'].includes(String(body.footerIconType))
      ) {
        data.footerIconType = String(body.footerIconType);
      }
      if (body.footerIconName !== undefined) {
        data.footerIconName =
          String(body.footerIconName || 'HeartHandshake').trim() || 'HeartHandshake';
      }
      if (body.footerIconDataUrl !== undefined) {
        data.footerIconDataUrl =
          typeof body.footerIconDataUrl === 'string' &&
          body.footerIconDataUrl.trim().startsWith('data:image/')
            ? body.footerIconDataUrl.trim()
            : null;
      }

      const updated = await prisma.loginPortal.update({ where: { id }, data });
      const connectedPrograms = await prisma.program.findMany({
        where: { loginPortalId: id },
        select: { id: true, title: true, status: true },
      });
      res.json({ ...updated, connectedPrograms });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در ویرایش صفحه ورود اختصاصی'));
    }
  }
);

app.delete(
  '/api/portals/:id',
  requireAuth,
  requirePerm('managePortals'),
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      await prisma.program.updateMany({
        where: { loginPortalId: id },
        data: { loginPortalId: null },
      });
      await prisma.loginPortal.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در حذف صفحه ورود اختصاصی'));
    }
  }
);

// 5C. Project Participants & Conditional Bulk Notification (شرکت‌کنندگان پروژه)
app.get(
  '/api/programs/:id/participants',
  requireAuth,
  requirePerm('viewProjectParticipants', 'createProg', 'decideProg'),
  async (req, res) => {
    try {
      const programId = parseInt(req.params.id);
      if (Number.isNaN(programId)) {
        return res.status(400).json({ error: 'شناسه پروژه نامعتبر است.' });
      }
      const program = await prisma.program.findUnique({ where: { id: programId } });
      if (!program) {
        return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
      }

      if (!canViewProgramRecord((req as AuthenticatedRequest).authUser, program)) {
        return res.status(403).json({ error: 'شما به شرکت‌کنندگان این پروژه دسترسی ندارید.' });
      }

      const formIds = parseRegistrationFormIds(program.registrationFormIds);
      const [portal, linkedForms, submissions] = await Promise.all([
        program.loginPortalId
          ? prisma.loginPortal.findUnique({ where: { id: program.loginPortalId } })
          : Promise.resolve(null),
        formIds.length > 0
          ? prisma.customForm.findMany({ where: { id: { in: formIds } } })
          : Promise.resolve([]),
        prisma.customFormSubmission.findMany({
          where: { programId },
          include: { form: true, beneficiary: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      // Include any extra forms that already have submissions in this project
      const formsMap = new Map<string, any>();
      for (const f of linkedForms) formsMap.set(f.id, formatCustomFormRecord(f));
      for (const s of submissions) {
        if (s.form && !formsMap.has(s.form.id)) {
          formsMap.set(s.form.id, formatCustomFormRecord(s.form));
        }
      }

      res.json({
        program,
        portal,
        forms: Array.from(formsMap.values()),
        participants: submissions.map(formatCustomFormSubmissionRecord),
      });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در دریافت فهرست شرکت‌کنندگان پروژه'));
    }
  }
);

app.post(
  '/api/programs/:id/participants/bulk-notify',
  requireAuth,
  requirePerm('manageProjectNotifications', 'createProg', 'decideProg'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const programId = parseInt(req.params.id);
      if (Number.isNaN(programId)) {
        return res.status(400).json({ error: 'شناسه پروژه نامعتبر است.' });
      }

      const {
        conditions = [],
        logic = 'AND',
        submissionIds,
        sendInApp = true,
        sendSms = false,
        smsTemplateId,
        sendPush = false,
        title = '',
        message = '',
      } = req.body || {};

      if (!sendInApp && !sendSms && !sendPush) {
        return res.status(400).json({ error: 'لطفاً حداقل یکی از کانال‌های ارسال (اعلان کارتابل، پیامک یا پوش) را انتخاب کنید.' });
      }

      if (sendInApp && !userHasPerm(req.authUser, 'sendBeneficiaryBell')) {
        return res.status(403).json({ error: 'شما مجوز ارسال اعلان در زنگوله پروفایل را ندارید.' });
      }
      if (sendSms && !userHasPerm(req.authUser, 'sendBeneficiarySms')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پیامک به شرکت‌کنندگان را ندارید.' });
      }
      if (sendPush && !userHasPerm(req.authUser, 'sendBeneficiaryPush')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پوش نوتیفیکیشن را ندارید.' });
      }

      const cleanMsg = String(message || '').trim();
      if ((sendInApp || sendPush) && !cleanMsg && !sendSms) {
        return res.status(400).json({ error: 'متن پیام برای اعلان یا پوش نوتیفیکیشن نمی‌تواند خالی باشد.' });
      }

      // Verify approved SMS template up front if SMS is enabled
      let approvedTemplate: any = null;
      if (sendSms) {
        const numericId = Number(smsTemplateId);
        if (!numericId || Number.isNaN(numericId)) {
          return res.status(400).json({
            error: 'برای ارسال پیامک، انتخاب یکی از قالب‌های پیامکی از پیش تعریف‌شده و مجاز الزامی است.',
          });
        }
        approvedTemplate = await prisma.smsTemplate.findUnique({ where: { id: numericId } });
        if (!approvedTemplate || !approvedTemplate.isActive) {
          return res.status(400).json({
            error: 'قالب پیامک انتخاب‌شده یافت نشد یا غیرفعال است.',
          });
        }
      }

      const program = await prisma.program.findUnique({ where: { id: programId } });
      if (!program) {
        return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
      }

      const portal = program.loginPortalId
        ? await prisma.loginPortal.findUnique({ where: { id: program.loginPortalId } })
        : null;

      const allSubmissions = await prisma.customFormSubmission.findMany({
        where: { programId },
        include: { form: true, beneficiary: true },
        orderBy: { createdAt: 'desc' },
      });

      const idSet =
        Array.isArray(submissionIds) && submissionIds.length > 0
          ? new Set(submissionIds.map((x: any) => Number(x)))
          : null;

      const validConditions = Array.isArray(conditions) ? conditions : [];
      const conditionLogic: 'AND' | 'OR' = logic === 'OR' ? 'OR' : 'AND';

      const matched = allSubmissions.filter((sub) => {
        if (idSet && !idSet.has(sub.id)) return false;
        const formatted = formatCustomFormSubmissionRecord(sub);
        return evaluateParticipantConditions(formatted, validConditions, conditionLogic);
      });

      const senderName = req.authUser?.name || req.authUser?.username || 'مدیر پروژه';
      let sentInApp = 0;
      let sentSms = 0;
      let failedSms = 0;
      let sentPush = 0;
      const errors: string[] = [];

      for (const sub of matched) {
        const submittedData = safeJsonParseArray(sub.data);
        const nameField = submittedData.find(
          (f: any) => /نام|متقاضی|شرکت‌کننده|نام خانوادگی/i.test(String(f?.label || '')) && String(f?.value || '').trim()
        );
        const phoneField = submittedData.find(
          (f: any) =>
            (f?.type === 'phone' || /موبایل|تلفن|همراه/i.test(String(f?.label || ''))) &&
            normalizeIranMobile(String(f?.value || ''))
        );
        const resolvedName =
          sub.beneficiary?.fullName || (nameField ? String(nameField.value).trim() : null);
        const resolvedPhone =
          sub.beneficiary?.phone || (phoneField ? String(phoneField.value).trim() : null);

        let resolvedSmsText: string | null = null;
        let resolvedSmsTemplateTitle: string | null = null;
        if (sendSms && approvedTemplate) {
          const tplRes = await resolveApprovedSmsText(approvedTemplate.id, {
            name: resolvedName,
            trackingCode: sub.trackingCode,
            formTitle: sub.form?.title || program.title,
            programTitle: program.title,
            status: CUSTOM_FORM_STATUS_LABELS[sub.status] || sub.status,
          });
          if (tplRes.text) {
            resolvedSmsText = tplRes.text;
            resolvedSmsTemplateTitle = tplRes.templateTitle || approvedTemplate.title;
          }
        }

        const notifTitle =
          String(title || '').trim() || `اطلاع‌رسانی پروژه «${program.title}»`;

        const result = await dispatchBeneficiaryNotification({
          beneficiaryId: sub.beneficiaryId || sub.beneficiary?.id || null,
          phone: resolvedPhone,
          beneficiaryName: resolvedName,
          title: notifTitle,
          message: cleanMsg,
          type: 'PROJECT_NOTICE',
          formId: sub.formId,
          formTitle: sub.form?.title || program.title,
          trackingCode: sub.trackingCode,
          portalId: sub.portalId || program.loginPortalId || null,
          programId: program.id,
          portalSlug: portal?.slug || null,
          senderName,
          sendInApp: Boolean(sendInApp),
          sendSms: Boolean(sendSms),
          smsTemplateId: approvedTemplate?.id || null,
          resolvedSmsText,
          resolvedSmsTemplateTitle,
          sendPush: Boolean(sendPush),
        });

        if (result.inApp.created) sentInApp += 1;
        if (result.sms.sent) sentSms += 1;
        else if (result.sms.attempted) {
          failedSms += 1;
          if (result.sms.error && errors.length < 5) {
            errors.push(`${resolvedName || sub.trackingCode}: ${result.sms.error}`);
          }
        }
        if (result.push.sentCount > 0) sentPush += 1;
      }

      res.json({
        matchedCount: matched.length,
        sentInApp,
        sentSms,
        failedSms,
        sentPush,
        errors,
      });
    } catch (error) {
      res.status(500).json(formatServerError(error, 'خطا در ارسال گروهی و شرطی به شرکت‌کنندگان پروژه'));
    }
  }
);

// 6. Comprehensive Financial Statistics & Pipeline Summary
app.get('/api/finance/stats', requireAuth, requirePerm('viewFin'), async (_req, res) => {
  try {
    const requests = await prisma.beneficiaryRequest.findMany();
    const programs = await prisma.program.findMany();

    const totalReqCount = requests.length;
    const approvedReqs = requests.filter((r) => r.status === 'APPROVED');
    const pendingReqs = requests.filter((r) => r.status === 'PENDING');
    const needsInfoReqs = requests.filter((r) => r.status === 'NEEDS_INFO');
    const rejectedReqs = requests.filter((r) => r.status === 'REJECTED');

    const totalReqRequestedAmount = requests.reduce((sum, r) => sum + r.requestedAmount, 0);
    const totalReqApprovedAmount = approvedReqs.reduce((sum, r) => sum + r.approvedAmount, 0);

    const totalProgCount = programs.length;
    const approvedProgs = programs.filter((p) => p.status === 'APPROVED');
    const totalProgRequestedBudget = programs.reduce((sum, p) => sum + p.requestedBudget, 0);
    const totalProgApprovedBudget = approvedProgs.reduce((sum, p) => sum + p.approvedBudget, 0);

    // Grouping by Request Category
    const reqCategoryBreakdown: Record<string, { count: number; approvedCount: number; approvedAmount: number }> = {};
    for (const r of requests) {
      if (!reqCategoryBreakdown[r.cat]) {
        reqCategoryBreakdown[r.cat] = { count: 0, approvedCount: 0, approvedAmount: 0 };
      }
      reqCategoryBreakdown[r.cat].count += 1;
      if (r.status === 'APPROVED') {
        reqCategoryBreakdown[r.cat].approvedCount += 1;
        reqCategoryBreakdown[r.cat].approvedAmount += r.approvedAmount;
      }
    }

    // Grouping by Program Category
    const progCategoryBreakdown: Record<string, { count: number; approvedCount: number; approvedBudget: number }> = {};
    for (const p of programs) {
      if (!progCategoryBreakdown[p.cat]) {
        progCategoryBreakdown[p.cat] = { count: 0, approvedCount: 0, approvedBudget: 0 };
      }
      progCategoryBreakdown[p.cat].count += 1;
      if (p.status === 'APPROVED') {
        progCategoryBreakdown[p.cat].approvedCount += 1;
        progCategoryBreakdown[p.cat].approvedBudget += p.approvedBudget;
      }
    }

    res.json({
      summary: {
        totalReqCount,
        approvedReqCount: approvedReqs.length,
        pendingReqCount: pendingReqs.length,
        needsInfoReqCount: needsInfoReqs.length,
        rejectedReqCount: rejectedReqs.length,
        totalReqRequestedAmount,
        totalReqApprovedAmount,
        totalProgCount,
        approvedProgCount: approvedProgs.length,
        totalProgRequestedBudget,
        totalProgApprovedBudget,
        grandTotalApprovedExpenditure: totalReqApprovedAmount + totalProgApprovedBudget,
      },
      reqCategoryBreakdown,
      progCategoryBreakdown,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to calculate financial stats', details: String(error) });
  }
});

// 7. Database Backup & Restore
app.get('/api/backup', requireAuth, requirePerm('manageSettings'), async (_req, res) => {
  try {
    const config = await prisma.appConfig.findFirst();
    const needCategories = await prisma.needCategory.findMany();
    const programCategories = await prisma.programCategory.findMany();
    const requests = await prisma.beneficiaryRequest.findMany();
    const programs = await prisma.program.findMany({ include: { logs: true } });
    const users = await prisma.user.findMany();
    const passwordResets = await prisma.passwordReset.findMany();
    const entities = await prisma.entityDefinition.findMany();
    const customForms = await prisma.customForm.findMany();
    const customFormSubmissions = await prisma.customFormSubmission.findMany();
    const loginPortals = await prisma.loginPortal.findMany().catch(() => []);

    const backupData = {
      timestamp: new Date().toISOString(),
      config,
      needCategories,
      programCategories,
      requests,
      programs,
      users,
      passwordResets,
      entities,
      customForms,
      customFormSubmissions,
      loginPortals,
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="charity-backup-${Date.now()}.json"`);
    res.send(JSON.stringify(backupData, null, 2));
  } catch (error) {
    res.status(500).json({ error: 'Failed to export backup', details: String(error) });
  }
});

app.post('/api/restore', requireAuth, requirePerm('manageSettings'), async (req, res) => {
  try {
    const data = req.body;
    if (!data || (!data.requests && !data.programs && !data.customForms && !data.entities)) {
      return res.status(400).json({ error: 'فایل پشتیبان نامعتبر است' });
    }

    if (data.config) {
      await prisma.appConfig.upsert({
        where: { id: 1 },
        update: {
          instName: data.config.instName,
          automationTitle: data.config.automationTitle,
          logoDataUrl: data.config.logoDataUrl,
          phone: data.config.phone,
          address: data.config.address,
          notice: data.config.notice,
          publicFormConfig: data.config.publicFormConfig ?? '',
          beneficiaryLoginConfig: data.config.beneficiaryLoginConfig ?? '',
          programFormConfig: data.config.programFormConfig ?? '',
          showApprovedAmountInBeneficiaryPortal: Boolean(data.config.showApprovedAmountInBeneficiaryPortal),
          showRejectionReasonInBeneficiaryPortal: Boolean(data.config.showRejectionReasonInBeneficiaryPortal),
        },
        create: {
          id: 1,
          instName: data.config.instName,
          automationTitle: data.config.automationTitle,
          logoDataUrl: data.config.logoDataUrl,
          phone: data.config.phone,
          address: data.config.address,
          notice: data.config.notice,
          publicFormConfig: data.config.publicFormConfig ?? '',
          beneficiaryLoginConfig: data.config.beneficiaryLoginConfig ?? '',
          programFormConfig: data.config.programFormConfig ?? '',
          showApprovedAmountInBeneficiaryPortal: Boolean(data.config.showApprovedAmountInBeneficiaryPortal),
          showRejectionReasonInBeneficiaryPortal: Boolean(data.config.showRejectionReasonInBeneficiaryPortal),
        },
      });
    }

    if (Array.isArray(data.needCategories)) {
      for (const nc of data.needCategories) {
        if (nc.name) {
          await prisma.needCategory.upsert({
            where: { name: nc.name },
            update: {},
            create: { name: nc.name },
          });
        }
      }
    }

    if (Array.isArray(data.programCategories)) {
      for (const pc of data.programCategories) {
        if (pc.name) {
          await prisma.programCategory.upsert({
            where: { name: pc.name },
            update: {},
            create: { name: pc.name },
          });
        }
      }
    }

    if (Array.isArray(data.requests)) {
      for (const r of data.requests) {
        const { id, createdAt, updatedAt, ...rest } = r;
        if (r.trackingCode) {
          await prisma.beneficiaryRequest.upsert({
            where: { trackingCode: r.trackingCode },
            update: rest,
            create: { ...rest, trackingCode: r.trackingCode },
          });
        }
      }
    }

    if (Array.isArray(data.entities)) {
      for (const ent of data.entities) {
        if (ent.id && ent.name) {
          await prisma.entityDefinition.upsert({
            where: { id: ent.id },
            update: {
              name: ent.name,
              singularLabel: ent.singularLabel ?? '',
              description: ent.description ?? '',
              fields: typeof ent.fields === 'string' ? ent.fields : JSON.stringify(ent.fields || []),
              catalogItems:
                typeof ent.catalogItems === 'string'
                  ? ent.catalogItems
                  : JSON.stringify(ent.catalogItems || []),
            },
            create: {
              id: ent.id,
              name: ent.name,
              singularLabel: ent.singularLabel ?? '',
              description: ent.description ?? '',
              fields: typeof ent.fields === 'string' ? ent.fields : JSON.stringify(ent.fields || []),
              catalogItems:
                typeof ent.catalogItems === 'string'
                  ? ent.catalogItems
                  : JSON.stringify(ent.catalogItems || []),
            },
          });
        }
      }
    }

    if (Array.isArray(data.customForms)) {
      for (const cf of data.customForms) {
        if (cf.slug && cf.title) {
          await prisma.customForm.upsert({
            where: { slug: cf.slug },
            update: {
              title: cf.title,
              description: cf.description ?? '',
              heroBadge: cf.heroBadge ?? 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
              theme: cf.theme ?? 'emerald',
              submitButtonText: cf.submitButtonText ?? 'ثبت نهایی اطلاعات',
              successMessage: cf.successMessage ?? 'اطلاعات شما با موفقیت ثبت شد.',
              isActive: cf.isActive !== false,
              showTracking: cf.showTracking !== false,
              inspectionOptions:
                typeof cf.inspectionOptions === 'string'
                  ? cf.inspectionOptions
                  : JSON.stringify(parseInspectionOptionsList(cf.inspectionOptions)),
              fields: typeof cf.fields === 'string' ? cf.fields : JSON.stringify(cf.fields || []),
            },
            create: {
              id: cf.id || undefined,
              slug: cf.slug,
              title: cf.title,
              description: cf.description ?? '',
              heroBadge: cf.heroBadge ?? 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
              theme: cf.theme ?? 'emerald',
              submitButtonText: cf.submitButtonText ?? 'ثبت نهایی اطلاعات',
              successMessage: cf.successMessage ?? 'اطلاعات شما با موفقیت ثبت شد.',
              isActive: cf.isActive !== false,
              showTracking: cf.showTracking !== false,
              inspectionOptions:
                typeof cf.inspectionOptions === 'string'
                  ? cf.inspectionOptions
                  : JSON.stringify(parseInspectionOptionsList(cf.inspectionOptions)),
              fields: typeof cf.fields === 'string' ? cf.fields : JSON.stringify(cf.fields || []),
            },
          });
        }
      }
    }

    if (Array.isArray(data.loginPortals)) {
      for (const lp of data.loginPortals) {
        if (lp.slug && lp.title) {
          await prisma.loginPortal.upsert({
            where: { slug: lp.slug },
            update: {
              title: lp.title,
              subtitle: lp.subtitle ?? '',
              welcomeNote: lp.welcomeNote ?? '',
              phoneLabel: lp.phoneLabel ?? 'شماره موبایل',
              phoneHelperText: lp.phoneHelperText ?? '',
              submitButtonText: lp.submitButtonText ?? 'ارسال کد تایید پیامکی',
              verifyButtonText: lp.verifyButtonText ?? 'تایید کد و ورود',
              footerText: lp.footerText ?? '',
              theme: lp.theme ?? 'emerald',
              bgDataUrl: lp.bgDataUrl ?? null,
              showLogo: lp.showLogo !== false,
              showSupportPhone: Boolean(lp.showSupportPhone),
              supportPhone: lp.supportPhone ?? '',
              isActive: lp.isActive !== false,
              headerBrandTitle: lp.headerBrandTitle ?? '',
              headerBrandSubtitle: lp.headerBrandSubtitle ?? '',
              headerLeftBadgeText: lp.headerLeftBadgeText ?? '',
              headerIconType: lp.headerIconType ?? 'default',
              headerIconName: lp.headerIconName ?? 'HeartHandshake',
              headerIconDataUrl: lp.headerIconDataUrl ?? null,
              footerBrandTitle: lp.footerBrandTitle ?? '',
              footerBrandSubtitle: lp.footerBrandSubtitle ?? '',
              footerLeftText1: lp.footerLeftText1 ?? '',
              footerLeftText2: lp.footerLeftText2 ?? '',
              footerIconType: lp.footerIconType ?? 'default',
              footerIconName: lp.footerIconName ?? 'HeartHandshake',
              footerIconDataUrl: lp.footerIconDataUrl ?? null,
            },
            create: {
              id: lp.id || undefined,
              slug: lp.slug,
              title: lp.title,
              subtitle: lp.subtitle ?? '',
              welcomeNote: lp.welcomeNote ?? '',
              phoneLabel: lp.phoneLabel ?? 'شماره موبایل',
              phoneHelperText: lp.phoneHelperText ?? '',
              submitButtonText: lp.submitButtonText ?? 'ارسال کد تایید پیامکی',
              verifyButtonText: lp.verifyButtonText ?? 'تایید کد و ورود',
              footerText: lp.footerText ?? '',
              theme: lp.theme ?? 'emerald',
              bgDataUrl: lp.bgDataUrl ?? null,
              showLogo: lp.showLogo !== false,
              showSupportPhone: Boolean(lp.showSupportPhone),
              supportPhone: lp.supportPhone ?? '',
              isActive: lp.isActive !== false,
              headerBrandTitle: lp.headerBrandTitle ?? '',
              headerBrandSubtitle: lp.headerBrandSubtitle ?? '',
              headerLeftBadgeText: lp.headerLeftBadgeText ?? '',
              headerIconType: lp.headerIconType ?? 'default',
              headerIconName: lp.headerIconName ?? 'HeartHandshake',
              headerIconDataUrl: lp.headerIconDataUrl ?? null,
              footerBrandTitle: lp.footerBrandTitle ?? '',
              footerBrandSubtitle: lp.footerBrandSubtitle ?? '',
              footerLeftText1: lp.footerLeftText1 ?? '',
              footerLeftText2: lp.footerLeftText2 ?? '',
              footerIconType: lp.footerIconType ?? 'default',
              footerIconName: lp.footerIconName ?? 'HeartHandshake',
              footerIconDataUrl: lp.footerIconDataUrl ?? null,
            },
          });
        }
      }
    }

    if (Array.isArray(data.programs)) {
      for (const p of data.programs) {
        if (!p.title) continue;
        const { id: oldProgId, logs: progLogs, createdAt, updatedAt, participantsCount, ...rest } = p;
        const existing = typeof oldProgId === 'number'
          ? await prisma.program.findUnique({ where: { id: oldProgId } })
          : null;
        if (!existing) {
          const createdProg = await prisma.program.create({
            data: {
              ...(typeof oldProgId === 'number' ? { id: oldProgId } : {}),
              title: rest.title,
              cat: rest.cat ?? '',
              requestedBudget: parseFloat(rest.requestedBudget) || 0,
              approvedBudget: parseFloat(rest.approvedBudget) || 0,
              volunteers: parseInt(rest.volunteers) || 0,
              roles: rest.roles ?? '',
              desc: rest.desc ?? '',
              startDate: rest.startDate ?? '',
              endDate: rest.endDate ?? '',
              status: rest.status ?? 'PENDING',
              pipelineStage: parseInt(rest.pipelineStage) || 1,
              pipelineStages: rest.pipelineStages ?? '',
              progressPercent: parseInt(rest.progressPercent) || 0,
              approvedDate: rest.approvedDate ?? null,
              approvedBy: rest.approvedBy ?? null,
              customFields: rest.customFields ?? '[]',
              fieldSchema: rest.fieldSchema ?? '',
              loginPortalId: rest.loginPortalId ?? null,
              registrationFormIds: rest.registrationFormIds ?? '[]',
              notificationRules: rest.notificationRules ?? '[]',
            },
          });
          if (Array.isArray(progLogs)) {
            for (let idx = 0; idx < progLogs.length; idx++) {
              const l = progLogs[idx];
              await prisma.programLog.create({
                data: {
                  programId: createdProg.id,
                  seqNumber: parseInt(l.seqNumber) || idx + 1,
                  entryType: l.entryType ?? 'WORK_REPORT',
                  date: l.date ?? '',
                  time: l.time ?? '',
                  note: l.note ?? '',
                  stageId: parseInt(l.stageId) || 1,
                  stageTitle: l.stageTitle ?? '',
                  toStageId: l.toStageId ?? null,
                  toStageTitle: l.toStageTitle ?? null,
                  progressPercent: l.progressPercent ?? null,
                  attachments: typeof l.attachments === 'string' ? l.attachments : JSON.stringify(l.attachments || []),
                  authorId: l.authorId ?? null,
                  authorName: l.authorName ?? '',
                  authorRole: l.authorRole ?? '',
                  reviewStatus: l.reviewStatus ?? 'APPROVED',
                  reviewNote: l.reviewNote ?? null,
                  reviewedBy: l.reviewedBy ?? null,
                  reviewedAt: l.reviewedAt ?? null,
                },
              });
            }
          }
        }
      }
    }

    res.json({ success: true, message: 'بازیابی اطلاعات با موفقیت انجام شد.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to restore backup', details: String(error) });
  }
});

// --- SMS Module Endpoints (Ghasedak) ---

// 1. Get / Update SMS Config
app.get('/api/sms/config', requireAuth, requirePerm('manageSms', 'manageSmsTemplates'), async (_req, res) => {
  const fetchOrCreate = async () => {
    let conf = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    if (!conf) {
      conf = await prisma.smsConfig.create({
        data: {
          id: 1,
          apiKey: '',
          senderLine: '',
          provider: 'GHASEDAK',
          loginOtpTemplate: '',
          loginOtpMessage: '',
          isEnabled: true,
        },
      });
    }
    return conf;
  };
  try {
    let conf: any;
    try {
      conf = await fetchOrCreate();
    } catch (err: any) {
      if (err?.code === 'P2022' || /no such column/i.test(String(err))) {
        await ensureDatabaseSchema();
        conf = await fetchOrCreate();
      } else {
        throw err;
      }
    }
    res.json(conf);
  } catch (error) {
    console.error('GET /api/sms/config error:', error);
    res.status(500).json(formatServerError(error, 'خطا در دریافت تنظیمات پیامک قاصدک'));
  }
});

app.put('/api/sms/config', requireAuth, requirePerm('manageSms'), async (req, res) => {
  try {
    const { apiKey, senderLine, provider, loginOtpTemplate, loginOtpMessage, isEnabled } = req.body || {};
    const cleanKey = apiKey !== undefined ? String(apiKey).trim() : undefined;
    const cleanLine = senderLine !== undefined ? String(senderLine).trim() : undefined;
    const cleanTemplate = loginOtpTemplate !== undefined ? String(loginOtpTemplate).trim() : undefined;
    const cleanOtpMsg = loginOtpMessage !== undefined ? String(loginOtpMessage).trim() : undefined;

    const runUpsert = () =>
      prisma.smsConfig.upsert({
        where: { id: 1 },
        update: {
          apiKey: cleanKey,
          senderLine: cleanLine,
          provider: provider || 'GHASEDAK',
          loginOtpTemplate: cleanTemplate,
          loginOtpMessage: cleanOtpMsg,
          isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
        },
        create: {
          id: 1,
          apiKey: cleanKey || '',
          senderLine: cleanLine || '',
          provider: provider || 'GHASEDAK',
          loginOtpTemplate: cleanTemplate || '',
          loginOtpMessage: cleanOtpMsg || '',
          isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
        },
      });

    let conf: any;
    try {
      conf = await runUpsert();
    } catch (err: any) {
      if (err?.code === 'P2022' || /no such column/i.test(String(err))) {
        await ensureDatabaseSchema();
        conf = await runUpsert();
      } else if (/Unknown argument/i.test(String(err))) {
        // Fallback when deployed Prisma Client hasn't been regenerated yet
        await ensureDatabaseSchema();
        const baseConf = await prisma.smsConfig.upsert({
          where: { id: 1 },
          update: {
            apiKey: cleanKey,
            senderLine: cleanLine,
            provider: provider || 'GHASEDAK',
            isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
          },
          create: {
            id: 1,
            apiKey: cleanKey || '',
            senderLine: cleanLine || '',
            provider: provider || 'GHASEDAK',
            isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
          },
        });
        if (cleanTemplate !== undefined) {
          await prisma.$executeRaw`UPDATE "SmsConfig" SET "loginOtpTemplate" = ${cleanTemplate} WHERE "id" = 1`;
        }
        if (cleanOtpMsg !== undefined) {
          await prisma.$executeRaw`UPDATE "SmsConfig" SET "loginOtpMessage" = ${cleanOtpMsg} WHERE "id" = 1`;
        }
        conf = {
          ...baseConf,
          loginOtpTemplate: cleanTemplate ?? (baseConf as any).loginOtpTemplate ?? '',
          loginOtpMessage: cleanOtpMsg ?? (baseConf as any).loginOtpMessage ?? '',
        };
      } else {
        throw err;
      }
    }
    res.json(conf);
  } catch (error) {
    console.error('PUT /api/sms/config error:', error);
    res.status(500).json(formatServerError(error, 'خطا در ذخیره تنظیمات پیامک قاصدک'));
  }
});

// 2. Rules CRUD
app.get('/api/sms/rules', requireAuth, requirePerm('manageSms', 'manageSmsTemplates'), async (_req, res) => {
  try {
    const count = await prisma.smsRule.count();
    if (count === 0) {
      // Seed initial practical charity rules
      await prisma.smsRule.createMany({
        data: [
          {
            title: 'پیامک ثبت درخواست به متقاضی',
            eventType: 'REQUEST_CREATED',
            triggerStatus: 'PENDING',
            userFilter: 'ALL',
            targetType: 'BENEFICIARY',
            templateType: 'SIMPLE',
            messageBody: appendSmsCancellationFooter('سلام {name} عزیز، درخواست شما در {instName} با کد رهگیری {trackingCode} با موفقیت ثبت شد و در حال بررسی است.'),
            isActive: true,
          },
          {
            title: 'اطلاع‌رسانی تأیید درخواست به متقاضی',
            eventType: 'REQUEST_STATUS_CHANGED',
            triggerStatus: 'APPROVED',
            userFilter: 'ALL',
            targetType: 'BENEFICIARY',
            templateType: 'SIMPLE',
            messageBody: appendSmsCancellationFooter('متقاضی محترم {name}، درخواست شما با کد {trackingCode} در {instName} به مبلغ {amount} ریال تأیید شد.'),
            isActive: true,
          },
          {
            title: 'اعلام نیاز به تکمیل مدارک به مددجو',
            eventType: 'REQUEST_STATUS_CHANGED',
            triggerStatus: 'NEEDS_INFO',
            userFilter: 'ALL',
            targetType: 'BENEFICIARY',
            templateType: 'SIMPLE',
            messageBody: appendSmsCancellationFooter('متقاضی گرامی {name}، پرونده شما با کد رهگیری {trackingCode} جهت تکمیل مدارک بازگردانده شد: {note}'),
            isActive: true,
          },
          {
            title: 'هشدار ثبت درخواست جدید به مدیریت',
            eventType: 'REQUEST_CREATED',
            triggerStatus: 'ALL',
            userFilter: 'ALL',
            targetType: 'ADMINS',
            templateType: 'SIMPLE',
            messageBody: appendSmsCancellationFooter('درخواست مددجویی جدید توسط {name} ثبت شد (کد: {trackingCode}، دسته: {cat}). جهت بررسی وارد اتوماسیون شوید.'),
            isActive: false,
          },
        ],
      });
    }
    const rules = await prisma.smsRule.findMany({ orderBy: { id: 'asc' } });
    res.json(rules);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch SMS rules', details: String(error) });
  }
});

app.post('/api/sms/rules', requireAuth, requirePerm('manageSms'), async (req, res) => {
  try {
    const {
      title,
      eventType,
      triggerStatus,
      userFilter,
      targetType,
      customNumbers,
      templateType,
      templateName,
      templateParam1,
      templateParam2,
      templateParam3,
      messageBody,
      sendPush,
      isActive,
    } = req.body;

    if (!title || !eventType || !messageBody) {
      return res.status(400).json({ error: 'عنوان، نوع رویداد و متن پیام الزامی است.' });
    }

    const effectiveTemplateType = templateType || 'SIMPLE';
    const finalMessageBody =
      effectiveTemplateType === 'OTP' ? String(messageBody) : appendSmsCancellationFooter(String(messageBody));

    const rule = await prisma.smsRule.create({
      data: {
        title,
        eventType,
        triggerStatus: triggerStatus || 'ALL',
        userFilter: userFilter || 'ALL',
        targetType: targetType || 'BENEFICIARY',
        customNumbers: customNumbers || '',
        templateType: effectiveTemplateType,
        templateName: templateName || '',
        templateParam1: templateParam1 || '',
        templateParam2: templateParam2 || '',
        templateParam3: templateParam3 || '',
        messageBody: finalMessageBody,
        sendPush: sendPush !== undefined ? Boolean(sendPush) : false,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
      },
    });
    res.json(rule);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create SMS rule', details: String(error) });
  }
});

app.put('/api/sms/rules/:id', requireAuth, requirePerm('manageSms'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const {
      title,
      eventType,
      triggerStatus,
      userFilter,
      targetType,
      customNumbers,
      templateType,
      templateName,
      templateParam1,
      templateParam2,
      templateParam3,
      messageBody,
      sendPush,
      isActive,
    } = req.body;

    const existingRule = await prisma.smsRule.findUnique({ where: { id } });
    const effectiveTemplateType = templateType !== undefined ? templateType : existingRule?.templateType || 'SIMPLE';

    const data: any = {};
    if (title !== undefined) data.title = title;
    if (eventType !== undefined) data.eventType = eventType;
    if (triggerStatus !== undefined) data.triggerStatus = triggerStatus;
    if (userFilter !== undefined) data.userFilter = userFilter;
    if (targetType !== undefined) data.targetType = targetType;
    if (customNumbers !== undefined) data.customNumbers = customNumbers;
    if (templateType !== undefined) data.templateType = templateType;
    if (templateName !== undefined) data.templateName = templateName;
    if (templateParam1 !== undefined) data.templateParam1 = templateParam1;
    if (templateParam2 !== undefined) data.templateParam2 = templateParam2;
    if (templateParam3 !== undefined) data.templateParam3 = templateParam3;
    if (messageBody !== undefined) {
      data.messageBody =
        effectiveTemplateType === 'OTP' ? String(messageBody) : appendSmsCancellationFooter(String(messageBody));
    }
    if (sendPush !== undefined) data.sendPush = Boolean(sendPush);
    if (isActive !== undefined) data.isActive = Boolean(isActive);

    const updated = await prisma.smsRule.update({
      where: { id },
      data,
    });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update SMS rule', details: String(error) });
  }
});

app.delete('/api/sms/rules/:id', requireAuth, requirePerm('manageSms'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await prisma.smsRule.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete SMS rule', details: String(error) });
  }
});

// 2.5 Approved SMS Templates Bank (Strictly Admin / manageSmsTemplates for write; auth users can read active templates)
app.get('/api/sms/templates', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const includeInactive =
      req.query.all === 'true' &&
      (userHasPerm(req.authUser, 'manageSmsTemplates') || userHasPerm(req.authUser, 'manageSms'));
    const templates = await prisma.smsTemplate.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: { id: 'asc' },
    });
    res.json(templates);
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت لیست متن‌های مجاز پیامک', details: String(error) });
  }
});

app.post('/api/sms/templates', requireAuth, requirePerm('manageSmsTemplates'), async (req: AuthenticatedRequest, res) => {
  try {
    const { title, body, category, isActive } = req.body || {};
    if (!title || !String(title).trim() || !body || !String(body).trim()) {
      return res.status(400).json({ error: 'عنوان و متن پیامک الزامی است.' });
    }
    const created = await prisma.smsTemplate.create({
      data: {
        title: String(title).trim(),
        body: String(body).trim(),
        category: String(category || 'GENERAL').trim(),
        isActive: isActive !== false,
        createdBy: req.authUser?.username || 'admin',
      },
    });
    res.json(created);
  } catch (error) {
    res.status(500).json({ error: 'خطا در ثبت متن مجاز پیامک', details: String(error) });
  }
});

app.put('/api/sms/templates/:id', requireAuth, requirePerm('manageSmsTemplates'), async (req: AuthenticatedRequest, res) => {
  try {
    const id = parseInt(req.params.id);
    const { title, body, category, isActive } = req.body || {};
    const data: any = {};
    if (title !== undefined) {
      if (!String(title).trim()) return res.status(400).json({ error: 'عنوان قالب نمی‌تواند خالی باشد.' });
      data.title = String(title).trim();
    }
    if (body !== undefined) {
      if (!String(body).trim()) return res.status(400).json({ error: 'متن پیامک نمی‌تواند خالی باشد.' });
      data.body = String(body).trim();
    }
    if (category !== undefined) data.category = String(category).trim() || 'GENERAL';
    if (isActive !== undefined) data.isActive = Boolean(isActive);

    const updated = await prisma.smsTemplate.update({
      where: { id },
      data,
    });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'خطا در ویرایش متن مجاز پیامک', details: String(error) });
  }
});

app.delete('/api/sms/templates/:id', requireAuth, requirePerm('manageSmsTemplates'), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await prisma.smsTemplate.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در حذف متن مجاز پیامک', details: String(error) });
  }
});

// 3. SMS Logs
app.get('/api/sms/logs', requireAuth, requirePerm('manageSms', 'manageSmsTemplates'), async (_req, res) => {
  try {
    const logs = await prisma.smsLog.findMany({
      orderBy: { id: 'desc' },
      take: 200,
    });
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch SMS logs', details: String(error) });
  }
});

app.delete('/api/sms/logs', requireAuth, requirePerm('manageSms'), async (_req, res) => {
  try {
    await prisma.smsLog.deleteMany({});
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to clear logs', details: String(error) });
  }
});

// 4. Test Manual SMS Sending (Template-only unless user has manageSmsTemplates)
app.post('/api/sms/test', requireAuth, requirePerm('manageSms', 'manageSmsTemplates'), async (req: AuthenticatedRequest, res) => {
  try {
    const { receptor, message, smsTemplateId } = req.body || {};
    if (!receptor) {
      return res.status(400).json({ error: 'شماره گیرنده الزامی است.' });
    }

    let rawMsg = '';
    if (smsTemplateId) {
      const tpl = await prisma.smsTemplate.findUnique({ where: { id: Number(smsTemplateId) } });
      if (!tpl || !tpl.isActive) {
        return res.status(400).json({ error: 'قالب پیامک انتخاب‌شده یافت نشد یا غیرفعال است.' });
      }
      const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
      rawMsg = tpl.body
        .replace(/\{name\}/g, 'کاربر آزمایشی')
        .replace(/\{trackingCode\}/g, 'TEST-1405')
        .replace(/\{formTitle\}/g, 'فرم نمونه')
        .replace(/\{instName\}/g, appCfg?.instName || 'مؤسسه خیریه');
    } else {
      return res.status(400).json({
        error: 'ارسال پیامک با متن دلخواه مجاز نیست؛ لطفاً یکی از متن‌های مجاز ثبت‌شده در بانک پیامک را انتخاب کنید.',
      });
    }

    const finalMessage = appendSmsCancellationFooter(rawMsg);
    const conf = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    let result: any;
    if (!conf?.apiKey || conf.apiKey.trim() === '') {
      result = {
        success: true,
        messageId: 'TEST-SIMULATED-' + Math.floor(1000 + Math.random() * 9000),
      };
    } else {
      result = await smsService.sendGhasedak(conf.apiKey, conf.senderLine, receptor, finalMessage);
    }

    await prisma.smsLog.create({
      data: {
        ruleTitle: 'ارسال آزمایشی با قالب مجاز',
        eventType: 'MANUAL_TEST',
        receptor,
        message: finalMessage,
        status: result.success ? (conf?.apiKey ? 'SUCCESS' : 'SIMULATED') : 'FAILED',
        providerMsgId: result.messageId || null,
        errorDetails: result.error || null,
      },
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to test SMS', details: String(error) });
  }
});

// 4.5 Test Real OTP SMS Sending (using token + senderLine + optional template)
app.post('/api/sms/test-otp', requireAuth, requirePerm('manageSms'), async (req, res) => {
  try {
    const cleanPhone = normalizeIranMobile(String(req.body?.phone || ''));
    if (!isValidIranMobile(cleanPhone)) {
      return res.status(400).json({ error: 'شماره موبایل آزمایشی معتبر نیست (مثال: 09123456789).' });
    }

    const conf = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    const appConf = await prisma.appConfig.findUnique({ where: { id: 1 } });
    const effectiveApiKey = String(req.body?.apiKey ?? conf?.apiKey ?? '').trim();
    const effectiveLine = String(req.body?.senderLine ?? conf?.senderLine ?? '').trim();
    const effectiveTemplate = String(req.body?.loginOtpTemplate ?? conf?.loginOtpTemplate ?? '').trim();
    const effectiveOtpMessage = String(req.body?.loginOtpMessage ?? conf?.loginOtpMessage ?? '').trim();
    const effectiveDomain = normalizeAppDomain(req.body?.appDomain ?? appConf?.appDomain ?? '');

    if (!effectiveApiKey || effectiveApiKey === 'DEMO_KEY') {
      return res.status(400).json({ error: 'ابتدا توکن / کلید واقعی وب‌سرویس قاصدک را وارد نمایید.' });
    }

    const sampleCode = String(crypto.randomInt(100000, 999999));
    const instName = appConf?.instName || 'مؤسسه خیریه';
    const messageText = buildOtpSmsMessage({
      code: sampleCode,
      instName,
      customTemplate: effectiveOtpMessage,
      audience: 'STAFF',
      appDomain: effectiveDomain,
    });

    const usePattern = Boolean(effectiveTemplate);
    const sendRes = await smsService.sendGhasedak(
      effectiveApiKey,
      effectiveLine,
      cleanPhone,
      messageText,
      usePattern
        ? {
            templateType: 'OTP',
            templateName: effectiveTemplate,
            param1: sampleCode,
          }
        : undefined
    );

    await prisma.smsLog.create({
      data: {
        ruleTitle: 'تست واقعی ارسال کد OTP ورود',
        eventType: 'OTP_CONFIG_TEST',
        receptor: cleanPhone,
        message: usePattern ? `تست ارسال OTP با الگوی ${effectiveTemplate}` : messageText,
        status: sendRes.success ? 'SUCCESS' : 'FAILED',
        providerMsgId: sendRes.messageId || null,
        cost: sendRes.cost || null,
        errorDetails: sendRes.error || null,
      },
    });

    if (!sendRes.success) {
      return res.status(502).json({
        success: false,
        error: sendRes.error || 'ارسال پیامک OTP با خطا مواجه شد.',
      });
    }

    res.json({
      success: true,
      messageId: sendRes.messageId,
      mode: usePattern ? 'OTP_TEMPLATE' : 'SENDER_LINE',
      maskedPhone: maskPhone(cleanPhone),
      previewMessage: usePattern ? `ارسال از طریق الگوی قاصدک (${effectiveTemplate}) با کد ${sampleCode}` : messageText,
    });
  } catch (error) {
    console.error('POST /api/sms/test-otp error:', error);
    res.status(500).json(formatServerError(error, 'خطا در تست ارسال کد OTP'));
  }
});

// --- Web Push Notification Endpoints ---

// 1. Get VAPID Public Key for client subscription
app.get('/api/push/key', requireAuth, async (_req, res) => {
  try {
    const key = await pushService.getPublicKey();
    res.json({ publicKey: key });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get VAPID key', details: String(error) });
  }
});

// 2. Subscribe device
app.post('/api/push/subscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { subscription, username } = req.body;
    if (!subscription || !subscription.endpoint || !subscription.keys) {
      return res.status(400).json({ error: 'اطلاعات اشتراک ناقص است.' });
    }

    const { endpoint, keys } = subscription;
    const userAgent = req.headers['user-agent'] || '';
    const effectiveUsername = req.authUser?.username || username || 'admin';

    const saved = await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        p256dh: keys.p256dh,
        auth: keys.auth,
        username: effectiveUsername,
        userAgent,
      },
      create: {
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        username: effectiveUsername,
        userAgent,
      },
    });

    res.json({ success: true, id: saved.id });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save subscription', details: String(error) });
  }
});

// 3. Unsubscribe device
app.post('/api/push/unsubscribe', requireAuth, async (req, res) => {
  try {
    const { endpoint } = req.body;
    if (endpoint) {
      await prisma.pushSubscription.deleteMany({ where: { endpoint } });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to unsubscribe', details: String(error) });
  }
});

// 4. Test Push Notification
app.post('/api/push/test', requireAuth, requirePerm('manageSettings'), async (req, res) => {
  try {
    const { title, body, username } = req.body;
    const result = await pushService.sendNotification({
      title: title || 'تست اعلان مؤسسه خیریه',
      body: body || 'این یک اعلان آزمایشی پوش نوتیفیکیشن روی گوشی شماست.',
      username: username || undefined,
    });
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ error: 'Failed to test push notification', details: String(error) });
  }
});

// 5. Get registered push devices count
app.get('/api/push/devices', requireAuth, requirePerm('manageSettings'), async (_req, res) => {
  try {
    const devices = await prisma.pushSubscription.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        username: true,
        userAgent: true,
        createdAt: true,
      },
    });
    res.json(devices);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch devices', details: String(error) });
  }
});

// --- Entities & Custom Form Builder Endpoints ---
function safeJsonParseArray(raw: string | null | undefined): any[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatEntityRecord(ent: any) {
  return {
    id: ent.id,
    name: ent.name,
    singularLabel: ent.singularLabel || ent.name,
    description: ent.description || '',
    fields: safeJsonParseArray(ent.fields),
    catalogItems: safeJsonParseArray(ent.catalogItems),
    createdAt: ent.createdAt,
    updatedAt: ent.updatedAt,
  };
}

function normalizeFormSmsRules(raw: any): CustomFormSmsRule[] {
  return parseCustomFormSmsRules(raw).map((rule) => ({
    ...rule,
    messageBody:
      rule.templateType === 'OTP'
        ? rule.messageBody
        : appendSmsCancellationFooter(rule.messageBody),
  }));
}

function getDefaultInspectionStatus(rawOptions: any): string {
  const opts = parseInspectionOptionsList(rawOptions);
  if (opts.includes('انجام نشده')) return 'انجام نشده';
  return opts[0] || 'انجام نشده';
}

function formatCustomFormRecord(form: any) {
  return {
    id: form.id,
    slug: form.slug,
    title: form.title,
    description: form.description || '',
    heroBadge: form.heroBadge || 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
    theme: form.theme || 'emerald',
    submitButtonText: form.submitButtonText || 'ثبت نهایی اطلاعات',
    successMessage: form.successMessage || 'اطلاعات شما با موفقیت در سیستم ثبت گردید.',
    isActive: form.isActive !== false,
    showTracking: form.showTracking !== false,
    showInBeneficiaryPortal: Boolean(form.showInBeneficiaryPortal),
    maxFileSizeMB:
      typeof form.maxFileSizeMB === 'number' && form.maxFileSizeMB > 0
        ? form.maxFileSizeMB
        : 5,
    inspectionOptions: parseInspectionOptionsList(form.inspectionOptions),
    smsRules: parseCustomFormSmsRules(form.smsRules),
    fields: safeJsonParseArray(form.fields),
    printConfig: parseFormPrintConfig(
      form.printConfig,
      form.title ? `حواله رسمی و برگ مشخصات ${form.title}` : 'حواله رسمی و برگ مشخصات پرونده'
    ),
    managementAlertConfig: parseFormManagementAlertConfig(form.managementAlertConfig, form.title || ''),
    submissionsCount: form._count?.submissions ?? undefined,
    createdAt: form.createdAt,
    updatedAt: form.updatedAt,
  };
}

function formatCustomFormSubmissionRecord(sub: any) {
  return {
    ...sub,
    formTitle: sub.form?.title || undefined,
    portalId: sub.portalId ?? null,
    programId: sub.programId ?? null,
    inspectionStatus: sub.inspectionStatus || 'انجام نشده',
    proposedBudget:
      typeof sub.proposedBudget === 'number' && Number.isFinite(sub.proposedBudget)
        ? sub.proposedBudget
        : null,
    proposedBudgetNote: sub.proposedBudgetNote ?? null,
    paymentType: sub.paymentType ?? null,
    approvedAmount:
      typeof sub.approvedAmount === 'number' && Number.isFinite(sub.approvedAmount)
        ? sub.approvedAmount
        : 0,
    approvedDate: sub.approvedDate ?? null,
    approvedBy: sub.approvedBy ?? null,
    sentToManagement: Boolean(sub.sentToManagement),
    sentToManagementAt: sub.sentToManagementAt ?? null,
    sentToManagementBy: sub.sentToManagementBy ?? null,
    managementNote: sub.managementNote ?? null,
    data: safeJsonParseArray(sub.data),
    beneficiary: sub.beneficiary
      ? {
          id: sub.beneficiary.id,
          firstName: sub.beneficiary.firstName,
          lastName: sub.beneficiary.lastName,
          fullName: sub.beneficiary.fullName,
          phone: sub.beneficiary.phone,
        }
      : null,
  };
}

function extractIranMobilesFromText(raw: string): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[,;،|\n]+/)
    .map((part) => normalizeIranMobile(part))
    .filter((p) => isValidIranMobile(p));
}

function resolveFormSmsPlaceholders(
  template: string,
  ctx: {
    formTitle: string;
    trackingCode: string;
    status: string;
    expertMessage?: string | null;
    note?: string | null;
    instName: string;
    accountName?: string;
    accountPhone?: string;
    submittedData: any[];
  }
): string {
  let msg = String(template || '');
  const statusText = CUSTOM_FORM_STATUS_LABELS[ctx.status] || ctx.status || 'جدید';
  const baseReplacements: Record<string, string> = {
    '{accountName}': ctx.accountName || '',
    '{name}': ctx.accountName || '',
    '{accountPhone}': ctx.accountPhone || '',
    '{phone}': ctx.accountPhone || '',
    '{formTitle}': ctx.formTitle || '',
    '{trackingCode}': ctx.trackingCode || '',
    '{status}': statusText,
    '{expertMessage}': ctx.expertMessage || ctx.note || '',
    '{note}': ctx.note || ctx.expertMessage || '',
    '{instName}': ctx.instName || 'مؤسسه خیریه',
    '{date}': new Date().toLocaleDateString('fa-IR'),
    '{time}': new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
  };

  for (const [key, val] of Object.entries(baseReplacements)) {
    msg = msg.split(key).join(val);
  }

  // Replace dynamic form field placeholders like {field:cf_1234}
  for (const item of ctx.submittedData || []) {
    if (!item?.id) continue;
    const token = `{field:${item.id}}`;
    if (msg.includes(token)) {
      msg = msg.split(token).join(String(item.value ?? ''));
    }
  }
  // Strip any unresolved {field:...} placeholders cleanly
  msg = msg.replace(/\{field:[^}]+\}/g, '');
  return msg;
}

async function fireCustomFormSmsRules(params: {
  form: any;
  submission: any;
  beneficiary?: { id: string; fullName: string; phone: string } | null;
  submittedData: any[];
  events: FormSmsEventType[];
}): Promise<number> {
  let dispatched = 0;
  try {
    const smsConfig = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    if (!smsConfig || !smsConfig.isEnabled) {
      return 0;
    }
    const rules = parseCustomFormSmsRules(params.form?.smsRules);
    if (rules.length === 0) return 0;

    const appConf = await prisma.appConfig.findUnique({ where: { id: 1 } });
    const instName = appConf?.instName || 'مؤسسه خیریه';

    for (const rule of rules) {
      if (!rule.isActive) continue;
      if (!params.events.includes(rule.eventType)) continue;
      if (
        rule.eventType === 'FORM_STATUS_CHANGED' &&
        rule.triggerStatus &&
        rule.triggerStatus !== 'ALL' &&
        rule.triggerStatus !== params.submission.status
      ) {
        continue;
      }

      const recipientSet = new Set<string>();

      // 1. Account mobile of logged-in beneficiary
      if (rule.useAccountPhone && params.beneficiary?.phone) {
        const p = normalizeIranMobile(params.beneficiary.phone);
        if (isValidIranMobile(p)) recipientSet.add(p);
      }

      // 2. Mobile number(s) entered inside selected form fields (e.g. third-party submissions)
      if (rule.useFormPhoneFields) {
        const selectedIds = Array.isArray(rule.formPhoneFieldIds) ? rule.formPhoneFieldIds : [];
        for (const item of params.submittedData || []) {
          const matchesId = selectedIds.length > 0 ? selectedIds.includes(String(item.id)) : item.type === 'phone';
          if (matchesId && item.value) {
            for (const p of extractIranMobilesFromText(String(item.value))) {
              recipientSet.add(p);
            }
          }
        }
      }

      // 3. Admins / institution phone
      if (rule.useAdmins && appConf?.phone) {
        for (const p of extractIranMobilesFromText(appConf.phone)) {
          recipientSet.add(p);
        }
      }

      // 4. Custom numbers
      if (rule.customNumbers) {
        for (const p of extractIranMobilesFromText(rule.customNumbers)) {
          recipientSet.add(p);
        }
      }

      const recipients = Array.from(recipientSet);
      if (recipients.length === 0) continue;

      const placeholderCtx = {
        formTitle: params.form.title,
        trackingCode: params.submission.trackingCode,
        status: params.submission.status,
        expertMessage: params.submission.expertMessage,
        note: params.submission.note,
        instName,
        accountName: params.beneficiary?.fullName || '',
        accountPhone: params.beneficiary?.phone || '',
        submittedData: params.submittedData,
      };

      const rawMsg = resolveFormSmsPlaceholders(rule.messageBody, placeholderCtx);
      const isOtpPattern = rule.templateType === 'OTP' && Boolean(rule.templateName?.trim());
      const finalMsg = isOtpPattern ? rawMsg : appendSmsCancellationFooter(rawMsg);

      const param1 = rule.templateParam1 ? resolveFormSmsPlaceholders(rule.templateParam1, placeholderCtx) : undefined;
      const param2 = rule.templateParam2 ? resolveFormSmsPlaceholders(rule.templateParam2, placeholderCtx) : undefined;
      const param3 = rule.templateParam3 ? resolveFormSmsPlaceholders(rule.templateParam3, placeholderCtx) : undefined;

      for (const phone of recipients) {
        let sendRes: { success: boolean; messageId?: string; cost?: number; error?: string };
        if (!smsConfig.apiKey || smsConfig.apiKey.trim() === '' || smsConfig.apiKey === 'DEMO_KEY') {
          sendRes = {
            success: true,
            messageId: 'SIMULATED-' + Math.floor(100000 + Math.random() * 900000),
          };
        } else {
          sendRes = await smsService.sendGhasedak(
            smsConfig.apiKey,
            smsConfig.senderLine,
            phone,
            finalMsg,
            {
              templateType: rule.templateType,
              templateName: rule.templateName,
              param1,
              param2,
              param3,
            }
          );
        }

        await prisma.smsLog.create({
          data: {
            ruleTitle: `[${params.form.title}] ${rule.title}`,
            eventType: rule.eventType,
            receptor: phone,
            message: finalMsg,
            status: sendRes.success ? (smsConfig.apiKey ? 'SUCCESS' : 'SIMULATED') : 'FAILED',
            providerMsgId: sendRes.messageId || null,
            cost: sendRes.cost || null,
            errorDetails: sendRes.error || null,
          },
        });
        if (sendRes.success) dispatched++;
      }
    }
  } catch (err) {
    console.error('Error firing custom form SMS rules:', err);
  }
  return dispatched;
}

function sanitizeFormSlug(rawSlug: string): string {
  const cleaned = normalizeDigits(String(rawSlug || ''))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_]/g, '')
    .replace(/^-+|-+$/g, '');
  return cleaned || `form-${Date.now().toString(36)}`;
}

async function ensureDefaultEntities() {
  try {
    const count = await prisma.entityDefinition.count();
    if (count === 0) {
      await prisma.entityDefinition.create({
        data: {
          name: 'فرد تحت تکفل',
          singularLabel: 'فرد تحت تکفل',
          description: 'مشخصات هر یک از افراد تحت تکفل خانوار شامل جنسیت، سن و میزان تحصیلات',
          fields: JSON.stringify([
            {
              id: 'ef_gender',
              label: 'جنسیت',
              type: 'select',
              required: true,
              options: ['زن', 'مرد'],
            },
            {
              id: 'ef_age',
              label: 'سن (سال)',
              type: 'number',
              placeholder: 'مثال: ۱۲',
              required: true,
            },
            {
              id: 'ef_education',
              label: 'میزان تحصیلات',
              type: 'select',
              required: true,
              options: [
                'خردسال / پیش‌دبستانی',
                'بی‌سواد',
                'ابتدایی',
                'متوسطه اول (راهنمایی)',
                'متوسطه دوم / دبیرستان',
                'دیپلم',
                'کاردانی / دانشجو',
                'کارشناسی و بالاتر',
              ],
            },
          ]),
          catalogItems: JSON.stringify([]),
        },
      });
    }
  } catch (err) {
    console.error('Error seeding default entity:', err);
  }
}

// Entities CRUD
app.get('/api/entities', async (_req, res) => {
  try {
    const list = await prisma.entityDefinition.findMany({ orderBy: { createdAt: 'asc' } });
    res.json(list.map(formatEntityRecord));
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت لیست موجودیت‌ها', details: String(error) });
  }
});

app.post('/api/entities', requireAuth, requirePerm('manageEntities', 'manageForms'), async (req, res) => {
  try {
    const { name, singularLabel, description, fields, catalogItems } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'نام موجودیت الزامی است.' });
    }
    const created = await prisma.entityDefinition.create({
      data: {
        name: String(name).trim(),
        singularLabel: String(singularLabel || name).trim(),
        description: String(description || '').trim(),
        fields: JSON.stringify(Array.isArray(fields) ? fields : []),
        catalogItems: JSON.stringify(
          Array.isArray(catalogItems)
            ? catalogItems.map((i: any) => String(i).trim()).filter(Boolean)
            : []
        ),
      },
    });
    res.json(formatEntityRecord(created));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ایجاد موجودیت', details: String(error) });
  }
});

app.put('/api/entities/:id', requireAuth, requirePerm('manageEntities', 'manageForms'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, singularLabel, description, fields, catalogItems } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = String(name).trim();
    if (singularLabel !== undefined) data.singularLabel = String(singularLabel).trim();
    if (description !== undefined) data.description = String(description).trim();
    if (fields !== undefined) data.fields = JSON.stringify(Array.isArray(fields) ? fields : []);
    if (catalogItems !== undefined) {
      data.catalogItems = JSON.stringify(
        Array.isArray(catalogItems)
          ? catalogItems.map((i: any) => String(i).trim()).filter(Boolean)
          : []
      );
    }
    const updated = await prisma.entityDefinition.update({
      where: { id },
      data,
    });
    res.json(formatEntityRecord(updated));
  } catch (error) {
    res.status(500).json({ error: 'خطا در به‌روزرسانی موجودیت', details: String(error) });
  }
});

app.delete('/api/entities/:id', requireAuth, requirePerm('manageEntities', 'manageForms'), async (req, res) => {
  try {
    await prisma.entityDefinition.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در حذف موجودیت', details: String(error) });
  }
});

// Custom Forms CRUD & Public Submission
app.get(
  '/api/forms',
  requireAuth,
  requirePerm(
    'viewForms',
    'manageForms',
    'viewInbox',
    'decideInbox',
    'editInspectionStatus',
    'editProposedBudget',
    'manageUsers',
    'viewProg',
    'createProg',
    'decideProg',
    'submitProgramReport'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const forms = await prisma.customForm.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { submissions: true } } },
      });
      const isPickerMode =
        req.query.for === 'picker' &&
        (userHasPerm(req.authUser, 'manageUsers') ||
          userHasPerm(req.authUser, 'manageForms') ||
          userHasPerm(req.authUser, 'createProg') ||
          userHasPerm(req.authUser, 'decideProg'));
      const permsObj = (req.authUser?.perms || {}) as Record<string, any>;
      const shouldFilterByFormAccess =
        !isPickerMode &&
        req.authUser?.username !== 'admin' &&
        permsObj.formAccessScope === 'SELECTED' &&
        !userHasPerm(req.authUser, 'manageForms');
      const filtered = shouldFilterByFormAccess
        ? forms.filter((f) => userCanAccessForm(req.authUser, f.id))
        : forms;
      res.json(filtered.map(formatCustomFormRecord));
    } catch (error) {
      res.status(500).json({ error: 'خطا در دریافت لیست فرم‌ها', details: String(error) });
    }
  }
);

app.get('/api/forms/public/:slug', async (req, res) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const form = await prisma.customForm.findUnique({ where: { slug } });
    if (!form) {
      return res.status(404).json({ error: 'فرم مورد نظر یافت نشد.' });
    }
    if (!form.isActive) {
      return res.status(403).json({ error: 'این فرم در حال حاضر توسط مدیریت غیرفعال شده است.' });
    }
    res.json(formatCustomFormRecord(form));
  } catch (error) {
    res.status(500).json({ error: 'خطا در بارگذاری فرم', details: String(error) });
  }
});

app.post('/api/forms', requireAuth, requirePerm('manageForms'), async (req, res) => {
  try {
    const {
      title,
      slug,
      description,
      heroBadge,
      theme,
      submitButtonText,
      successMessage,
      isActive,
      showTracking,
      showInBeneficiaryPortal,
      maxFileSizeMB,
      inspectionOptions,
      smsRules,
      fields,
      printConfig,
      managementAlertConfig,
    } = req.body;
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'عنوان فرم الزامی است.' });
    }
    let cleanSlug = sanitizeFormSlug(slug || '');
    const exists = await prisma.customForm.findUnique({ where: { slug: cleanSlug } });
    if (exists) {
      if (slug && String(slug).trim()) {
        return res.status(400).json({ error: 'این شناسه لینک (Slug) قبلاً برای فرم دیگری استفاده شده است.' });
      }
      cleanSlug = `${cleanSlug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const safeMaxMb =
      typeof maxFileSizeMB === 'number' && maxFileSizeMB > 0
        ? Math.min(25, Math.max(1, Math.round(maxFileSizeMB)))
        : 5;

    const cleanTitle = String(title).trim();
    const normalizedPrintConfig = parseFormPrintConfig(
      printConfig,
      `حواله رسمی و برگ مشخصات ${cleanTitle}`
    );
    const normalizedManagementAlertConfig = parseFormManagementAlertConfig(
      managementAlertConfig,
      cleanTitle
    );

    const created = await prisma.customForm.create({
      data: {
        slug: cleanSlug,
        title: cleanTitle,
        description: String(description || '').trim(),
        heroBadge: String(heroBadge ?? 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ').trim(),
        theme: String(theme || 'emerald'),
        submitButtonText: String(submitButtonText || 'ثبت نهایی اطلاعات').trim(),
        successMessage: String(successMessage || 'اطلاعات شما با موفقیت در سیستم ثبت گردید.').trim(),
        isActive: isActive !== false,
        showTracking: showTracking !== false,
        showInBeneficiaryPortal: Boolean(showInBeneficiaryPortal),
        maxFileSizeMB: safeMaxMb,
        inspectionOptions: JSON.stringify(parseInspectionOptionsList(inspectionOptions)),
        smsRules: JSON.stringify(normalizeFormSmsRules(smsRules)),
        fields: JSON.stringify(Array.isArray(fields) ? fields : []),
        printConfig: JSON.stringify(normalizedPrintConfig),
        managementAlertConfig: JSON.stringify(normalizedManagementAlertConfig),
      },
      include: { _count: { select: { submissions: true } } },
    });
    res.json(formatCustomFormRecord(created));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ایجاد فرم جدید', details: String(error) });
  }
});

app.put('/api/forms/:id', requireAuth, requirePerm('manageForms'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      slug,
      description,
      heroBadge,
      theme,
      submitButtonText,
      successMessage,
      isActive,
      showTracking,
      showInBeneficiaryPortal,
      maxFileSizeMB,
      inspectionOptions,
      smsRules,
      fields,
      printConfig,
      managementAlertConfig,
    } = req.body;

    const data: any = {};
    if (title !== undefined) data.title = String(title).trim();
    if (description !== undefined) data.description = String(description).trim();
    if (heroBadge !== undefined) data.heroBadge = String(heroBadge).trim();
    if (theme !== undefined) data.theme = String(theme);
    if (submitButtonText !== undefined) data.submitButtonText = String(submitButtonText).trim();
    if (successMessage !== undefined) data.successMessage = String(successMessage).trim();
    if (isActive !== undefined) data.isActive = Boolean(isActive);
    if (showTracking !== undefined) data.showTracking = Boolean(showTracking);
    if (showInBeneficiaryPortal !== undefined) {
      data.showInBeneficiaryPortal = Boolean(showInBeneficiaryPortal);
    }
    if (maxFileSizeMB !== undefined) {
      const parsedMb = Number(maxFileSizeMB);
      data.maxFileSizeMB =
        !Number.isNaN(parsedMb) && parsedMb > 0 ? Math.min(25, Math.max(1, Math.round(parsedMb))) : 5;
    }
    if (inspectionOptions !== undefined) {
      data.inspectionOptions = JSON.stringify(parseInspectionOptionsList(inspectionOptions));
    }
    if (smsRules !== undefined) {
      data.smsRules = JSON.stringify(normalizeFormSmsRules(smsRules));
    }
    if (fields !== undefined) data.fields = JSON.stringify(Array.isArray(fields) ? fields : []);
    if (printConfig !== undefined) {
      data.printConfig = JSON.stringify(
        parseFormPrintConfig(
          printConfig,
          data.title ? `حواله رسمی و برگ مشخصات ${data.title}` : 'حواله رسمی و برگ مشخصات پرونده'
        )
      );
    }
    if (managementAlertConfig !== undefined) {
      data.managementAlertConfig = JSON.stringify(
        parseFormManagementAlertConfig(managementAlertConfig, data.title || '')
      );
    }

    if (slug !== undefined && String(slug).trim()) {
      const cleanSlug = sanitizeFormSlug(String(slug));
      const conflict = await prisma.customForm.findUnique({ where: { slug: cleanSlug } });
      if (conflict && conflict.id !== id) {
        return res.status(400).json({ error: 'این شناسه لینک (Slug) قبلاً استفاده شده است.' });
      }
      data.slug = cleanSlug;
    }

    const updated = await prisma.customForm.update({
      where: { id },
      data,
      include: { _count: { select: { submissions: true } } },
    });
    res.json(formatCustomFormRecord(updated));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ویرایش فرم', details: String(error) });
  }
});

app.delete('/api/forms/:id', requireAuth, requirePerm('manageForms'), async (req, res) => {
  try {
    await prisma.customForm.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در حذف فرم', details: String(error) });
  }
});

app.post('/api/forms/public/:slug/submit', async (req, res) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const form = await prisma.customForm.findUnique({ where: { slug } });
    if (!form) {
      return res.status(404).json({ error: 'فرم مورد نظر یافت نشد.' });
    }
    if (!form.isActive) {
      return res.status(403).json({ error: 'امکان ثبت پاسخ برای این فرم غیرفعال است.' });
    }

    const submittedData = Array.isArray(req.body?.data) ? req.body.data : [];
    const shamsiYear = new Date().getFullYear() - 621;
    const count = await prisma.customFormSubmission.count();
    const trackingCode = `FRM-${shamsiYear}-${1001 + count + Math.floor(Math.random() * 90)}`;

    const created = await prisma.customFormSubmission.create({
      data: {
        trackingCode,
        formId: form.id,
        data: JSON.stringify(submittedData),
        status: 'NEW',
        inspectionStatus: getDefaultInspectionStatus(form.inspectionOptions),
      },
    });

    fireCustomFormSmsRules({
      form,
      submission: created,
      beneficiary: null,
      submittedData,
      events: ['FORM_SUBMITTED'],
    }).catch((err) => console.error('Public form SMS trigger error:', err));

    res.json({
      id: created.id,
      trackingCode: created.trackingCode,
      formId: created.formId,
      data: submittedData,
      status: created.status,
      createdAt: created.createdAt,
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در ثبت اطلاعات فرم', details: String(error) });
  }
});

app.get('/api/forms/public/:slug/track/:code', async (req, res) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const code = normalizeDigits(String(req.params.code || '')).trim();
    const form = await prisma.customForm.findUnique({ where: { slug } });
    if (!form) {
      return res.status(404).json({ error: 'فرم مورد نظر یافت نشد.' });
    }
    const sub = await prisma.customFormSubmission.findFirst({
      where: {
        formId: form.id,
        trackingCode: code,
      },
      select: {
        trackingCode: true,
        status: true,
        note: true,
        expertMessage: true,
        expertMessageAt: true,
        expertMessageBy: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!sub) {
      return res.status(404).json({ error: 'رکوردی با این کد پیگیری در این فرم یافت نشد.' });
    }
    res.json(sub);
  } catch (error) {
    res.status(500).json({ error: 'خطا در پیگیری فرم', details: String(error) });
  }
});

app.get(
  '/api/forms/:id/submissions',
  requireAuth,
  requirePerm('viewForms', 'manageForms', 'viewInbox', 'decideInbox', 'editInspectionStatus', 'editProposedBudget', 'viewProg', 'createProg', 'submitProgramReport'),
  async (req: AuthenticatedRequest, res) => {
    try {
      if (!userCanAccessForm(req.authUser, req.params.id)) {
        return res.status(403).json({ error: 'شما مجوز مشاهده فهرست متقاضیان این فرم را ندارید.' });
      }
      const subs = await prisma.customFormSubmission.findMany({
        where: { formId: req.params.id },
        include: { beneficiary: true },
        orderBy: { id: 'desc' },
      });
      res.json(subs.map(formatCustomFormSubmissionRecord));
    } catch (error) {
      res.status(500).json({ error: 'خطا در دریافت پاسخ‌های فرم', details: String(error) });
    }
  }
);

function renderApprovedSmsTemplate(
  body: string,
  vars: {
    name?: string | null;
    trackingCode?: string | null;
    formTitle?: string | null;
    programTitle?: string | null;
    status?: string | null;
    instName?: string | null;
  }
): string {
  return String(body || '')
    .replace(/\{name\}/g, vars.name?.trim() || 'مددجوی گرامی')
    .replace(/\{trackingCode\}/g, vars.trackingCode?.trim() || '---')
    .replace(/\{formTitle\}/g, vars.formTitle?.trim() || 'فرم پرونده')
    .replace(/\{programTitle\}/g, vars.programTitle?.trim() || vars.formTitle?.trim() || 'پروژه')
    .replace(/\{status\}/g, vars.status?.trim() || 'ثبت‌شده')
    .replace(/\{instName\}/g, vars.instName?.trim() || 'مؤسسه خیریه');
}

async function resolveApprovedSmsText(
  smsTemplateId: any,
  vars: {
    name?: string | null;
    trackingCode?: string | null;
    formTitle?: string | null;
    programTitle?: string | null;
    status?: string | null;
  }
): Promise<{ error?: string; text?: string; templateTitle?: string }> {
  const numericId = Number(smsTemplateId);
  if (!numericId || Number.isNaN(numericId)) {
    return {
      error:
        'ارسال پیامک با متن دلخواه مجاز نیست؛ لطفاً یکی از متن‌های مجاز ثبت‌شده توسط ادمین را انتخاب کنید.',
    };
  }
  const tpl = await prisma.smsTemplate.findUnique({ where: { id: numericId } });
  if (!tpl || !tpl.isActive) {
    return {
      error: 'متن پیامک انتخاب‌شده در بانک متن‌های مجاز یافت نشد یا توسط ادمین غیرفعال شده است.',
    };
  }
  const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
  const rendered = renderApprovedSmsTemplate(tpl.body, {
    ...vars,
    instName: appCfg?.instName || 'مؤسسه خیریه',
  });
  return {
    text: appendSmsCancellationFooter(rendered),
    templateTitle: tpl.title,
  };
}

async function dispatchBeneficiaryNotification(params: {
  beneficiaryId?: string | null;
  phone?: string | null;
  beneficiaryName?: string | null;
  title: string;
  message: string;
  type?: string;
  formId?: string | null;
  formTitle?: string | null;
  trackingCode?: string | null;
  portalId?: string | null;
  programId?: number | null;
  portalSlug?: string | null;
  senderName?: string | null;
  sendInApp?: boolean;
  sendSms?: boolean;
  smsTemplateId?: number | null;
  resolvedSmsText?: string | null;
  resolvedSmsTemplateTitle?: string | null;
  sendPush?: boolean;
}) {
  const cleanMsg = String(params.message || '').trim();
  const cleanTitle = String(params.title || 'پیام جدید از واحد مددکاری').trim();
  let resolvedBeneficiaryId: string | null = params.beneficiaryId || null;
  let resolvedPhone: string | null = normalizeIranMobile(String(params.phone || '')) || null;
  let resolvedName: string | null = params.beneficiaryName || null;

  if (!resolvedPhone && resolvedBeneficiaryId) {
    const acc = await prisma.beneficiaryAccount.findUnique({ where: { id: resolvedBeneficiaryId } });
    if (acc?.phone) resolvedPhone = normalizeIranMobile(acc.phone) || acc.phone;
    if (acc?.fullName && !resolvedName) resolvedName = acc.fullName;
  } else if (!resolvedBeneficiaryId && resolvedPhone) {
    const acc = await prisma.beneficiaryAccount.findFirst({
      where: { OR: [{ phone: resolvedPhone }, { phone: String(params.phone || '').trim() }] },
    });
    if (acc) {
      resolvedBeneficiaryId = acc.id;
      if (!resolvedName && acc.fullName) resolvedName = acc.fullName;
    }
  }

  const smsResult: { attempted: boolean; sent: boolean; receptor?: string; error?: string } = {
    attempted: Boolean(params.sendSms),
    sent: false,
    receptor: resolvedPhone || undefined,
  };

  let smsTextToSend = params.resolvedSmsText || null;
  let smsTplTitle = params.resolvedSmsTemplateTitle || cleanTitle;

  if (params.sendSms) {
    if (!smsTextToSend) {
      const resolved = await resolveApprovedSmsText(params.smsTemplateId, {
        name: resolvedName,
        trackingCode: params.trackingCode,
        formTitle: params.formTitle,
      });
      if (resolved.error || !resolved.text) {
        smsResult.error = resolved.error || 'متن پیامک مجاز انتخاب نشده است.';
      } else {
        smsTextToSend = resolved.text;
        smsTplTitle = resolved.templateTitle || cleanTitle;
      }
    }

    if (!smsResult.error) {
      if (!resolvedPhone) {
        smsResult.error = 'شماره موبایل معتبری برای این مددجو یافت نشد.';
      } else {
        const smsCfg = await prisma.smsConfig.findUnique({ where: { id: 1 } });
        if (!smsCfg || !smsCfg.isEnabled) {
          smsResult.error = 'سرویس پیامک در تنظیمات غیرفعال است.';
        } else if (!smsCfg.apiKey || smsCfg.apiKey === 'DEMO_KEY') {
          smsResult.error = 'توکن پنل پیامک (قاصدک) تنظیم نشده است.';
        } else {
          const res = await smsService.sendGhasedak(
            smsCfg.apiKey,
            smsCfg.senderLine,
            resolvedPhone,
            smsTextToSend!
          );
          smsResult.sent = res.success;
          if (!res.success) smsResult.error = res.error || 'خطا در ارسال پیامک';

          await prisma.smsLog
            .create({
              data: {
                ruleTitle: `قالب مجاز: ${smsTplTitle}`,
                eventType: 'EXPERT_DIRECT_MESSAGE',
                receptor: resolvedPhone,
                message: smsTextToSend!,
                status: res.success ? 'SUCCESS' : 'FAILED',
                providerMsgId: res.messageId || null,
                cost: res.cost ?? null,
                errorDetails: res.error || null,
              },
            })
            .catch(() => undefined);
        }
      }
    }
  }

  const effectiveInAppPushMsg = cleanMsg || (smsTextToSend ? smsTextToSend.replace(/\nلغو 11\s*$/, '').trim() : '');

  const pushResult: { attempted: boolean; sentCount: number; failedCount: number; error?: string } = {
    attempted: Boolean(params.sendPush),
    sentCount: 0,
    failedCount: 0,
  };

  if (params.sendPush) {
    if (!resolvedBeneficiaryId && !resolvedPhone) {
      pushResult.error = 'شناسه یا شماره موبایل مددجو برای ارسال پوش نوتیفیکیشن مشخص نیست.';
    } else {
      const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
      const portalUrl = params.portalSlug
        ? `/p/${params.portalSlug}`
        : `/${appCfg?.beneficiaryLoginSlug || 'beneficiary'}`;
      const res = await pushService.sendBeneficiaryNotification({
        title: cleanTitle,
        body: effectiveInAppPushMsg || cleanTitle,
        url: portalUrl,
        beneficiaryId: resolvedBeneficiaryId,
        phone: resolvedPhone,
      });
      pushResult.sentCount = res.sentCount;
      pushResult.failedCount = res.failedCount;
      if (res.sentCount === 0 && res.failedCount === 0) {
        pushResult.error = 'این کاربر هنوز پوش نوتیفیکیشن را در پروفایل خود فعال نکرده است.';
      }
    }
  }

  const inAppResult: { attempted: boolean; created: boolean; notificationId?: number } = {
    attempted: params.sendInApp !== false,
    created: false,
  };

  if (params.sendInApp !== false && effectiveInAppPushMsg) {
    const createdNotif = await prisma.beneficiaryNotification.create({
      data: {
        beneficiaryId: resolvedBeneficiaryId,
        phone: resolvedPhone,
        title: cleanTitle,
        message: effectiveInAppPushMsg,
        type: params.type || 'EXPERT_MESSAGE',
        formId: params.formId || null,
        formTitle: params.formTitle || null,
        trackingCode: params.trackingCode || null,
        portalId: params.portalId || null,
        programId: typeof params.programId === 'number' ? params.programId : null,
        senderName: params.senderName || 'کارشناس مددکاری',
        isRead: false,
        sentSms: smsResult.sent,
        sentPush: pushResult.sentCount > 0,
      },
    });
    inAppResult.created = true;
    inAppResult.notificationId = createdNotif.id;
  }

  return {
    inApp: inAppResult,
    sms: smsResult,
    push: pushResult,
  };
}

async function fireProjectNotificationRules(params: {
  programId: number;
  submission: any;
  form: any;
  beneficiary: any;
  submittedData: any[];
  eventType: ProjectRuleEvent;
}) {
  try {
    const program = await prisma.program.findUnique({ where: { id: params.programId } });
    if (!program) return;
    const rules = parseProjectNotificationRules(program.notificationRules).filter(
      (r) => r.isActive && r.eventType === params.eventType
    );
    if (rules.length === 0) return;

    const portal = program.loginPortalId
      ? await prisma.loginPortal.findUnique({ where: { id: program.loginPortalId } })
      : null;

    const evaluatable = {
      id: params.submission.id,
      formId: params.submission.formId,
      trackingCode: params.submission.trackingCode,
      status: params.submission.status,
      note: params.submission.note,
      expertMessage: params.submission.expertMessage,
      beneficiary: params.beneficiary,
      data: params.submittedData,
    };

    const nameField = params.submittedData.find(
      (f: any) => /نام|متقاضی|شرکت‌کننده|نام خانوادگی/i.test(String(f?.label || '')) && String(f?.value || '').trim()
    );
    const phoneField = params.submittedData.find(
      (f: any) =>
        (f?.type === 'phone' || /موبایل|تلفن|همراه/i.test(String(f?.label || ''))) &&
        normalizeIranMobile(String(f?.value || ''))
    );
    const resolvedName =
      params.beneficiary?.fullName || (nameField ? String(nameField.value).trim() : null);
    const resolvedPhone =
      params.beneficiary?.phone || (phoneField ? String(phoneField.value).trim() : null);

    for (const rule of rules) {
      const matches = evaluateParticipantConditions(evaluatable, rule.conditions, rule.conditionLogic);
      if (!matches) continue;

      let resolvedSmsText: string | null = null;
      let resolvedSmsTemplateTitle: string | null = null;
      if (rule.sendSms && rule.smsTemplateId) {
        const tplRes = await resolveApprovedSmsText(rule.smsTemplateId, {
          name: resolvedName,
          trackingCode: params.submission.trackingCode,
          formTitle: params.form?.title || program.title,
          programTitle: program.title,
          status: CUSTOM_FORM_STATUS_LABELS[params.submission.status] || params.submission.status,
        });
        if (tplRes.text) {
          resolvedSmsText = tplRes.text;
          resolvedSmsTemplateTitle = tplRes.templateTitle || rule.title;
        }
      }

      const notifTitle = rule.notificationTitle?.trim() || rule.title || `اطلاع‌رسانی پروژه «${program.title}»`;
      const notifBody = renderApprovedSmsTemplate(rule.notificationMessage || '', {
        name: resolvedName,
        trackingCode: params.submission.trackingCode,
        formTitle: params.form?.title || program.title,
        programTitle: program.title,
        status: CUSTOM_FORM_STATUS_LABELS[params.submission.status] || params.submission.status,
      });

      await dispatchBeneficiaryNotification({
        beneficiaryId: params.submission.beneficiaryId || params.beneficiary?.id || null,
        phone: resolvedPhone,
        beneficiaryName: resolvedName,
        title: notifTitle,
        message: notifBody,
        type: 'PROJECT_RULE',
        formId: params.submission.formId,
        formTitle: params.form?.title || program.title,
        trackingCode: params.submission.trackingCode,
        portalId: params.submission.portalId || program.loginPortalId || null,
        programId: program.id,
        portalSlug: portal?.slug || null,
        senderName: `سامانه هوشمند (${program.title})`,
        sendInApp: Boolean(rule.sendInApp),
        sendSms: Boolean(rule.sendSms && resolvedSmsText),
        smsTemplateId: rule.smsTemplateId || null,
        resolvedSmsText,
        resolvedSmsTemplateTitle,
        sendPush: Boolean(rule.sendPush),
      });
    }
  } catch (err) {
    console.error('[ProjectNotificationRules] Execution error:', err);
  }
}

app.post(
  '/api/admin/beneficiary-notify',
  requireAuth,
  requirePerm(
    'sendBeneficiaryBell',
    'sendBeneficiarySms',
    'sendBeneficiaryPush',
    'decideInbox',
    'viewInbox',
    'editInspectionStatus',
    'editProposedBudget'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const {
        requestId,
        beneficiaryId,
        beneficiaryName,
        phone,
        title,
        message,
        formId,
        formTitle,
        trackingCode,
        sendInApp = true,
        sendSms = false,
        smsTemplateId,
        sendPush = false,
        alsoSaveNote = false,
        nextRequestStatus,
      } = req.body || {};

      // Enforce per-form scoping when notifying from a specific form or public request
      if (requestId && !userCanAccessForm(req.authUser, 'PUBLIC')) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست فرم درخواست عمومی را ندارید.' });
      }
      if (formId && !userCanAccessForm(req.authUser, String(formId))) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست این فرم را ندارید.' });
      }

      // Enforce granular channel permissions
      if (sendInApp && !userHasPerm(req.authUser, 'sendBeneficiaryBell')) {
        return res.status(403).json({ error: 'شما مجوز ارسال اعلان در زنگوله پروفایل مددجو را ندارید.' });
      }
      if (sendSms && !userHasPerm(req.authUser, 'sendBeneficiarySms')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پیامک به مددجو را ندارید.' });
      }
      if (sendPush && !userHasPerm(req.authUser, 'sendBeneficiaryPush')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پوش نوتیفیکیشن به مددجو را ندارید.' });
      }
      if ((alsoSaveNote || nextRequestStatus) && !userHasPerm(req.authUser, 'decideInbox')) {
        return res.status(403).json({ error: 'شما مجوز تغییر وضعیت پرونده متقاضی را ندارید.' });
      }

      const cleanMsg = String(message || '').trim();
      if (!cleanMsg && !sendSms) {
        return res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
      }

      let resolvedBeneficiaryId: string | null = beneficiaryId || null;
      let resolvedPhone: string | null = phone || null;
      let resolvedName: string | null = beneficiaryName || null;
      let resolvedTrackingCode: string | null = trackingCode || null;
      let resolvedFormId: string | null = formId || null;
      let resolvedFormTitle: string | null = formTitle || null;

      if (requestId) {
        const reqRecord = await prisma.beneficiaryRequest.findUnique({
          where: { id: Number(requestId) },
        });
        if (reqRecord) {
          resolvedBeneficiaryId = resolvedBeneficiaryId || reqRecord.beneficiaryId || null;
          resolvedPhone = resolvedPhone || reqRecord.phone || null;
          resolvedName = resolvedName || reqRecord.name || null;
          resolvedTrackingCode = resolvedTrackingCode || reqRecord.trackingCode;
          resolvedFormId = resolvedFormId || 'PUBLIC_REQUEST';
          resolvedFormTitle = resolvedFormTitle || 'فرم درخواست عمومی';

          if (alsoSaveNote || nextRequestStatus) {
            const updateData: any = {};
            if (alsoSaveNote && cleanMsg) updateData.note = cleanMsg;
            if (nextRequestStatus) updateData.status = String(nextRequestStatus);
            await prisma.beneficiaryRequest.update({
              where: { id: reqRecord.id },
              data: updateData,
            });
          }
        }
      }

      // Strictly enforce approved SMS templates before dispatching
      let resolvedSmsText: string | null = null;
      let resolvedSmsTemplateTitle: string | null = null;
      if (sendSms) {
        const tplRes = await resolveApprovedSmsText(smsTemplateId, {
          name: resolvedName,
          trackingCode: resolvedTrackingCode,
          formTitle: resolvedFormTitle,
        });
        if (tplRes.error || !tplRes.text) {
          return res.status(400).json({ error: tplRes.error || 'قالب پیامک مجاز انتخاب نشده است.' });
        }
        resolvedSmsText = tplRes.text;
        resolvedSmsTemplateTitle = tplRes.templateTitle || null;
      }

      const senderName = req.authUser?.name || req.authUser?.username || 'کارشناس';
      const result = await dispatchBeneficiaryNotification({
        beneficiaryId: resolvedBeneficiaryId,
        phone: resolvedPhone,
        beneficiaryName: resolvedName,
        title:
          String(title || '').trim() ||
          (resolvedFormTitle ? `پیام کارشناس درباره ${resolvedFormTitle}` : 'پیام جدید از واحد مددکاری'),
        message: cleanMsg,
        type: nextRequestStatus === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'EXPERT_MESSAGE',
        formId: resolvedFormId,
        formTitle: resolvedFormTitle,
        trackingCode: resolvedTrackingCode,
        senderName,
        sendInApp: Boolean(sendInApp),
        sendSms: Boolean(sendSms),
        smsTemplateId: smsTemplateId ? Number(smsTemplateId) : null,
        resolvedSmsText,
        resolvedSmsTemplateTitle,
        sendPush: Boolean(sendPush),
      });

      res.json({ success: true, result });
    } catch (error) {
      res.status(500).json({ error: 'خطا در ارسال اعلان به مددجو', details: String(error) });
    }
  }
);

app.patch(
  '/api/forms/submissions/:submissionId',
  requireAuth,
  requirePerm(
    'manageForms',
    'decideInbox',
    'editInspectionStatus',
    'editProposedBudget',
    'approveManagementCartable',
    'sendToManagementCartable',
    'viewManagementCartable',
    'viewInbox',
    'viewForms',
    'viewProjectParticipants',
    'createProg',
    'decideProg',
    'sendBeneficiaryBell',
    'sendBeneficiarySms',
    'sendBeneficiaryPush'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = parseInt(req.params.submissionId);
      const {
        status,
        note,
        inspectionStatus,
        proposedBudget,
        proposedBudgetNote,
        paymentType,
        approvedAmount,
        approvedDate,
        approvedBy,
        sentToManagement,
        managementNote,
        expertMessage,
        sendSms,
        sendInApp,
        sendDirectSms,
        smsTemplateId,
        sendPush,
      } = req.body;

      const existing = await prisma.customFormSubmission.findUnique({
        where: { id },
        include: { form: true, beneficiary: true },
      });
      if (!existing) {
        return res.status(404).json({ error: 'رکورد مورد نظر یافت نشد.' });
      }

      const hasProjectAccess =
        existing.programId != null &&
        (userHasPerm(req.authUser, 'viewProjectParticipants') ||
          userHasPerm(req.authUser, 'createProg') ||
          userHasPerm(req.authUser, 'decideProg'));

      const hasCartableAccess =
        userHasPerm(req.authUser, 'viewManagementCartable') ||
        userHasPerm(req.authUser, 'approveManagementCartable');

      if (!userCanAccessForm(req.authUser, existing.formId) && !hasProjectAccess && !hasCartableAccess) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست این فرم را ندارید.' });
      }

      const canDecideForm =
        userHasPerm(req.authUser, 'decideInbox') ||
        userHasPerm(req.authUser, 'manageForms') ||
        (existing.programId != null &&
          (userHasPerm(req.authUser, 'createProg') || userHasPerm(req.authUser, 'decideProg')));

      const canApproveAmount =
        canDecideForm || userHasPerm(req.authUser, 'approveManagementCartable');

      if ((status !== undefined || note !== undefined) && !canDecideForm && !userHasPerm(req.authUser, 'approveManagementCartable')) {
        return res.status(403).json({ error: 'شما مجوز تغییر وضعیت یا یادداشت این پرونده را ندارید.' });
      }
      if (
        (approvedAmount !== undefined || approvedDate !== undefined || approvedBy !== undefined) &&
        !canApproveAmount
      ) {
        return res.status(403).json({ error: 'شما مجوز تصویب و تعیین مبلغ مصوب را ندارید.' });
      }
      if (
        inspectionStatus !== undefined &&
        !userHasPerm(req.authUser, 'editInspectionStatus') &&
        !canDecideForm
      ) {
        return res.status(403).json({ error: 'شما مجوز ثبت یا تغییر وضعیت بازرسی میدانی را ندارید.' });
      }
      if (
        (proposedBudget !== undefined || proposedBudgetNote !== undefined || paymentType !== undefined) &&
        !userHasPerm(req.authUser, 'editProposedBudget') &&
        !canDecideForm
      ) {
        return res.status(403).json({ error: 'شما مجوز ثبت یا ویرایش بودجه پیشنهادی، نوع پرداخت و توضیحات آن را ندارید.' });
      }
      if (
        (sentToManagement !== undefined || managementNote !== undefined) &&
        !userHasPerm(req.authUser, 'sendToManagementCartable') &&
        !userHasPerm(req.authUser, 'viewManagementCartable') &&
        !canApproveAmount
      ) {
        return res.status(403).json({ error: 'شما مجوز ارسال به کارتابل مدیریت را ندارید.' });
      }
      if (sendInApp === true && !userHasPerm(req.authUser, 'sendBeneficiaryBell')) {
        return res.status(403).json({ error: 'شما مجوز ارسال اعلان در زنگوله پروفایل مددجو را ندارید.' });
      }
      if (sendDirectSms === true && !userHasPerm(req.authUser, 'sendBeneficiarySms')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پیامک به مددجو را ندارید.' });
      }
      if (sendPush === true && !userHasPerm(req.authUser, 'sendBeneficiaryPush')) {
        return res.status(403).json({ error: 'شما مجوز ارسال پوش نوتیفیکیشن به مددجو را ندارید.' });
      }

      const submittedDataPre = safeJsonParseArray(existing.data);
      const nameFromFields = submittedDataPre.find(
        (f: any) => /نام|متقاضی|نام خانوادگی/i.test(String(f?.label || '')) && String(f?.value || '').trim()
      );
      const resolvedName =
        existing.beneficiary?.fullName ||
        (nameFromFields ? String(nameFromFields.value).trim() : null);

      // Strictly validate approved SMS template if direct SMS is requested
      let resolvedSmsText: string | null = null;
      let resolvedSmsTemplateTitle: string | null = null;
      if (sendDirectSms === true) {
        const tplRes = await resolveApprovedSmsText(smsTemplateId, {
          name: resolvedName,
          trackingCode: existing.trackingCode,
          formTitle: existing.form.title,
        });
        if (tplRes.error || !tplRes.text) {
          return res.status(400).json({ error: tplRes.error || 'قالب پیامک مجاز انتخاب نشده است.' });
        }
        resolvedSmsText = tplRes.text;
        resolvedSmsTemplateTitle = tplRes.templateTitle || null;
      }

      const senderName = req.authUser?.name || req.authUser?.username || 'کارشناس';
      const data: any = {};
      if (status) data.status = String(status);
      if (note !== undefined) data.note = note;
      if (inspectionStatus !== undefined) {
        data.inspectionStatus = String(inspectionStatus || '').trim() || 'انجام نشده';
      }
      if (proposedBudget !== undefined) {
        if (proposedBudget === null || proposedBudget === '') {
          data.proposedBudget = null;
        } else {
          const parsedBudget = Number(proposedBudget);
          if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
            return res.status(400).json({ error: 'مبلغ بودجه پیشنهادی نامعتبر است.' });
          }
          data.proposedBudget = parsedBudget;
        }
      }
      if (proposedBudgetNote !== undefined) {
        data.proposedBudgetNote =
          proposedBudgetNote === null ? null : String(proposedBudgetNote).trim().slice(0, 4000) || null;
      }
      if (paymentType !== undefined) {
        const normalizedPayType = paymentType === null ? '' : String(paymentType).trim();
        if (!normalizedPayType) {
          data.paymentType = null;
        } else if (normalizedPayType === 'موردی' || normalizedPayType === 'مستمری بگیر') {
          data.paymentType = normalizedPayType;
        } else {
          return res.status(400).json({ error: 'نوع پرداخت باید یکی از گزینه‌های «موردی» یا «مستمری بگیر» باشد.' });
        }
      }
      if (approvedAmount !== undefined) {
        const parsedApproved = Number(approvedAmount);
        if (!Number.isFinite(parsedApproved) || parsedApproved < 0) {
          return res.status(400).json({ error: 'مبلغ مصوب نامعتبر است.' });
        }
        data.approvedAmount = parsedApproved;
        if (approvedDate === undefined && parsedApproved > 0) {
          data.approvedDate = getNowTehranShamsi().date;
        }
        if (approvedBy === undefined && parsedApproved > 0) {
          data.approvedBy = senderName;
        }
      }
      if (approvedDate !== undefined) data.approvedDate = approvedDate;
      if (approvedBy !== undefined) data.approvedBy = approvedBy;
      if (sentToManagement !== undefined) {
        const isSent = Boolean(sentToManagement);
        data.sentToManagement = isSent;
        if (isSent) {
          data.sentToManagementAt = new Date();
          data.sentToManagementBy = senderName;
        } else {
          data.sentToManagementAt = null;
          data.sentToManagementBy = null;
        }
      }
      if (managementNote !== undefined) {
        data.managementNote =
          managementNote === null ? null : String(managementNote).trim().slice(0, 2000) || null;
      }
      if (expertMessage !== undefined) {
        const cleanMsg = String(expertMessage || '').trim();
        data.expertMessage = cleanMsg || null;
        if (cleanMsg) {
          data.expertMessageAt = new Date();
          data.expertMessageBy = senderName;
        }
      }

      const updated = await prisma.customFormSubmission.update({
        where: { id },
        data,
        include: { form: true, beneficiary: true },
      });

      const submittedData = safeJsonParseArray(updated.data);
      const events: FormSmsEventType[] = [];
      const cleanNewExpertMsg = String(updated.expertMessage || '').trim();
      const prevExpertMsg = String(existing.expertMessage || '').trim();
      if (cleanNewExpertMsg && (cleanNewExpertMsg !== prevExpertMsg || sendSms === true)) {
        events.push('EXPERT_MESSAGE_ADDED');
      }
      if (updated.status !== existing.status) {
        events.push('FORM_STATUS_CHANGED');
      }

      let dispatchedSmsCount = 0;
      if (events.length > 0 && sendSms !== false) {
        dispatchedSmsCount = await fireCustomFormSmsRules({
          form: updated.form,
          submission: updated,
          beneficiary: updated.beneficiary,
          submittedData,
          events,
        });
      }

      // Trigger project-level automatic conditional rules on status change
      if (updated.programId && updated.status !== existing.status) {
        fireProjectNotificationRules({
          programId: updated.programId,
          submission: updated,
          form: updated.form,
          beneficiary: updated.beneficiary,
          submittedData,
          eventType: 'PARTICIPANT_STATUS_CHANGED',
        }).catch(() => undefined);
      }

      // Direct multi-channel notification (Bell In-App + Approved-Template Direct SMS + Web Push)
      let notificationResult: any = undefined;
      const shouldDispatchDirect =
        (Boolean(cleanNewExpertMsg) && (sendInApp === true || sendPush === true)) ||
        sendDirectSms === true;

      if (shouldDispatchDirect) {
        const phoneFromFields = submittedData.find(
          (f: any) =>
            (f?.type === 'phone' || /موبایل|تلفن|همراه/i.test(String(f?.label || ''))) &&
            normalizeIranMobile(String(f?.value || ''))
        );
        const targetPhone =
          updated.beneficiary?.phone ||
          (phoneFromFields ? String(phoneFromFields.value) : null);

        const linkedPortal = updated.portalId
          ? await prisma.loginPortal.findUnique({ where: { id: updated.portalId } }).catch(() => null)
          : null;

        notificationResult = await dispatchBeneficiaryNotification({
          beneficiaryId: updated.beneficiaryId || updated.beneficiary?.id || null,
          phone: targetPhone,
          beneficiaryName: resolvedName,
          title: `پیام کارشناس درباره «${updated.form.title}»`,
          message: cleanNewExpertMsg,
          type: updated.status === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'EXPERT_MESSAGE',
          formId: updated.formId,
          formTitle: updated.form.title,
          trackingCode: updated.trackingCode,
          portalId: updated.portalId || null,
          programId: updated.programId || null,
          portalSlug: linkedPortal?.slug || null,
          senderName,
          sendInApp: sendInApp === true,
          sendSms: sendDirectSms === true,
          smsTemplateId: smsTemplateId ? Number(smsTemplateId) : null,
          resolvedSmsText,
          resolvedSmsTemplateTitle,
          sendPush: sendPush === true,
        });
      }

      res.json({
        ...formatCustomFormSubmissionRecord(updated),
        dispatchedSmsCount,
        notificationResult,
      });
    } catch (error) {
      res.status(500).json({ error: 'خطا در به‌روزرسانی وضعیت پاسخ', details: String(error) });
    }
  }
);

app.delete(
  '/api/forms/submissions/:submissionId',
  requireAuth,
  requirePerm('deleteInbox', 'manageForms', 'decideProg'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = parseInt(req.params.submissionId);
      const existing = await prisma.customFormSubmission.findUnique({ where: { id } });
      if (!existing) {
        return res.status(404).json({ error: 'رکورد مورد نظر یافت نشد.' });
      }
      const hasProjectDelete =
        existing.programId != null && userHasPerm(req.authUser, 'decideProg');
      if (!userCanAccessForm(req.authUser, existing.formId) && !hasProjectDelete) {
        return res.status(403).json({ error: 'شما مجوز حذف پاسخ این فرم را ندارید.' });
      }
      await prisma.customFormSubmission.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'خطا در حذف پاسخ فرم', details: String(error) });
    }
  }
);

// --- Management Cartable & Per-Form Management Alert Endpoints ---
app.get(
  '/api/staff/push-targets',
  requireAuth,
  requirePerm('manageForms', 'manageSettings', 'manageUsers'),
  async (_req, res) => {
    try {
      const [users, subs] = await Promise.all([
        prisma.user.findMany({
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            username: true,
            name: true,
            role: true,
            isActive: true,
          },
        }),
        prisma.pushSubscription.findMany({
          where: { beneficiaryId: null, username: { not: null } },
          select: { username: true },
        }),
      ]);
      const countByUsername = new Map<string, number>();
      for (const s of subs) {
        if (!s.username) continue;
        countByUsername.set(s.username, (countByUsername.get(s.username) || 0) + 1);
      }
      res.json(
        users.map((u) => ({
          id: u.id,
          username: u.username,
          name: u.name,
          role: u.role,
          isActive: u.isActive,
          pushDeviceCount: countByUsername.get(u.username) || 0,
        }))
      );
    } catch (error) {
      res.status(500).json({ error: 'خطا در دریافت لیست کاربران جهت اعلان پوش', details: String(error) });
    }
  }
);

app.get(
  '/api/management-cartable',
  requireAuth,
  requirePerm('viewManagementCartable', 'approveManagementCartable'),
  async (_req, res) => {
    try {
      const [requests, submissions, programs] = await Promise.all([
        prisma.beneficiaryRequest.findMany({
          where: { sentToManagement: true },
          orderBy: [{ sentToManagementAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.customFormSubmission.findMany({
          where: { sentToManagement: true },
          include: { form: true, beneficiary: true },
          orderBy: [{ sentToManagementAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.program.findMany({
          where: { sentToManagement: true },
          orderBy: [{ sentToManagementAt: 'desc' }, { id: 'desc' }],
        }).catch(() => [] as any[]),
      ]);

      const shapedSubmissions = submissions.map((s) => {
        const formatted = formatCustomFormSubmissionRecord(s);
        return {
          ...formatted,
          formMeta: s.form
            ? {
                id: s.form.id,
                title: s.form.title,
                fields: safeJsonParseArray(s.form.fields),
                printConfig: parseFormPrintConfig(
                  s.form.printConfig,
                  `حواله رسمی و برگ مشخصات ${s.form.title}`
                ),
                inspectionOptions: parseInspectionOptionsList(s.form.inspectionOptions),
              }
            : undefined,
        };
      });

      res.json({ requests, submissions: shapedSubmissions, programs });
    } catch (error) {
      res.status(500).json({ error: 'خطا در دریافت اطلاعات کارتابل مدیریت', details: String(error) });
    }
  }
);

app.post(
  '/api/management-cartable/send',
  requireAuth,
  requirePerm(
    'sendToManagementCartable',
    'viewManagementCartable',
    'approveManagementCartable',
    'decideInbox'
  ),
  async (req: AuthenticatedRequest, res) => {
    try {
      const rawTargetType = String(req.body?.targetType || '').toUpperCase();
      const targetType: 'REQUEST' | 'SUBMISSION' | 'PROGRAM' =
        rawTargetType === 'SUBMISSION'
          ? 'SUBMISSION'
          : rawTargetType === 'PROGRAM'
          ? 'PROGRAM'
          : 'REQUEST';
      const id = Number(req.body?.id);
      const sent = req.body?.sent !== false;
      const managementNoteRaw = req.body?.managementNote;
      if (!id || Number.isNaN(id)) {
        return res.status(400).json({ error: 'شناسه پرونده معتبر نیست.' });
      }
      const senderName = req.authUser?.name || req.authUser?.username || 'کارشناس';
      const noteValue =
        managementNoteRaw === undefined
          ? undefined
          : managementNoteRaw === null
          ? null
          : String(managementNoteRaw).trim().slice(0, 2000) || null;

      if (targetType === 'PROGRAM') {
        const program = await prisma.program.findUnique({ where: { id } });
        if (!program) {
          return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
        }
        if (!canViewProgramRecord(req.authUser, program)) {
          return res.status(403).json({ error: 'شما به این پروژه دسترسی ندارید.' });
        }
        const updatedProgram = await prisma.program.update({
          where: { id },
          data: {
            sentToManagement: sent,
            sentToManagementAt: sent ? new Date() : null,
            sentToManagementBy: sent ? senderName : null,
            ...(noteValue !== undefined ? { managementNote: noteValue } : {}),
          },
        });
        return res.json({ targetType: 'PROGRAM', item: updatedProgram });
      }

      if (targetType === 'REQUEST') {
        if (
          !userCanAccessForm(req.authUser, 'PUBLIC') &&
          !userHasPerm(req.authUser, 'viewManagementCartable')
        ) {
          return res.status(403).json({ error: 'شما مجوز دسترسی به این فرم را ندارید.' });
        }
        const existing = await prisma.beneficiaryRequest.findUnique({ where: { id } });
        if (!existing) {
          return res.status(404).json({ error: 'پرونده مورد نظر یافت نشد.' });
        }
        const updated = await prisma.beneficiaryRequest.update({
          where: { id },
          data: {
            sentToManagement: sent,
            sentToManagementAt: sent ? new Date() : null,
            sentToManagementBy: sent ? senderName : null,
            ...(noteValue !== undefined ? { managementNote: noteValue } : {}),
          },
        });
        return res.json({ targetType: 'REQUEST', item: updated });
      }

      const existingSub = await prisma.customFormSubmission.findUnique({
        where: { id },
        include: { form: true, beneficiary: true },
      });
      if (!existingSub) {
        return res.status(404).json({ error: 'رکورد مورد نظر یافت نشد.' });
      }
      const hasProjectAccess =
        existingSub.programId != null &&
        (userHasPerm(req.authUser, 'viewProjectParticipants') ||
          userHasPerm(req.authUser, 'createProg') ||
          userHasPerm(req.authUser, 'decideProg'));
      if (
        !userCanAccessForm(req.authUser, existingSub.formId) &&
        !hasProjectAccess &&
        !userHasPerm(req.authUser, 'viewManagementCartable')
      ) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به فهرست این فرم را ندارید.' });
      }

      const updatedSub = await prisma.customFormSubmission.update({
        where: { id },
        data: {
          sentToManagement: sent,
          sentToManagementAt: sent ? new Date() : null,
          sentToManagementBy: sent ? senderName : null,
          ...(noteValue !== undefined ? { managementNote: noteValue } : {}),
        },
        include: { form: true, beneficiary: true },
      });
      res.json({
        targetType: 'SUBMISSION',
        item: formatCustomFormSubmissionRecord(updatedSub),
      });
    } catch (error) {
      res.status(500).json({ error: 'خطا در ارسال پرونده به کارتابل مدیریت', details: String(error) });
    }
  }
);

app.post(
  '/api/management-cartable/approve',
  requireAuth,
  requirePerm('approveManagementCartable', 'decideInbox'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const rawApproveType = String(req.body?.targetType || '').toUpperCase();
      const targetType: 'REQUEST' | 'SUBMISSION' | 'PROGRAM' =
        rawApproveType === 'SUBMISSION'
          ? 'SUBMISSION'
          : rawApproveType === 'PROGRAM'
          ? 'PROGRAM'
          : 'REQUEST';
      const id = Number(req.body?.id);
      const rawAmount = req.body?.approvedAmount;
      const status = req.body?.status;
      const note = req.body?.note;
      const managementNote = req.body?.managementNote;

      if (!id || Number.isNaN(id)) {
        return res.status(400).json({ error: 'شناسه پرونده معتبر نیست.' });
      }
      const parsedAmount = Number(rawAmount ?? 0);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
        return res.status(400).json({ error: 'مبلغ مصوب نامعتبر است.' });
      }
      const approverName = req.authUser?.name || req.authUser?.username || 'مدیریت';
      const todayShamsi = getNowTehranShamsi().date;

      if (targetType === 'PROGRAM') {
        const program = await prisma.program.findUnique({ where: { id } });
        if (!program) {
          return res.status(404).json({ error: 'پروژه مورد نظر یافت نشد.' });
        }
        if (!canViewProgramRecord(req.authUser, program)) {
          return res.status(403).json({ error: 'شما به این پروژه دسترسی ندارید.' });
        }
        const nextStatus = status !== undefined ? String(status) : parsedAmount > 0 ? 'APPROVED' : program.status;
        const updatedProgram = await prisma.program.update({
          where: { id },
          data: {
            approvedBudget: parsedAmount,
            approvedDate: parsedAmount > 0 ? todayShamsi : program.approvedDate,
            approvedBy: parsedAmount > 0 ? approverName : program.approvedBy,
            status: nextStatus,
            ...(managementNote !== undefined
              ? { managementNote: managementNote === null ? null : String(managementNote).trim().slice(0, 2000) || null }
              : {}),
          },
        });
        return res.json({ targetType: 'PROGRAM', item: updatedProgram });
      }

      if (targetType === 'REQUEST') {
        const existing = await prisma.beneficiaryRequest.findUnique({ where: { id } });
        if (!existing) {
          return res.status(404).json({ error: 'پرونده مورد نظر یافت نشد.' });
        }
        const nextStatus =
          status !== undefined
            ? String(status)
            : parsedAmount > 0
            ? 'APPROVED'
            : existing.status;

        const updated = await prisma.beneficiaryRequest.update({
          where: { id },
          data: {
            approvedAmount: parsedAmount,
            approvedDate: parsedAmount > 0 ? todayShamsi : existing.approvedDate,
            approvedBy: parsedAmount > 0 ? approverName : existing.approvedBy,
            status: nextStatus,
            ...(note !== undefined ? { note: note === null ? null : String(note) } : {}),
            ...(managementNote !== undefined
              ? { managementNote: managementNote === null ? null : String(managementNote).trim().slice(0, 2000) || null }
              : {}),
          },
        });

        if (nextStatus !== existing.status) {
          smsService
            .handleTrigger({
              eventType: 'REQUEST_STATUS_CHANGED',
              data: updated,
              previousStatus: existing.status,
              currentUser: { id: req.authUser?.id || '', username: approverName, name: approverName },
            })
            .catch((e) => console.error('SMS Trigger Error on Management Approval:', e));
        }

        return res.json({ targetType: 'REQUEST', item: updated });
      }

      const existingSub = await prisma.customFormSubmission.findUnique({
        where: { id },
        include: { form: true, beneficiary: true },
      });
      if (!existingSub) {
        return res.status(404).json({ error: 'رکورد مورد نظر یافت نشد.' });
      }
      const nextSubStatus =
        status !== undefined
          ? String(status)
          : parsedAmount > 0
          ? 'APPROVED'
          : existingSub.status;

      const updatedSub = await prisma.customFormSubmission.update({
        where: { id },
        data: {
          approvedAmount: parsedAmount,
          approvedDate: parsedAmount > 0 ? todayShamsi : existingSub.approvedDate,
          approvedBy: parsedAmount > 0 ? approverName : existingSub.approvedBy,
          status: nextSubStatus,
          ...(note !== undefined ? { note: note === null ? null : String(note) } : {}),
          ...(managementNote !== undefined
            ? { managementNote: managementNote === null ? null : String(managementNote).trim().slice(0, 2000) || null }
            : {}),
        },
        include: { form: true, beneficiary: true },
      });

      if (nextSubStatus !== existingSub.status) {
        const submittedData = safeJsonParseArray(updatedSub.data);
        fireCustomFormSmsRules({
          form: updatedSub.form,
          submission: updatedSub,
          beneficiary: updatedSub.beneficiary,
          submittedData,
          events: ['FORM_STATUS_CHANGED'],
        }).catch(() => undefined);
      }

      res.json({
        targetType: 'SUBMISSION',
        item: formatCustomFormSubmissionRecord(updatedSub),
      });
    } catch (error) {
      res.status(500).json({ error: 'خطا در تصویب مبلغ پرونده در کارتابل مدیریت', details: String(error) });
    }
  }
);

app.post(
  '/api/forms/:formKey/management-alert',
  requireAuth,
  requirePerm('sendManagementAlert', 'decideInbox', 'manageForms'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const formKey = String(req.params.formKey || '').trim();
      const isPublic = formKey.toUpperCase() === 'PUBLIC';
      const accessTarget = isPublic ? 'PUBLIC' : formKey;
      if (!userCanAccessForm(req.authUser, accessTarget)) {
        return res.status(403).json({ error: 'شما مجوز دسترسی به این فرم را ندارید.' });
      }

      const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
      const instName = appCfg?.instName || 'مؤسسه خیریه';

      let formTitle = 'فرم درخواست عمومی';
      let alertCfg = parseFormManagementAlertConfig(null, formTitle);
      let totalCount = 0;
      let cartableCount = 0;

      if (isPublic) {
        const schema = parsePublicFormSchema(appCfg?.publicFormConfig);
        formTitle = schema.title || formTitle;
        alertCfg = parseFormManagementAlertConfig(schema.managementAlertConfig, formTitle);
        const [tCount, cCount] = await Promise.all([
          prisma.beneficiaryRequest.count(),
          prisma.beneficiaryRequest.count({ where: { sentToManagement: true } }),
        ]);
        totalCount = tCount;
        cartableCount = cCount;
      } else {
        const customForm = await prisma.customForm.findUnique({ where: { id: formKey } });
        if (!customForm) {
          return res.status(404).json({ error: 'فرم مورد نظر یافت نشد.' });
        }
        formTitle = customForm.title;
        alertCfg = parseFormManagementAlertConfig(customForm.managementAlertConfig, formTitle);
        const [tCount, cCount] = await Promise.all([
          prisma.customFormSubmission.count({ where: { formId: customForm.id } }),
          prisma.customFormSubmission.count({ where: { formId: customForm.id, sentToManagement: true } }),
        ]);
        totalCount = tCount;
        cartableCount = cCount;
      }

      if (!alertCfg.enabled) {
        return res.status(400).json({
          error: 'قابلیت «ارسال اعلان به مدیریت» برای این فرم در تنظیمات فرم‌ساز فعال نشده است.',
        });
      }

      const senderName = req.authUser?.name || req.authUser?.username || 'کارشناس';
      const nowShamsi = getNowTehranShamsi();
      const extraNote =
        typeof req.body?.extraNote === 'string' && req.body.extraNote.trim()
          ? req.body.extraNote.trim().slice(0, 500)
          : '';

      const rawTemplate =
        alertCfg.messageTemplate ||
        `مدیر محترم؛ پرونده‌های آماده {formTitle} ({cartableCount} مورد در کارتابل مدیریت) آماده بررسی است.`;

      let renderedBody = rawTemplate
        .split('{formTitle}').join(formTitle)
        .split('{cartableCount}').join(String(cartableCount))
        .split('{totalCount}').join(String(totalCount))
        .split('{senderName}').join(senderName)
        .split('{instName}').join(instName)
        .split('{date}').join(nowShamsi.date)
        .split('{time}').join(nowShamsi.time);

      if (extraNote) {
        renderedBody = `${renderedBody.trim()}\nتوضیح ارسالی: ${extraNote}`;
      }

      const finalSmsMessage = appendSmsCancellationFooter(renderedBody);
      const finalPushMessage = renderedBody.trim();

      const smsRecipients = alertCfg.smsEnabled
        ? Array.from(new Set(extractIranMobilesFromText(alertCfg.smsNumbers)))
        : [];
      const pushTargets = alertCfg.pushEnabled
        ? Array.from(new Set(alertCfg.pushUsernames))
        : [];

      if (smsRecipients.length === 0 && pushTargets.length === 0) {
        return res.status(400).json({
          error:
            'هیچ گیرنده پیامک یا کاربر گیرنده پوش نوتیفیکیشن برای این فرم تنظیم نشده است. لطفاً در تنظیمات فرم‌ساز شماره‌ها یا کاربران مدیریت را مشخص کنید.',
        });
      }

      const smsResult = {
        enabled: alertCfg.smsEnabled,
        recipients: smsRecipients,
        sentCount: 0,
        simulatedCount: 0,
        failedCount: 0,
        errors: [] as string[],
      };

      if (alertCfg.smsEnabled && smsRecipients.length > 0) {
        const smsConfig = await prisma.smsConfig.findUnique({ where: { id: 1 } });
        const hasRealKey =
          Boolean(smsConfig?.isEnabled) &&
          Boolean(smsConfig?.apiKey && smsConfig.apiKey.trim() !== '' && smsConfig.apiKey !== 'DEMO_KEY');

        for (const phone of smsRecipients) {
          let sendRes: { success: boolean; messageId?: string; cost?: number; error?: string };
          if (!smsConfig || !smsConfig.isEnabled) {
            sendRes = {
              success: true,
              messageId: 'SIMULATED-' + Math.floor(100000 + Math.random() * 900000),
            };
            smsResult.simulatedCount++;
          } else if (!hasRealKey) {
            sendRes = {
              success: true,
              messageId: 'SIMULATED-' + Math.floor(100000 + Math.random() * 900000),
            };
            smsResult.simulatedCount++;
          } else {
            sendRes = await smsService.sendGhasedak(
              smsConfig.apiKey,
              smsConfig.senderLine,
              phone,
              finalSmsMessage,
              { templateType: 'SIMPLE' }
            );
            if (sendRes.success) {
              smsResult.sentCount++;
            } else {
              smsResult.failedCount++;
              if (sendRes.error) smsResult.errors.push(`${phone}: ${sendRes.error}`);
            }
          }

          await prisma.smsLog
            .create({
              data: {
                ruleTitle: `[اعلان به مدیریت] ${formTitle}`,
                eventType: 'MANAGEMENT_ALERT',
                receptor: phone,
                message: finalSmsMessage,
                status: !hasRealKey ? 'SIMULATED' : sendRes.success ? 'SUCCESS' : 'FAILED',
                providerMsgId: sendRes.messageId || null,
                cost: sendRes.cost || null,
                errorDetails: sendRes.error || null,
              },
            })
            .catch(() => undefined);
        }
      }

      const pushResult = {
        enabled: alertCfg.pushEnabled,
        targetUsernames: pushTargets,
        sentCount: 0,
        failedCount: 0,
      };

      if (alertCfg.pushEnabled && pushTargets.length > 0) {
        for (const username of pushTargets) {
          const pRes = await pushService.sendNotification({
            title: `اعلان مدیریت — ${formTitle}`,
            body: finalPushMessage,
            url: '/admin/cartable',
            username,
          });
          pushResult.sentCount += pRes.sentCount;
          pushResult.failedCount += pRes.failedCount;
        }
      }

      res.json({
        success: true,
        finalSmsMessage,
        finalPushMessage,
        sms: smsResult,
        push: pushResult,
      });
    } catch (error) {
      res.status(500).json({ error: 'خطا در ارسال اعلان به مدیریت', details: String(error) });
    }
  }
);

// --- Beneficiary Portal & OTP Auth Endpoints ---
app.post('/api/beneficiary/auth/otp/send', async (req, res) => {
  try {
    const cleanPhone = normalizeIranMobile(String(req.body?.phone || ''));

    if (!isValidIranMobile(cleanPhone)) {
      return res.status(400).json({ error: 'شماره همراه واردشده معتبر نیست (مثال: 09123456789).' });
    }

    const lastOtp = await prisma.otpCode.findFirst({
      where: { phone: cleanPhone, purpose: 'BENEFICIARY_LOGIN', used: false },
      orderBy: { createdAt: 'desc' },
    });
    if (lastOtp) {
      const elapsedSec = Math.floor((Date.now() - lastOtp.createdAt.getTime()) / 1000);
      if (elapsedSec < 60 && lastOtp.expiresAt > new Date()) {
        const waitSec = 60 - elapsedSec;
        const remainingExpires = Math.max(1, Math.floor((lastOtp.expiresAt.getTime() - Date.now()) / 1000));
        return res.status(429).json({
          error: `کد تایید دقایقی پیش ارسال شده است. می‌توانید کد دریافتی را وارد کنید یا ${waitSec} ثانیه دیگر مجدداً درخواست دهید.`,
          retryAfter: waitSec,
          otpAlreadySent: true,
          maskedPhone: maskPhone(cleanPhone),
          expiresIn: remainingExpires,
        });
      }
    }

    const smsConf = await prisma.smsConfig.findUnique({ where: { id: 1 } });
    const appConf = await prisma.appConfig.findUnique({ where: { id: 1 } });
    const instName = appConf?.instName || 'مؤسسه خیریه';

    const otpCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 120 * 1000);

    await prisma.otpCode.updateMany({
      where: { phone: cleanPhone, purpose: 'BENEFICIARY_LOGIN', used: false },
      data: { used: true },
    });

    const createdOtp = await prisma.otpCode.create({
      data: {
        phone: cleanPhone,
        code: otpCode,
        purpose: 'BENEFICIARY_LOGIN',
        expiresAt,
      },
    });

    const messageText = buildOtpSmsMessage({
      code: otpCode,
      instName,
      customTemplate: smsConf?.loginOtpMessage,
      audience: 'BENEFICIARY',
      appDomain: appConf?.appDomain,
    });

    const hasApiKey = Boolean(smsConf?.isEnabled && smsConf?.apiKey?.trim() && smsConf.apiKey.trim() !== 'DEMO_KEY');
    const usePattern = hasApiKey && Boolean(smsConf?.loginOtpTemplate && smsConf.loginOtpTemplate.trim());

    let sendRes: { success: boolean; messageId?: string; cost?: number; error?: string; timedOut?: boolean };
    let simulated = false;

    if (!hasApiKey) {
      simulated = true;
      sendRes = {
        success: true,
        messageId: 'SIMULATED-OTP-' + Math.floor(100000 + Math.random() * 900000),
      };
    } else {
      sendRes = await smsService.sendGhasedak(
        smsConf!.apiKey,
        smsConf!.senderLine,
        cleanPhone,
        messageText,
        usePattern
          ? {
              templateType: 'OTP',
              templateName: smsConf!.loginOtpTemplate.trim(),
              param1: otpCode,
            }
          : undefined
      );
    }

    await prisma.smsLog.create({
      data: {
        ruleTitle: 'ورود مددجو به پروفایل (OTP)',
        eventType: 'BENEFICIARY_LOGIN_OTP',
        receptor: cleanPhone,
        message: usePattern ? `ارسال کد تایید مددجو با الگوی ${smsConf!.loginOtpTemplate}` : messageText,
        status: sendRes.success ? (simulated ? 'SIMULATED' : 'SUCCESS') : sendRes.timedOut ? 'TIMEOUT' : 'FAILED',
        providerMsgId: sendRes.messageId || null,
        cost: sendRes.cost || null,
        errorDetails: sendRes.error || null,
      },
    });

    // If gateway timed out after receiving the request, SMS may still arrive on phone — keep OTP active and open code input!
    if (!sendRes.success && sendRes.timedOut) {
      return res.json({
        success: true,
        maybeDelayed: true,
        expiresIn: 120,
        maskedPhone: maskPhone(cleanPhone),
      });
    }

    if (!sendRes.success) {
      await prisma.otpCode.update({ where: { id: createdOtp.id }, data: { used: true } });
      return res.status(502).json({
        error: `خطا در ارسال پیامک کد تایید: ${sendRes.error || 'خطای ارتباط با پنل قاصدک'}`,
      });
    }

    res.json({
      success: true,
      expiresIn: 120,
      maskedPhone: maskPhone(cleanPhone),
      ...(simulated ? { simulated: true, previewCode: otpCode } : {}),
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در ارسال کد تایید مددجو', details: String(error) });
  }
});

app.post('/api/beneficiary/auth/otp/verify', async (req, res) => {
  try {
    const cleanPhone = normalizeIranMobile(String(req.body?.phone || ''));
    const cleanCode = normalizeDigits(String(req.body?.code || '')).trim();

    if (!isValidIranMobile(cleanPhone)) {
      return res.status(400).json({ error: 'شماره همراه معتبر نیست.' });
    }
    if (!/^\d{4,8}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'کد تایید واردشده معتبر نیست.' });
    }

    const otpRecord = await prisma.otpCode.findFirst({
      where: { phone: cleanPhone, purpose: 'BENEFICIARY_LOGIN', used: false },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord) {
      return res.status(401).json({ error: 'کد تایید فعالی یافت نشد. لطفاً مجدداً درخواست کد دهید.' });
    }
    if (otpRecord.expiresAt < new Date()) {
      await prisma.otpCode.update({ where: { id: otpRecord.id }, data: { used: true } });
      return res.status(401).json({ error: 'اعتبار کد تایید به پایان رسیده است. لطفاً کد جدید دریافت کنید.' });
    }
    if (otpRecord.attempts >= 5) {
      await prisma.otpCode.update({ where: { id: otpRecord.id }, data: { used: true } });
      return res.status(429).json({ error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً کد جدید دریافت کنید.' });
    }
    if (otpRecord.code !== cleanCode) {
      await prisma.otpCode.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      return res.status(401).json({ error: 'کد تایید واردشده صحیح نیست.' });
    }

    await prisma.otpCode.update({ where: { id: otpRecord.id }, data: { used: true } });

    const account = await prisma.beneficiaryAccount.upsert({
      where: { phone: cleanPhone },
      update: {},
      create: { firstName: '', lastName: '', fullName: '', phone: cleanPhone, isActive: true },
    });

    if (!account.isActive) {
      return res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
    }

    const token = createBeneficiaryToken(account.id, account.phone);
    res.json({
      beneficiary: {
        id: account.id,
        firstName: account.firstName,
        lastName: account.lastName,
        fullName: account.fullName,
        phone: account.phone,
        isActive: account.isActive,
      },
      token,
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در تایید کد ورود مددجو', details: String(error) });
  }
});

app.get('/api/beneficiary/auth/me', requireBeneficiaryAuth, async (req: BeneficiaryRequestContext, res) => {
  res.json({ beneficiary: req.authBeneficiary });
});

async function isPublicFormEnabledForBeneficiaryPortal(): Promise<boolean> {
  const cfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
  if (!cfg?.publicFormConfig) return false;
  try {
    const parsed = JSON.parse(cfg.publicFormConfig);
    return Boolean(parsed?.showInBeneficiaryPortal);
  } catch {
    return false;
  }
}

async function findBeneficiaryPublicRequest(beneficiary: { id: string; phone: string }) {
  const normalizedPhone = normalizeIranMobile(beneficiary.phone);
  const direct = await prisma.beneficiaryRequest.findFirst({
    where: { beneficiaryId: beneficiary.id },
    orderBy: { updatedAt: 'desc' },
  });
  if (direct) return direct;

  if (normalizedPhone) {
    const byPhone = await prisma.beneficiaryRequest.findFirst({
      where: {
        OR: [{ phone: beneficiary.phone }, { phone: normalizedPhone }],
      },
      orderBy: { updatedAt: 'desc' },
    });
    if (byPhone) return byPhone;
  }
  return null;
}

function buildBeneficiaryNotificationWhere(beneficiary: { id: string; phone: string }) {
  const normalizedPhone = normalizeIranMobile(beneficiary.phone);
  const orConditions: any[] = [{ beneficiaryId: beneficiary.id }];
  if (beneficiary.phone) orConditions.push({ phone: beneficiary.phone });
  if (normalizedPhone && normalizedPhone !== beneficiary.phone) {
    orConditions.push({ phone: normalizedPhone });
  }
  return { OR: orConditions };
}

async function getBeneficiaryPortalVisibility() {
  const cfg = await prisma.appConfig.findUnique({
    where: { id: 1 },
    select: {
      showApprovedAmountInBeneficiaryPortal: true,
      showRejectionReasonInBeneficiaryPortal: true,
    },
  });
  return {
    showApprovedAmountInBeneficiaryPortal: Boolean(cfg?.showApprovedAmountInBeneficiaryPortal),
    showRejectionReasonInBeneficiaryPortal: Boolean(cfg?.showRejectionReasonInBeneficiaryPortal),
  };
}

function sanitizePublicRequestForBeneficiary(
  rawPublicRequest: any,
  vis: { showApprovedAmountInBeneficiaryPortal: boolean; showRejectionReasonInBeneficiaryPortal: boolean }
) {
  if (!rawPublicRequest) return null;
  const {
    proposedBudget: _pb,
    proposedBudgetNote: _pbn,
    paymentType: _pt,
    sentToManagement: _stm,
    sentToManagementAt: _stma,
    sentToManagementBy: _stmb,
    managementNote: _mn,
    ...rest
  } = rawPublicRequest;
  if (!vis.showApprovedAmountInBeneficiaryPortal) {
    rest.approvedAmount = 0;
    rest.approvedDate = null;
    rest.approvedBy = null;
  }
  if (!vis.showRejectionReasonInBeneficiaryPortal && rest.status === 'REJECTED') {
    rest.note = null;
  }
  return rest;
}

function sanitizeSubmissionForBeneficiary(
  rawSub: any,
  vis: { showApprovedAmountInBeneficiaryPortal: boolean; showRejectionReasonInBeneficiaryPortal: boolean }
) {
  if (!rawSub) return null;
  const {
    proposedBudget: _pb,
    proposedBudgetNote: _pbn,
    paymentType: _pt,
    sentToManagement: _stm,
    sentToManagementAt: _stma,
    sentToManagementBy: _stmb,
    managementNote: _mn,
    ...safeSub
  } = formatCustomFormSubmissionRecord(rawSub);
  if (!vis.showApprovedAmountInBeneficiaryPortal) {
    safeSub.approvedAmount = 0;
    safeSub.approvedDate = null;
    safeSub.approvedBy = null;
  }
  if (!vis.showRejectionReasonInBeneficiaryPortal && safeSub.status === 'REJECTED') {
    safeSub.note = null;
    safeSub.expertMessage = null;
    safeSub.expertMessageAt = null;
    safeSub.expertMessageBy = null;
  }
  return safeSub;
}

app.get('/api/beneficiary/portal', requireBeneficiaryAuth, async (req: BeneficiaryRequestContext, res) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const notifWhere = buildBeneficiaryNotificationWhere(beneficiary);
    const normalizedPhone = normalizeIranMobile(beneficiary.phone);
    const rawPortalSlug = typeof req.query.portalSlug === 'string' ? sanitizePortalSlug(req.query.portalSlug) : '';
    const portalVisibility = await getBeneficiaryPortalVisibility();

    if (rawPortalSlug) {
      const portal = await prisma.loginPortal.findUnique({ where: { slug: rawPortalSlug } });
      if (!portal || !portal.isActive) {
        return res.status(404).json({ error: 'صفحه ورود اختصاصی یافت نشد یا غیرفعال است.' });
      }

      const [linkedPrograms, submissions, allNotifications, pushSubscribedCount] = await Promise.all([
        prisma.program.findMany({
          where: { loginPortalId: portal.id },
          orderBy: { id: 'desc' },
        }),
        prisma.customFormSubmission.findMany({
          where: { beneficiaryId: beneficiary.id },
          orderBy: { updatedAt: 'desc' },
        }),
        prisma.beneficiaryNotification.findMany({
          where: notifWhere,
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.pushSubscription.count({
          where: {
            OR: [
              { beneficiaryId: beneficiary.id },
              ...(normalizedPhone ? [{ beneficiaryPhone: normalizedPhone }] : []),
            ],
          },
        }),
      ]);

      const programIds = new Set(linkedPrograms.map((p) => p.id));
      const allFormIds = new Set<string>();
      for (const prog of linkedPrograms) {
        for (const fId of parseRegistrationFormIds(prog.registrationFormIds)) {
          allFormIds.add(fId);
        }
      }

      const forms =
        allFormIds.size > 0
          ? await prisma.customForm.findMany({
              where: { id: { in: Array.from(allFormIds) }, isActive: true },
            })
          : [];
      const formById = new Map(forms.map((f) => [f.id, f]));

      const subByProgAndForm = new Map<string, any>();
      for (const s of submissions) {
        if (s.programId) {
          const key = `${s.programId}:${s.formId}`;
          if (!subByProgAndForm.has(key)) {
            subByProgAndForm.set(key, sanitizeSubmissionForBeneficiary(s, portalVisibility));
          }
        }
      }

      const items: any[] = [];
      for (const prog of linkedPrograms) {
        const regIds = parseRegistrationFormIds(prog.registrationFormIds);
        for (const fId of regIds) {
          const f = formById.get(fId);
          if (!f) continue;
          items.push({
            form: formatCustomFormRecord(f),
            submission: subByProgAndForm.get(`${prog.id}:${f.id}`) || null,
            programId: prog.id,
            programTitle: prog.title,
          });
        }
      }

      const notifications = allNotifications.filter(
        (n) =>
          n.portalId === portal.id ||
          (typeof n.programId === 'number' && programIds.has(n.programId)) ||
          (!n.portalId && !n.programId)
      );

      return res.json({
        beneficiary,
        portal,
        portalVisibility,
        publicFormEnabled: false,
        publicRequest: null,
        notifications,
        unreadNotificationsCount: notifications.filter((n) => !n.isRead).length,
        pushSubscribedCount,
        items,
      });
    }

    const [forms, submissions, publicFormEnabled, notifications, pushSubscribedCount] =
      await Promise.all([
        prisma.customForm.findMany({
          where: { isActive: true, showInBeneficiaryPortal: true },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.customFormSubmission.findMany({
          where: { beneficiaryId: beneficiary.id, programId: null },
          orderBy: { updatedAt: 'desc' },
        }),
        isPublicFormEnabledForBeneficiaryPortal(),
        prisma.beneficiaryNotification.findMany({
          where: notifWhere,
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.pushSubscription.count({
          where: {
            OR: [
              { beneficiaryId: beneficiary.id },
              ...(normalizedPhone ? [{ beneficiaryPhone: normalizedPhone }] : []),
            ],
          },
        }),
      ]);

    const rawPublicRequest = publicFormEnabled
      ? await findBeneficiaryPublicRequest(beneficiary)
      : null;
    const publicRequest = sanitizePublicRequestForBeneficiary(rawPublicRequest, portalVisibility);

    const subMap = new Map<string, any>();
    for (const s of submissions) {
      if (!subMap.has(s.formId)) {
        subMap.set(s.formId, sanitizeSubmissionForBeneficiary(s, portalVisibility));
      }
    }

    res.json({
      beneficiary,
      portal: null,
      portalVisibility,
      publicFormEnabled,
      publicRequest,
      notifications,
      unreadNotificationsCount: notifications.filter((n) => !n.isRead).length,
      pushSubscribedCount,
      items: forms.map((f) => ({
        form: formatCustomFormRecord(f),
        submission: subMap.get(f.id) || null,
        programId: null,
        programTitle: null,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت اطلاعات پروفایل مددجو', details: String(error) });
  }
});

// Beneficiary In-App Bell Notifications
app.get('/api/beneficiary/notifications', requireBeneficiaryAuth, async (req: BeneficiaryRequestContext, res) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const notifications = await prisma.beneficiaryNotification.findMany({
      where: buildBeneficiaryNotificationWhere(beneficiary),
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت اعلانات', details: String(error) });
  }
});

app.patch(
  '/api/beneficiary/notifications/:id/read',
  requireBeneficiaryAuth,
  async (req: BeneficiaryRequestContext, res) => {
    try {
      const beneficiary = req.authBeneficiary!;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: 'شناسه اعلان نامعتبر است.' });

      await prisma.beneficiaryNotification.updateMany({
        where: {
          id,
          ...buildBeneficiaryNotificationWhere(beneficiary),
        },
        data: { isRead: true },
      });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'خطا در به‌روزرسانی وضعیت اعلان', details: String(error) });
    }
  }
);

app.post(
  '/api/beneficiary/notifications/read-all',
  requireBeneficiaryAuth,
  async (req: BeneficiaryRequestContext, res) => {
    try {
      const beneficiary = req.authBeneficiary!;
      await prisma.beneficiaryNotification.updateMany({
        where: {
          ...buildBeneficiaryNotificationWhere(beneficiary),
          isRead: false,
        },
        data: { isRead: true },
      });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'خطا در خواندن همه اعلانات', details: String(error) });
    }
  }
);

app.delete(
  '/api/beneficiary/notifications/:id',
  requireBeneficiaryAuth,
  async (req: BeneficiaryRequestContext, res) => {
    try {
      const beneficiary = req.authBeneficiary!;
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: 'شناسه اعلان نامعتبر است.' });

      await prisma.beneficiaryNotification.deleteMany({
        where: {
          id,
          ...buildBeneficiaryNotificationWhere(beneficiary),
        },
      });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'خطا در حذف اعلان', details: String(error) });
    }
  }
);

// Beneficiary Web Push Subscription Routes
app.get('/api/beneficiary/push/key', requireBeneficiaryAuth, async (_req, res) => {
  try {
    const key = await pushService.getPublicKey();
    res.json({ publicKey: key });
  } catch (error) {
    res.status(500).json({ error: 'خطا در دریافت کلید پوش نوتیفیکیشن', details: String(error) });
  }
});

app.post('/api/beneficiary/push/subscribe', requireBeneficiaryAuth, async (req: BeneficiaryRequestContext, res) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const { subscription } = req.body || {};
    if (!subscription || !subscription.endpoint || !subscription.keys) {
      return res.status(400).json({ error: 'اطلاعات اشتراک پوش نوتیفیکیشن ناقص است.' });
    }

    const { endpoint, keys } = subscription;
    const userAgent = req.headers['user-agent'] || '';
    const normalizedPhone = normalizeIranMobile(beneficiary.phone) || beneficiary.phone;

    const saved = await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        p256dh: keys.p256dh,
        auth: keys.auth,
        username: null,
        beneficiaryId: beneficiary.id,
        beneficiaryPhone: normalizedPhone,
        userAgent,
      },
      create: {
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        username: null,
        beneficiaryId: beneficiary.id,
        beneficiaryPhone: normalizedPhone,
        userAgent,
      },
    });

    res.json({ success: true, id: saved.id });
  } catch (error) {
    res.status(500).json({ error: 'خطا در ثبت پوش نوتیفیکیشن', details: String(error) });
  }
});

app.post('/api/beneficiary/push/unsubscribe', requireBeneficiaryAuth, async (req: BeneficiaryRequestContext, res) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const { endpoint } = req.body || {};
    if (endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint, beneficiaryId: beneficiary.id },
      });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'خطا در لغو پوش نوتیفیکیشن', details: String(error) });
  }
});

const handleBeneficiaryPublicRequestUpsert = async (
  req: BeneficiaryRequestContext,
  res: express.Response
) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const enabled = await isPublicFormEnabledForBeneficiaryPortal();
    if (!enabled) {
      return res.status(404).json({ error: 'فرم درخواست عمومی در پروفایل مددجو فعال نیست.' });
    }

    const {
      name,
      nid,
      phone,
      birthDate,
      guardian,
      dependents,
      housing,
      cat,
      requestedAmount,
      desc,
      address,
      customFields,
    } = req.body || {};

    const appCfg = await prisma.appConfig.findUnique({ where: { id: 1 } });
    let builtinCfg: Record<string, any> = {};
    try {
      if (appCfg?.publicFormConfig) {
        const parsedCfg = JSON.parse(appCfg.publicFormConfig);
        if (parsedCfg?.builtin && typeof parsedCfg.builtin === 'object') {
          builtinCfg = parsedCfg.builtin;
        }
      }
    } catch {
      builtinCfg = {};
    }

    const reqName = builtinCfg.showName !== false && builtinCfg.requiredName !== false;
    const reqNid = builtinCfg.showNid !== false && builtinCfg.requiredNid !== false;
    const reqPhone = builtinCfg.showPhone !== false && builtinCfg.requiredPhone !== false;
    const reqCat = builtinCfg.showCat !== false && builtinCfg.requiredCat !== false;

    const cleanName = String(name || '').trim() || (reqName ? '' : beneficiary.fullName || '-');
    const cleanNid = String(nid || '').trim();
    const cleanPhone = String(phone || '').trim() || (reqPhone ? '' : beneficiary.phone || '');
    const cleanCat = String(cat || '').trim() || (reqCat ? '' : '-');

    if (
      (reqName && !cleanName) ||
      (reqNid && !cleanNid) ||
      (reqPhone && !cleanPhone) ||
      (reqCat && !cleanCat)
    ) {
      return res.status(400).json({ error: 'لطفاً فیلدهای الزامی فرم را تکمیل نمایید.' });
    }

    let serializedCustomFields = '[]';
    if (Array.isArray(customFields)) {
      serializedCustomFields = JSON.stringify(customFields);
    } else if (typeof customFields === 'string' && customFields.trim()) {
      serializedCustomFields = customFields;
    }

    const existing = await findBeneficiaryPublicRequest(beneficiary);

    if (!beneficiary.fullName?.trim() && cleanName) {
      await prisma.beneficiaryAccount
        .update({
          where: { id: beneficiary.id },
          data: { fullName: cleanName },
        })
        .catch(() => undefined);
    }

    if (existing) {
      const nextStatus = existing.status === 'NEEDS_INFO' ? 'PENDING' : existing.status;
      const updated = await prisma.beneficiaryRequest.update({
        where: { id: existing.id },
        data: {
          beneficiaryId: beneficiary.id,
          name: cleanName,
          nid: cleanNid,
          phone: cleanPhone,
          birthDate: birthDate !== undefined ? String(birthDate) : existing.birthDate,
          guardian:
            guardian !== undefined && String(guardian).trim() !== ''
              ? String(guardian)
              : existing.guardian,
          dependents: dependents !== undefined ? parseInt(String(dependents)) || 0 : existing.dependents,
          housing:
            housing !== undefined && String(housing).trim() !== ''
              ? String(housing)
              : existing.housing,
          cat: cleanCat,
          requestedAmount:
            requestedAmount !== undefined ? parseFloat(String(requestedAmount)) || 0 : existing.requestedAmount,
          desc: desc !== undefined ? String(desc) : existing.desc,
          address: address !== undefined ? String(address) : existing.address,
          customFields: serializedCustomFields,
          status: nextStatus,
        },
      });
      const portalVis = await getBeneficiaryPortalVisibility();
      return res.json(sanitizePublicRequestForBeneficiary(updated, portalVis));
    }

    const shamsiYear = new Date().getFullYear() - 621;
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const trackingCode = `REQ-${shamsiYear}-${randomSuffix}`;

    const publicInspectionOpts = parsePublicFormSchema(appCfg?.publicFormConfig).inspectionOptions || DEFAULT_INSPECTION_OPTIONS;
    const defaultInspectionStatus = publicInspectionOpts.includes('انجام نشده')
      ? 'انجام نشده'
      : publicInspectionOpts[0] || 'انجام نشده';

    const created = await prisma.beneficiaryRequest.create({
      data: {
        trackingCode,
        beneficiaryId: beneficiary.id,
        name: cleanName,
        nid: cleanNid,
        phone: cleanPhone,
        birthDate: birthDate || '',
        guardian: guardian !== undefined && String(guardian).trim() !== '' ? String(guardian) : '-',
        dependents: parseInt(String(dependents)) || 0,
        housing: housing !== undefined && String(housing).trim() !== '' ? String(housing) : '-',
        cat: cleanCat,
        requestedAmount: parseFloat(String(requestedAmount)) || 0,
        approvedAmount: 0,
        desc: desc || '',
        address: address || '',
        customFields: serializedCustomFields,
        status: 'PENDING',
        inspectionStatus: defaultInspectionStatus,
      },
    });

    smsService
      .handleTrigger({
        eventType: 'REQUEST_CREATED',
        data: created,
      })
      .catch((e) => console.error('Beneficiary public request SMS trigger error:', e));

    const portalVis = await getBeneficiaryPortalVisibility();
    res.json(sanitizePublicRequestForBeneficiary(created, portalVis));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ثبت فرم درخواست عمومی مددجو', details: String(error) });
  }
};

app.post('/api/beneficiary/public-request', requireBeneficiaryAuth, handleBeneficiaryPublicRequestUpsert);
app.put('/api/beneficiary/public-request', requireBeneficiaryAuth, handleBeneficiaryPublicRequestUpsert);

const handleBeneficiaryFormSubmitOrUpdate = async (
  req: BeneficiaryRequestContext,
  res: express.Response
) => {
  try {
    const beneficiary = req.authBeneficiary!;
    const form = await prisma.customForm.findUnique({ where: { id: req.params.formId } });
    if (!form || !form.isActive) {
      return res.status(404).json({ error: 'فرم مورد نظر یافت نشد یا غیرفعال است.' });
    }

    const rawProgramId = req.body?.programId;
    const rawPortalId = typeof req.body?.portalId === 'string' ? req.body.portalId.trim() : '';
    let resolvedProgramId: number | null = null;
    let resolvedPortalId: string | null = null;

    if (rawProgramId !== undefined && rawProgramId !== null && rawProgramId !== '') {
      const pid = Number(rawProgramId);
      if (Number.isNaN(pid)) {
        return res.status(400).json({ error: 'شناسه پروژه نامعتبر است.' });
      }
      const prog = await prisma.program.findUnique({ where: { id: pid } });
      if (!prog || !prog.loginPortalId) {
        return res.status(404).json({ error: 'پروژه مرتبط با این فرم یافت نشد.' });
      }
      if (rawPortalId && prog.loginPortalId !== rawPortalId) {
        return res.status(403).json({ error: 'این پروژه به صفحه ورود فعلی متصل نیست.' });
      }
      const portal = await prisma.loginPortal.findUnique({ where: { id: prog.loginPortalId } });
      if (!portal || !portal.isActive) {
        return res.status(404).json({ error: 'صفحه ورود اختصاصی این پروژه غیرفعال است.' });
      }
      const allowedFormIds = parseRegistrationFormIds(prog.registrationFormIds);
      if (!allowedFormIds.includes(form.id)) {
        return res.status(403).json({ error: 'این فرم به پروژه انتخاب‌شده متصل نیست.' });
      }
      resolvedProgramId = prog.id;
      resolvedPortalId = portal.id;
    } else if (!form.showInBeneficiaryPortal) {
      return res.status(404).json({ error: 'این فرم در پروفایل مددجو در دسترس نیست.' });
    }

    const submittedData = Array.isArray(req.body?.data) ? req.body.data : [];

    // Update beneficiary fullName if empty and provided in form fields
    if (!beneficiary.fullName?.trim()) {
      const nameField = submittedData.find(
        (f: any) => /نام|متقاضی|نام و نام خانوادگی/i.test(String(f?.label || '')) && String(f?.value || '').trim()
      );
      if (nameField) {
        await prisma.beneficiaryAccount
          .update({
            where: { id: beneficiary.id },
            data: { fullName: String(nameField.value).trim() },
          })
          .catch(() => undefined);
      }
    }

    const existing = await prisma.customFormSubmission.findFirst({
      where: {
        formId: form.id,
        beneficiaryId: beneficiary.id,
        programId: resolvedProgramId,
      },
      orderBy: { id: 'desc' },
    });

    if (existing) {
      const nextStatus = existing.status === 'NEEDS_INFO' ? 'IN_REVIEW' : existing.status;
      const updated = await prisma.customFormSubmission.update({
        where: { id: existing.id },
        data: {
          data: JSON.stringify(submittedData),
          status: nextStatus,
          portalId: resolvedPortalId ?? existing.portalId,
          programId: resolvedProgramId ?? existing.programId,
        },
        include: { form: true, beneficiary: true },
      });

      fireCustomFormSmsRules({
        form,
        submission: updated,
        beneficiary,
        submittedData,
        events: ['FORM_UPDATED'],
      }).catch((err) => console.error('Beneficiary form update SMS trigger error:', err));

      if (resolvedProgramId) {
        fireProjectNotificationRules({
          programId: resolvedProgramId,
          submission: updated,
          form,
          beneficiary,
          submittedData,
          eventType: 'PARTICIPANT_UPDATED',
        }).catch(() => undefined);
      }

      const portalVis = await getBeneficiaryPortalVisibility();
      return res.json(sanitizeSubmissionForBeneficiary(updated, portalVis));
    }

    const shamsiYear = new Date().getFullYear() - 621;
    const count = await prisma.customFormSubmission.count();
    const trackingCode = `FRM-${shamsiYear}-${1001 + count + Math.floor(Math.random() * 90)}`;

    const created = await prisma.customFormSubmission.create({
      data: {
        trackingCode,
        formId: form.id,
        beneficiaryId: beneficiary.id,
        portalId: resolvedPortalId,
        programId: resolvedProgramId,
        data: JSON.stringify(submittedData),
        status: 'NEW',
        inspectionStatus: getDefaultInspectionStatus(form.inspectionOptions),
      },
      include: { form: true, beneficiary: true },
    });

    fireCustomFormSmsRules({
      form,
      submission: created,
      beneficiary,
      submittedData,
      events: ['FORM_SUBMITTED'],
    }).catch((err) => console.error('Beneficiary form submit SMS trigger error:', err));

    if (resolvedProgramId) {
      fireProjectNotificationRules({
        programId: resolvedProgramId,
        submission: created,
        form,
        beneficiary,
        submittedData,
        eventType: 'PARTICIPANT_REGISTERED',
      }).catch(() => undefined);
    }

    const portalVis = await getBeneficiaryPortalVisibility();
    res.json(sanitizeSubmissionForBeneficiary(created, portalVis));
  } catch (error) {
    res.status(500).json({ error: 'خطا در ثبت اطلاعات فرم', details: String(error) });
  }
};

app.post('/api/beneficiary/forms/:formId/submit', requireBeneficiaryAuth, handleBeneficiaryFormSubmitOrUpdate);
app.put('/api/beneficiary/forms/:formId/submit', requireBeneficiaryAuth, handleBeneficiaryFormSubmitOrUpdate);

// Vite Middleware or Static Production Serving
async function startServer() {
  await ensureDatabaseSchema();
  await ensureInitialBootstrap();
  await ensureDefaultEntities();
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

  // Ensure unknown /api/* routes always return JSON 404 instead of SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'مسیر درخواستی API یافت نشد.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    // Serve a WebSocket-free /@vite/client stub so HMR-disabled iframe environments never hit WS connection errors
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay extends HTMLElement {}
if (globalThis.customElements && !globalThis.customElements.get("vite-error-overlay")) {
  globalThis.customElements.define("vite-error-overlay", ErrorOverlay);
}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      console.warn('[Production] dist/index.html not found! Run "npm run build" first.');
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(503).send('فایل‌های بیلد (پوشه dist) یافت نشدند. لطفاً ابتدا دستور npm run build را اجرا کنید.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Server running on port ${PORT} (${isProd ? 'PRODUCTION' : 'DEV'} mode, SQLite charity.db active)`
    );
  });
}

startServer();
