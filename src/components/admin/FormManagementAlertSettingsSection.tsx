import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Smartphone,
  MessageSquare,
  Users,
  CheckCircle2,
  Sparkles,
  Info,
} from 'lucide-react';
import { StaffPushTarget } from '../../types';
import {
  FormManagementAlertConfig,
  parseFormManagementAlertConfig,
} from '../../utils/publicFormConfig';
import { appendSmsCancellationFooter } from '../../utils/smsFormat';
import { api } from '../../services/api';
import { toPersianDigits } from '../../utils/persian';

interface FormManagementAlertSettingsSectionProps {
  value?: FormManagementAlertConfig;
  formTitle?: string;
  sectionNumberLabel?: string;
  onChange: (next: FormManagementAlertConfig) => void;
}

const PLACEHOLDERS = [
  { token: '{formTitle}', label: 'عنوان فرم' },
  { token: '{cartableCount}', label: 'تعداد در کارتابل مدیریت' },
  { token: '{totalCount}', label: 'تعداد کل پرونده‌ها' },
  { token: '{senderName}', label: 'نام کاربر ارسال‌کننده' },
  { token: '{instName}', label: 'نام مؤسسه' },
  { token: '{date}', label: 'تاریخ امروز' },
];

export const FormManagementAlertSettingsSection: React.FC<
  FormManagementAlertSettingsSectionProps
