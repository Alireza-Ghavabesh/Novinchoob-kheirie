import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText } from 'lucide-react';
import { formatToman } from '../../utils/persian';

interface BudgetNoteHoverCellProps {
  note?: string | null;
  budget?: number | null;
}

export const BudgetNoteHoverCell: React.FC<BudgetNoteHoverCellProps> = ({ note, budget }) => {
  const cleanNote = String(note || '').trim();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>({
    top: 0,
    left: 0,
    placement: 'bottom',
  });

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 110);
  };

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = Math.min(320, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: 'top' | 'bottom' = spaceBelow < 210 && rect.top > 210 ? 'top' : 'bottom';
    const rawLeft = rect.right - popWidth;
    const clampedLeft = Math.max(12, Math.min(rawLeft, window.innerWidth - popWidth - 12));
    const top = placement === 'bottom' ? rect.bottom + 8 : rect.top - 8;
    setCoords({ top, left: clampedLeft, placement });
  };

  const handleOpen = () => {
    if (!cleanNote) return;
    cancelClose();
    updatePosition();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => {
      setOpen(false);
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    return () => cancelClose();
  }, []);

  if (!cleanNote) {
    return null;
  }

  return (
    <>
      <div className="mt-1">
        <button
          ref={triggerRef}
          type="button"
          onMouseEnter={handleOpen}
          onMouseLeave={scheduleClose}
          onFocus={handleOpen}
          onBlur={scheduleClose}
          onClick={(e) => {
            e.stopPropagation();
            if (open) setOpen(false);
            else handleOpen();
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/90 text-[10px] font-bold cursor-help transition focus:outline-none focus:ring-2 focus:ring-amber-300"
        >
          <FileText className="w-3 h-3 text-amber-600 shrink-0" />
          <span>توضیحات مهم</span>
        </button>
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              width: Math.min(320, window.innerWidth - 24),
              transform: coords.placement === 'top' ? 'translateY(-100%)' : undefined,
            }}
            className="z-[140] bg-white rounded-2xl border border-indigo-200/90 shadow-2xl p-3.5 text-right pointer-events-auto animate-in fade-in duration-150"
          >
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-950">
                <FileText className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>توضیحات بودجه پیشنهادی</span>
              </div>
              {budget !== null && budget !== undefined && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold whitespace-nowrap">
                  {formatToman(budget)} تومان
                </span>
              )}
            </div>
            <div className="max-h-56 overflow-y-auto text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
              {cleanNote}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
