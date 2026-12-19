import React from 'react';
import { MergedFormFieldViewItem } from '../../utils/publicFormConfig';
import { formatToman, toEnglishDigits } from '../../utils/persian';
import { MediaGallery } from '../MediaGallery';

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
                <MediaGallery items={item.files} compact caption={item.label} className="mt-2" />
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
