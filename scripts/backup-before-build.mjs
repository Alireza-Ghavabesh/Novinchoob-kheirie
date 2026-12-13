#!/usr/bin/env node
/**
 * بکاپ خودکار قبل از بیلد
 * ---------------------------------------------------------------
 * در هر بار اجرای «npm run build» این اسکریپت اول اجرا می‌شود و:
 *   1) یک پوشه با نام نسخهٔ فعلی داخل پوشهٔ backup/ می‌سازد
 *   2) کل پوشهٔ prisma/uploads را داخل آن کپی می‌کند
 *   3) فایل دیتابیس (charity.db و در صورت وجود wal/shm) را کپی می‌کند
 *   4) سپس بیلد انجام می‌شود
 *
 * هیچ فایلی حذف یا تغییر داده نمی‌شود؛ فقط کپی می‌گیرد.
 * پاک‌کردن بکاپ‌های قدیمی کاملاً دستی و به عهدهٔ کاربر است.
 *
 * گزینه‌های اختیاری:
 *   --label=نام        افزودن برچسب دلخواه به نام پوشه
 *   --no-db            فقط آپلودها را بکاپ بگیر
 *   --no-uploads       فقط دیتابیس را بکاپ بگیر
 *   --quiet            خروجی کمتر
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const rootDir = process.cwd();
const prismaDir = path.join(rootDir, 'prisma');
const uploadsDir = path.join(prismaDir, 'uploads');
const dbPath = path.join(prismaDir, 'charity.db');
const backupRoot = path.join(rootDir, 'backup');
const packageJsonPath = path.join(rootDir, 'package.json');

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getOption = (name) => {
  const withEq = args.find((a) => a.startsWith(`--${name}=`));
  if (withEq) return withEq.slice(name.length + 3);
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return '';
};

const quiet = hasFlag('quiet');
const includeDb = !hasFlag('no-db');
const includeUploads = !hasFlag('no-uploads');
const customLabel = String(getOption('label') || '').trim().slice(0, 60);

const log = (...msg) => {
  if (!quiet) console.log(...msg);
};
const warn = (...msg) => console.warn(...msg);

/* ------------------------------ helpers ------------------------------ */

/**
 * نسخهٔ فعلی برنامه.
 * اگر version در package.json هنوز پیش‌فرض «0.0.0» باشد،
 * شورت‌هش گیت به آن چسبانده می‌شود تا نام پوشه معنادار باشد
 * (مثلاً 0.0.0-dev.64b1d0d). با «npm version patch/minor/major»
 * می‌توانید نسخهٔ رسمی بدهید و نام پوشه فقط vX.Y.Z می‌شود.
 */
function readAppVersion(fallbackSha) {
  let version = '0.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    version = String(pkg.version || '0.0.0').trim() || '0.0.0';
  } catch {
    version = '0.0.0';
  }
  const isPlaceholder = /^0\.0\.0$/.test(version);
  if (isPlaceholder) {
    return fallbackSha ? `0.0.0-dev.${fallbackSha}` : '0.0.0-dev';
  }
  return version;
}

function readGitSha() {
  try {
    const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (res.status === 0) return String(res.stdout || '').trim().slice(0, 12);
  } catch {
    /* git نصب نیست یا مخزن نیست — مهم نیست */
  }
  return '';
}

function two(n) {
  return String(n).padStart(2, '0');
}

