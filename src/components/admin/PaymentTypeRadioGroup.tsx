import React from 'react';

export const PAYMENT_TYPE_OPTIONS = ['موردی', 'مستمری بگیر'] as const;

interface PaymentTypeRadioGroupProps {
  name: string;
  value: string;
  onChange: (val: string) => void;
}

export const PaymentTypeRadioGroup: React.FC<PaymentTypeRadioGroupProps> = ({
  name,
  value,
  onChange,
}) => {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="block font-semibold text-slate-700 text-xs">نوع پرداخت</label>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[10px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer transition"
          >
            پاک کردن انتخاب
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {PAYMENT_TYPE_OPTIONS.map((opt) => {
          const isSelected = value === opt;
          return (
            <label
              key={opt}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition select-none ${
                isSelected
                  ? 'bg-indigo-50 border-indigo-400 text-indigo-900 shadow-xs'
                  : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={opt}
                checked={isSelected}
                onChange={() => onChange(opt)}
                className="w-3.5 h-3.5 text-indigo-600 border-slate-300 focus:ring-indigo-500 cursor-pointer accent-indigo-600"
              />
              <span>{opt}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
};
