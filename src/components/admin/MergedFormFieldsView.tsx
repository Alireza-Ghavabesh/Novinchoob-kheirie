import React from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import { MergedFormFieldViewItem, formatBytesCompact } from '../../utils/publicFormConfig';
import { formatToman, toEnglishDigits, toPersianDigits } from '../../utils/persian';

interface MergedFormFieldsViewProps {
  items: MergedFormFieldViewItem[];
  emptyMessage?: string;
}

export const MergedFormFieldsView: React.FC<MergedFormFieldsViewProps> = ({
  items,
  emptyMessage = 'هیچ فیلدی برای این فرم تعریف یا ثبت نشده است.',
}) => {
  if (!items || items.length === 0) {
    return (
      <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-400 text-center">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
      {items.map((item) => {
        if (item.isSection) {
          return (
            <div
              key={item.key}
              className="sm:col-span-2 pt-2 pb-1.5 border-b border-emerald-200/80 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-extrabold text-xs text-emerald-900">{item.label}</span>
              {item.helpText && (
                <span className="text-[11px] text-slate-500">{item.helpText}</span>
              )}
            </div>
          );
        }

        const isWide =
          item.type === 'textarea' ||
          item.type === 'entity_list' ||
          item.type === 'file';

        let displayScalar = item.value;
        if (!item.isEmpty && item.type === 'currency') {
          const cleanNum = Number(toEnglishDigits(item.value).replace(/,/g, '').trim());
          if (!isNaN(cleanNum) && cleanNum > 0) {
            displayScalar = `${formatToman(cleanNum)} تومان`;
          }
        }

        return (
          <div
            key={item.key}
            className={`p-3 rounded-xl bg-slate-50 border border-slate-200/90 ${
              isWide ? 'sm:col-span-2' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-semibold text-slate-500 block">
                {item.label}
              </span>
              {item.isExtraHistorical && (
                <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-600 text-[10px] font-semibold shrink-0">
                  فیلد پیشین
                </span>
              )}
            </div>

            {item.type === 'entity_list' ? (
              Array.isArray(item.items) && item.items.length > 0 ? (
                <div className="space-y-2 mt-1">
                  {item.items.map((row, rIdx) => (
                    <div
                      key={rIdx}
                      className="p-2.5 rounded-lg bg-white border border-emerald-200/70 grid grid-cols-1 sm:grid-cols-3 gap-2"
                    >
                      {Object.entries(row).map(([k, v]) => (
                        <div key={k}>
                          <span className="text-[10px] text-slate-500 block">{k}:</span>
                          <span className="font-bold text-slate-900">
                            {String(v ?? '').trim() ? v : 'ثبت نشده'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-slate-400 font-medium">ثبت نشده</span>
              )
            ) : item.type === 'file' ? (
              item.files.length > 0 ? (
                <div className="space-y-2 mt-1">
                  {item.files.map((f, fIdx) => {
                    const isImg = Boolean(
                      f.mimeType?.startsWith('image/') ||
                        /\.(jpg|jpeg|png|gif|webp)$/i.test(f.fileName || '')
                    );
                    return (
                      <div
                        key={`${f.fileUrl}-${fIdx}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 p-2 rounded-lg"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isImg ? (
                            <img
                              src={f.fileUrl}
                              alt={f.fileName || item.label}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate">
                              {f.fileName || 'فایل پیوست'}
                            </span>
                            {f.fileSize ? (
                              <span className="text-[10px] text-slate-500">
                                {toPersianDigits(formatBytesCompact(f.fileSize))}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <a
                          href={f.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0 self-start sm:self-center"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>مشاهده / دانلود</span>
                        </a>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span className="text-slate-400 font-medium">ثبت نشده</span>
              )
            ) : item.isEmpty ? (
              <span className="text-slate-400 font-medium">ثبت نشده</span>
            ) : (
              <span className="font-bold text-slate-900 whitespace-pre-wrap block">
                {displayScalar}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