> = ({ value, formTitle = '', sectionNumberLabel = '', onChange }) => {
  const cfg = useMemo(
    () => parseFormManagementAlertConfig(value, formTitle),
    [value, formTitle]
  );

  const [staffTargets, setStaffTargets] = useState<StaffPushTarget[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingTargets(true);
    api
      .getStaffPushTargets()
      .then((list) => {
        if (active && Array.isArray(list)) setStaffTargets(list);
      })
      .catch(() => {
        if (active) setStaffTargets([]);
      })
      .finally(() => {
        if (active) setLoadingTargets(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateCfg = (patch: Partial<FormManagementAlertConfig>) => {
    onChange({ ...cfg, ...patch });
  };

  const togglePushUser = (username: string) => {
    const exists = cfg.pushUsernames.includes(username);
    const next = exists
      ? cfg.pushUsernames.filter((u) => u !== username)
      : [...cfg.pushUsernames, username];
    updateCfg({ pushUsernames: next });
  };

  const insertToken = (token: string) => {
    const base = cfg.messageTemplate || '';
    const sep = base && !base.endsWith(' ') && !base.endsWith('\n') ? ' ' : '';
    updateCfg({ messageTemplate: `${base}${sep}${token}` });
  };

  const previewSmsText = useMemo(() => {
    const sample = (cfg.messageTemplate || '')
      .split('{formTitle}').join(formTitle || 'فرم ثبت‌نام')
      .split('{cartableCount}').join('۴')
      .split('{totalCount}').join('۱۸')
      .split('{senderName}').join('کارشناس مددکاری')
      .split('{instName}').join('مؤسسه خیریه حضرت ام‌البنین (س)')
      .split('{date}').join('۱۴۰۵/۰۱/۲۰')
      .split('{time}').join('۱۰:۳۰');
    return appendSmsCancellationFooter(sample);
  }, [cfg.messageTemplate, formTitle]);

  return (
    <div className="p-4 sm:p-5 rounded-2xl border border-amber-200 bg-amber-50/40 space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 pb-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-extrabold text-xs sm:text-sm text-slate-900">
              {sectionNumberLabel ? `${sectionNumberLabel} ` : ''}تنظیمات دکمه «ارسال اعلان به مدیریت» در بالای فهرست این فرم
            </h4>
            <p className="text-[11px] text-slate-600 mt-0.5">
              مشخص کنید در بالای فهرست متقاضیان همین فرم، دکمه ارسال اعلان به مدیریت نمایش داده شود و پیامک / پوش نوتیفیکیشن برای چه شماره و کاربری ارسال گردد.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-amber-200 font-bold text-slate-800 shrink-0">
          <input
            type="checkbox"
            checked={cfg.enabled}
            onChange={(e) => updateCfg({ enabled: e.target.checked })}
            className="rounded text-amber-600 focus:ring-amber-500"
          />
          <span>نمایش دکمه در بالای فهرست</span>
        </label>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              عنوان دکمه در بالای فهرست متقاضیان
            </label>
            <input
              type="text"
              value={cfg.buttonLabel}
              onChange={(e) => updateCfg({ buttonLabel: e.target.value })}
              placeholder="ارسال اعلان به مدیریت"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-4 sm:pt-5">
            <label className="inline-flex items-center gap-1.5 cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800">
              <input
                type="checkbox"
                checked={cfg.smsEnabled}
                onChange={(e) => updateCfg({ smsEnabled: e.target.checked })}
                className="rounded text-emerald-600"
              />
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>ارسال پیامک (SMS)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800">
              <input
                type="checkbox"
                checked={cfg.pushEnabled}
                onChange={(e) => updateCfg({ pushEnabled: e.target.checked })}
                className="rounded text-indigo-600"
              />
              <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
              <span>ارسال پوش نوتیفیکیشن</span>
            </label>
          </div>
        </div>

        {/* SMS Target Numbers */}
        {cfg.smsEnabled && (
          <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
            <label className="font-bold text-emerald-950 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>شماره موبایل مدیریت جهت دریافت پیامک</span>
            </label>
            <input
              type="text"
              dir="ltr"
              value={cfg.smsNumbers}
              onChange={(e) => updateCfg({ smsNumbers: e.target.value })}
              placeholder="مثال: 09123456789 یا چند شماره با کاما: 09123456789, 09120001122"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-left font-mono outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <p className="text-[10px] text-slate-500">
              می‌توانید یک یا چند شماره موبایل را با کاما (,) یا سمی‌کالن از هم جدا کنید.
            </p>
          </div>
        )}

        {/* Push Notification Target Staff Users */}
        {cfg.pushEnabled && (
          <div className="p-3.5 rounded-xl bg-white border border-indigo-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="font-bold text-indigo-950 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>پوش نوتیفیکیشن برای چه کاربر(انی) ارسال شود؟</span>
              </label>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                {toPersianDigits(cfg.pushUsernames.length)} کاربر انتخاب‌شده
              </span>
            </div>

            {loadingTargets ? (
              <div className="text-[11px] text-slate-400 py-2">در حال دریافت لیست کاربران کادر...</div>
            ) : staffTargets.length === 0 ? (
              <div className="text-[11px] text-slate-500 py-2">کاربر فعالی یافت نشد.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-0.5">
                {staffTargets.map((u) => {
                  const checked = cfg.pushUsernames.includes(u.username);
                  return (
                    <label
                      key={u.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                        checked
                          ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePushUser(u.username)}
                          className="rounded text-indigo-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block font-bold text-[11px] truncate">{u.name}</span>
                          <span className="block text-[10px] text-slate-500 truncate">
                            {u.role} ({u.username})
                          </span>
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold shrink-0 ${
                          u.pushDeviceCount > 0
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                        title={
                          u.pushDeviceCount > 0
                            ? `${toPersianDigits(u.pushDeviceCount)} دستگاه پوش فعال دارد`
                            : 'هنوز پوش را روی مرورگر خود فعال نکرده است'
                        }
                      >
                        {u.pushDeviceCount > 0 ? 'پوش فعال' : 'بدون دستگاه'}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Message Template + Auto لغو 11 preview */}
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-bold text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>متن پیام اعلان (برای پیامک و پوش نوتیفیکیشن)</span>
            </label>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
              <CheckCircle2 className="w-3 h-3" />
              <span>عبارت «لغو 11» خودکار به انتهای پیامک اضافه می‌شود</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PLACEHOLDERS.map((ph) => (
              <button
                key={ph.token}
                type="button"
                onClick={() => insertToken(ph.token)}
                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-950 border border-slate-200 text-[10px] font-semibold transition cursor-pointer"
                title={`افزودن ${ph.label}`}
              >
                + {ph.label} <span className="font-mono text-[9px] opacity-70">{ph.token}</span>
              </button>
            ))}
          </div>

          <textarea
            rows={3}
            value={cfg.messageTemplate}
            onChange={(e) => updateCfg({ messageTemplate: e.target.value })}
            placeholder="متن پیام اعلان به مدیریت..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none text-xs leading-relaxed focus:ring-2 focus:ring-amber-500"
          />

          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-slate-600">
              <Info className="w-3.5 h-3.5 text-amber-600" />
              <span>پیش‌نمایش نهایی پیامک ارسالی (به همراه لغو ۱۱ خودکار):</span>
            </div>
            <p className="text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed">
              {previewSmsText}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