/** برچسب زمانِ محلی به شکل 20250613-1845 */
function stampNow() {
  const d = new Date();
  return (
    `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}` +
    `-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  );
}

/** نام پوشه را یکتا می‌کند (اگر همان ثانیه دو بیلد زده شد) */
function uniqueDir(baseName) {
  let candidate = path.join(backupRoot, baseName);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(backupRoot, `${baseName}-${n}`);
    n += 1;
  }
  return candidate;
}

function sanitizeSegment(v) {
  return String(v)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

/** کپی بازگشتی پوشه (بدون دنبال‌کردن symlink) */
function copyDirRecursive(src, dest) {
  const out = { files: 0, bytes: 0 };
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      const sub = copyDirRecursive(srcPath, destPath);
      out.files += sub.files;
      out.bytes += sub.bytes;
    } else if (entry.isFile()) {
      try {
        fs.copyFileSync(srcPath, destPath);
        out.files += 1;
        out.bytes += fs.statSync(srcPath).size;
      } catch (err) {
        warn(`  ! کپی نشد: ${entry.name} — ${err?.message || err}`);
      }
    }
    // symlink و سایر انواع نادیده گرفته می‌شوند
  }
  return out;
}

function isNonEmptyDir(dir) {
  try {
    return fs.statSync(dir).isDirectory() && fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/* ------------------------------- main -------------------------------- */

function main() {
  const hasDb = includeDb && fs.existsSync(dbPath);
  const hasUploads = includeUploads && isNonEmptyDir(uploadsDir);

  if (!hasDb && !hasUploads) {
    log('[Backup] چیزی برای بکاپ‌گیری پیدا نشد (نه دیتابیس، نه فایل آپلودی).');
    log('[Backup] بیلد بدون بکاپ ادامه می‌یابد.');
    return 0;
  }

  const sha = readGitSha();
  const version = readAppVersion(sha);
  const stamp = stampNow();

  const nameParts = [`v${version}`, stamp];
  if (customLabel) nameParts.push(sanitizeSegment(customLabel));
  // اگر شورت‌هش داخل نام نسخه آمده، دوباره تکرار نشود
  if (sha && !version.includes(sha)) nameParts.push(sha);

  let targetDir;
  try {
    fs.mkdirSync(backupRoot, { recursive: true });
    targetDir = uniqueDir(nameParts.join('_'));
    fs.mkdirSync(targetDir, { recursive: false });
  } catch (err) {
    warn(`[Backup] ✖ ساخت پوشهٔ بکاپ ناموفق بود: ${err?.message || err}`);
    return 1;
  }

  log('');
  log('──────────────────────────────────────────────');
  log(`[Backup] پوشهٔ بکاپ: backup/${path.basename(targetDir)}`);
  log('──────────────────────────────────────────────');

  const report = {
    createdAt: new Date().toISOString(),
    version,
    gitSha: sha || null,
    label: customLabel || null,
    database: null,
    uploads: null,
    errors: [],
  };

  /* ---- دیتابیس ---- */
  if (hasDb) {
    try {
      const dbDest = path.join(targetDir, 'charity.db');
      fs.copyFileSync(dbPath, dbDest);
      const size = fs.statSync(dbDest).size;
      report.database = { file: 'charity.db', bytes: size };

      // فایل‌های جانبی SQLite (در صورت وجود) تا بکاپ کاملاً سازگار باشد
      for (const suffix of ['-wal', '-shm']) {
        const extra = `${dbPath}${suffix}`;
        if (fs.existsSync(extra)) {
          try {
            fs.copyFileSync(extra, path.join(targetDir, `charity.db${suffix}`));
          } catch {
            /* فایل جانبی اختیاری است */
          }
        }
      }

      log(`[Backup] ✔ دیتابیس کپی شد (${humanSize(size)})`);
    } catch (err) {
      const msg = `کپی دیتابیس ناموفق بود: ${err?.message || err}`;
      report.errors.push(msg);
      warn(`[Backup] ✖ ${msg}`);
      warn('[Backup] برای جلوگیری از بیلد بدون نسخهٔ پشتیبان، عملیات متوقف شد.');
      try {
        fs.rmSync(targetDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      return 1;
    }
  } else if (includeDb) {
    log('[Backup] – فایل دیتابیس وجود ندارد؛ از این بخش رد شد.');
  }

  /* ---- آپلودها ---- */
  if (hasUploads) {
    try {
      const res = copyDirRecursive(uploadsDir, path.join(targetDir, 'uploads'));
      report.uploads = { folder: 'uploads', files: res.files, bytes: res.bytes };
      log(`[Backup] ✔ پوشهٔ uploads کپی شد (${res.files} فایل — ${humanSize(res.bytes)})`);
    } catch (err) {
      const msg = `کپی پوشهٔ uploads ناموفق بود: ${err?.message || err}`;
      report.errors.push(msg);
      warn(`[Backup] ✖ ${msg}`);
      warn('[Backup] بیلد ادامه می‌یابد اما آپلودها در این بکاپ نیستند.');
    }
  } else if (includeUploads) {
    log('[Backup] – پوشهٔ uploads خالی یا موجود نیست؛ از این بخش رد شد.');
  }

  /* ---- فایل توضیحات ---- */
  try {
    fs.writeFileSync(
      path.join(targetDir, 'backup-info.json'),
      JSON.stringify(report, null, 2),
      'utf8'
    );
  } catch {
    /* اختیاری */
  }

  const totalBytes = (report.database?.bytes || 0) + (report.uploads?.bytes || 0);
  log(`[Backup] مجموع حجم بکاپ: ${humanSize(totalBytes)}`);
  log(`[Backup] پاک‌کردن بکاپ‌های قدیمی به‌عهدهٔ خودتان است: backup/`);
  log('──────────────────────────────────────────────');
  log('');

  return report.errors.length > 0 ? 0 : 0;
}

process.exitCode = main();
