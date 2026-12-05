import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RotateCcw,
  Trash2,
  GitBranch,
} from 'lucide-react';
import {
  DEFAULT_PROJECT_STAGES,
  PROJECT_STAGE_COLORS,
  ProjectStageColor,
  ProjectStageDef,
  getNextProjectStageId,
} from '../../utils/programFormConfig';
import { toPersianDigits } from '../../utils/persian';

interface ProjectStagesEditorProps {
  stages: ProjectStageDef[];
  onChange: (stages: ProjectStageDef[]) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

const COLOR_KEYS = Object.keys(PROJECT_STAGE_COLORS) as ProjectStageColor[];

export const ProjectStagesEditor: React.FC<ProjectStagesEditorProps> = ({
  stages,
  onChange,
  title = 'تعریف و ویرایش استیت‌ها (وضعیت‌ها) و مراحل پروژه',
  subtitle = 'مراحل جریان کار پروژه (مانند امکان‌سنجی، تأمین بودجه، عملیات میدانی و...) را به ترتیب دلخواه تعریف و ویرایش کنید.',
  compact = false,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [newColor, setNewColor] = useState<ProjectStageColor>('indigo');

  const safeStages = stages.length > 0 ? stages : DEFAULT_PROJECT_STAGES;

  const handleRename = (id: number, nextTitle: string) => {
    onChange(safeStages.map((s) => (s.id === id ? { ...s, title: nextTitle } : s)));
  };

  const handleColorChange = (id: number, color: ProjectStageColor) => {
    onChange(safeStages.map((s) => (s.id === id ? { ...s, color } : s)));
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= safeStages.length) return;
    const copy = [...safeStages];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const handleDelete = (id: number) => {
    if (safeStages.length <= 1) return;
    onChange(safeStages.filter((s) => s.id !== id));
  };

  const handleAdd = () => {
    const clean = newTitle.trim();
    if (!clean) return;
    const nextId = getNextProjectStageId(safeStages);
    onChange([...safeStages, { id: nextId, title: clean, color: newColor }]);
    setNewTitle('');
  };

  const handleReset = () => {
    onChange(DEFAULT_PROJECT_STAGES.map((s) => ({ ...s })));
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-slate-50/70 ${
        compact ? 'p-3.5 space-y-3' : 'p-4 sm:p-5 space-y-3.5'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-start gap-2">
          <GitBranch className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-xs sm:text-sm text-slate-900">
              {title} ({toPersianDigits(safeStages.length)} استیت)
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold transition cursor-pointer shrink-0 self-start sm:self-center"
        >
          <RotateCcw className="w-3 h-3" />
          <span>مراحل پیش‌فرض</span>
        </button>
      </div>

      {/* Existing Stages List */}
      <div className="space-y-2">
        {safeStages.map((stage, idx) => {
          const palette = PROJECT_STAGE_COLORS[stage.color] || PROJECT_STAGE_COLORS.emerald;
          return (
            <div
              key={stage.id}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-white px-2.5 py-2 rounded-xl border border-slate-200 text-xs"
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-black border shrink-0 ${palette.badge}`}
                title={`شناسه استیت: ${stage.id}`}
              >
                {toPersianDigits(idx + 1)}
              </span>

              <input
                type="text"
                value={stage.title}
                onChange={(e) => handleRename(stage.id, e.target.value)}
                placeholder="عنوان استیت..."
                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none font-bold text-slate-800 text-xs"
              />

              {/* Color Dots Picker */}
              <div className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-200 shrink-0">
                {COLOR_KEYS.map((cKey) => {
                  const dotMeta = PROJECT_STAGE_COLORS[cKey];
                  const selected = stage.color === cKey;
                  return (
                    <button
                      key={cKey}
                      type="button"
                      onClick={() => handleColorChange(stage.id, cKey)}
                      title={dotMeta.label}
                      className={`w-4 h-4 rounded-full transition cursor-pointer ${dotMeta.dot} ${
                        selected ? 'ring-2 ring-offset-1 ring-slate-700 scale-110' : 'opacity-50 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Order & Delete Controls */}
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMove(idx, -1)}
                  title="انتقال به بالا"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === safeStages.length - 1}
                  onClick={() => handleMove(idx, 1)}
                  title="انتقال به پایین"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safeStages.length <= 1}
                  onClick={() => handleDelete(stage.id)}
                  title={safeStages.length <= 1 ? 'حداقل یک استیت الزامی است' : 'حذف استیت'}
                  className="p-1.5 text-rose-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add New Stage Row */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="نام استیت جدید (مثلاً: بازبینی فنی، خرید مصالح، تحویل نهایی...)"
          className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs outline-none focus:ring-2 focus:ring-emerald-500"
        />

        <select
          value={newColor}
          onChange={(e) => setNewColor(e.target.value as ProjectStageColor)}
          className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
        >
          {COLOR_KEYS.map((cKey) => (
            <option key={cKey} value={cKey}>
              رنگ {PROJECT_STAGE_COLORS[cKey].label}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={!newTitle.trim()}
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>افزودن استیت</span>
        </button>
      </div>
    </div>
  );
};
