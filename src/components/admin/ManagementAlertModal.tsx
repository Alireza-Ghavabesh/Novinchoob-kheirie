import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  X,
  Send,
  MessageSquare,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { ManagementAlertSendResult } from '../../types';
import {
  FormManagementAlertConfig,
  parseFormManagementAlertConfig,
} from '../../utils/publicFormConfig';
import { appendSmsCancellationFooter } from '../../utils/smsFormat';
import { api } from '../../services/api';
import { toPersianDigits } from '../../utils/persian';

interface ManagementAlertButtonProps {
  formKey: string; // 'PUBLIC' or customForm.id
  formTitle: string;
  alertConfig?: FormManagementAlertConfig | null;
  totalCount: number;
  cartableCount: number;
  senderName: string;
  instName?: string;
  canSend: boolean;
}

export const ManagementAlertButton: React.FC<ManagementAlertButtonProps> = ({
  formKey,
  formTitle,
  alertConfig,
  totalCount,
  cartableCount,
  senderName,
  instName = 'مؤسسه خیریه حضرت ام‌البنین (س)',
  canSend,
}) => {
  const cfg = useMemo(
    () => parseFormManagementAlertConfig(alertConfig, formTitle),
    [alertConfig, formTitle]
  );

  const [open, setOpen] = useState(false);
  const [extraNote, setExtraNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ManagementAlertSendResult | null>(null);

  if (!canSend || !cfg.enabled) {
    return null;
  }

  const parsedSmsNumbers = cfg.smsEnabled
    ? cfg.smsNumbers
        .split(/[,;،|\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const pushTargets = cfg.pushEnabled ? cfg.pushUsernames : [];

  const previewText = (() => {
    const base = (cfg.messageTemplate || '')
      .split('{formTitle}').join(formTitle)
      .split('{cartableCount}').join(String(cartableCount))
      .split('{totalCount}').join(String(totalCount))
      .split('{senderName}').join(senderName || 'کارشناس')
      .split('{instName}').join(instName)
      .split('{date}').join(new Date().toLocaleDateString('fa-IR'))
      .split('{time}').join(
        new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
      );
    const withExtra = extraNote.trim()
      ? `${base.trim()}\nتوضیح ارسالی: ${extraNote.trim()}`
      : base;
    return appendSmsCancellationFooter(withExtra);
  })();

  const handleOpen = () => {
    setError('');
    setResult(null);
    setExtraNote('');
    setOpen(true);
  };

  const handleSend = async () => {
    setError('');
    setResult(null);
    setSending(true);
    try {
      const res = await api.sendFormManagementAlert(formKey, {
        extraNote: extraNote.trim() || undefined,
      });
      setResult(res);
    } catch (err: any) {
      setError(err.message || 'خطا در ارسال اعلان به مدیریت');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold shadow-sm transition cursor-pointer shrink-0"
      >
        <BellRing className="w-4 h-4" />
        <span>{cfg.buttonLabel || 'ارسال اعلان به مدیریت'}</span>
      </button>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-[110] !m-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 max-h-[88vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 bg-amber-50/70 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                    <BellRing className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm text-slate-900">
                      {cfg.buttonLabel || 'ارسال اعلان به مدیریت'}
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      فرم: <span className="font-bold">{formTitle}</span> •{' '}
                      {toPersianDigits(cartableCount)} پرونده در کارتابل مدیریت
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {/* Recipients Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-1">
                    <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span>گیرندگان پیامک</span>
                    </div>
                    {!cfg.smsEnabled ? (
                      <span className="text-[11px] text-slate-500 block">پیامک غیرفعال است</span>
                    ) : parsedSmsNumbers.length === 0 ? (
                      <span className="text-[11px] text-rose-600 font-semibold block">
                        شماره موبایلی در فرم‌ساز ثبت نشده است
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {parsedSmsNumbers.map((num) => (
                          <span
                            key={num}
                            dir="ltr"
                            className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-mono text-[11px] font-bold text-emerald-900"
                          >
                            {toPersianDigits(num)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-1">
                    <div className="font-bold text-indigo-950 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                      <span>کاربران دریافت پوش</span>
                    </div>
                    {!cfg.pushEnabled ? (
                      <span className="text-[11px] text-slate-500 block">پوش نوتیفیکیشن غیرفعال است</span>
                    ) : pushTargets.length === 0 ? (
                      <span className="text-[11px] text-rose-600 font-semibold block">
                        کاربری در فرم‌ساز انتخاب نشده است
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {pushTargets.map((u) => (
                          <span
                            key={u}
                            className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-[11px] font-bold text-indigo-900"
                          >
                            {u}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Optional extra note */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    توضیح کوتاه تکمیلی (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={extraNote}
                    onChange={(e) => setExtraNote(e.target.value)}
                    placeholder="در صورت نیاز یادداشت کوتاهی به انتهای پیام اضافه کنید..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                {/* Live Message Preview with لغو 11 */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <Info className="w-3.5 h-3.5 text-amber-600" />
                    <span>پیش‌نمایش متن ارسالی (با افزودن خودکار لغو ۱۱):</span>
                  </div>
                  <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-white p-3 rounded-lg border border-slate-200">
                    {previewText}
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {result && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-extrabold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>اعلان به مدیریت با موفقیت ثبت و ارسال شد</span>
                    </div>
                    <div className="text-[11px] space-y-0.5 pr-5">
                      {result.sms.enabled && (
                        <p>
                          پیامک: {toPersianDigits(result.sms.sentCount)} ارسال واقعی
                          {result.sms.simulatedCount > 0
                            ? ` • ${toPersianDigits(result.sms.simulatedCount)} ثبت‌شده در حالت تست`
                            : ''}
                          {result.sms.failedCount > 0
                            ? ` • ${toPersianDigits(result.sms.failedCount)} ناموفق`
                            : ''}
                        </p>
                      )}
                      {result.push.enabled && (
                        <p>
                          پوش نوتیفیکیشن: ارسال به {toPersianDigits(result.push.sentCount)} دستگاه فعال
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                  >
                    بستن
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleSend}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold shadow transition cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'در حال ارسال...' : 'تأیید و ارسال اعلان'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
