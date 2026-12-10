import React, { useEffect, useState } from 'react';
import { Download, Plus, Trash2, Table2 } from 'lucide-react';
import { api } from '../../services/api';
import { createReportWorkbook, customReportValue, type ReportForm, type ReportRow, type CustomReportColumn } from '../../utils/reportBuilder';

export function ReportBuilderSection() {
  const [forms, setForms] = useState<ReportForm[]>([]);
  const [formId, setFormId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [columns, setColumns] = useState<CustomReportColumn[]>([]);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.getReportForms().then(value => { if (active) setForms(value); })
      .catch(err => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const form = forms.find(f => f.id === formId);
  const fields = form?.fields.filter(f => selected.includes(f.id)) || [];
  const numeric = form?.fields.filter(f => f.numeric) || [];
  const invalid = columns.some(c => !c.label.trim() || (c.mode !== 'constant' && (!c.left || !c.right)));
  const input = 'border border-slate-300 rounded-xl px-3 py-2 bg-white w-full';
  function update(id: string, value: Partial<CustomReportColumn>) {
    setColumns(current => current.map(c => c.id === id ? { ...c, ...value } : c));
  }
  async function run(download: boolean) {
    if (!form || invalid || (!fields.length && !columns.length)) return;
    setBusy(true); setError('');
    try {
      const records = await api.getReportRows(form.id);
      setRows(records);
      if (download) {
        if (records.length > 1048575) throw new Error('تعداد رکوردها از ظرفیت یک برگه اکسل بیشتر است.');
        const workbook = await createReportWorkbook(fields, records, columns);
        const buffer = await workbook.xlsx.writeBuffer();
        const url = URL.createObjectURL(new Blob([buffer as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const link = document.createElement('a'); link.href = url;
        link.download = `گزارش-${form.title.replace(/[\\/:*?"<>|]/g, '-')}-${new Date().toISOString().slice(0, 10)}.xlsx`;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'خطا در ساخت گزارش'); }
    finally { setBusy(false); }
  }
  return <section dir="rtl" className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-5">
    <h3 className="font-extrabold text-lg flex items-center gap-2"><Table2 className="text-emerald-600" />گزارش ساز</h3>
    <p className="text-sm text-slate-500">فرم را انتخاب کنید، ستون‌های گزارش را تیک بزنید و خروجی اکسل بگیرید. هر ردیف معادل یک رکورد ثبت‌شده است.</p>
    {error && <p role="alert" className="text-red-700 bg-red-50 p-3 rounded-xl">{error}</p>}
    <label className="block space-y-2"><span>انتخاب فرم</span><select className={input} disabled={loading || busy} value={formId} onChange={e => {
      setFormId(e.target.value); setSelected([]); setColumns([]); setRows(null); setError('');
    }}><option value="">{loading ? 'در حال دریافت فرم‌ها...' : 'یک فرم انتخاب کنید'}</option>{forms.map(f => <option key={f.id} value={f.id}>{f.title}</option>)}</select></label>
    {!loading && !forms.length && !error && <p>فرمی برای گزارش‌گیری در دسترس نیست.</p>}
    {form && <>
      <div className="flex gap-4 text-sm"><button type="button" className="text-emerald-700" onClick={() => setSelected(form.fields.map(f => f.id))}>انتخاب همه</button><button type="button" onClick={() => setSelected([])}>لغو انتخاب همه</button></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{form.fields.map(f => <label key={f.id} className="flex items-center gap-2 border rounded-xl p-3 text-sm"><input type="checkbox" checked={selected.includes(f.id)} onChange={e => setSelected(current => e.target.checked ? [...current, f.id] : current.filter(id => id !== f.id))} />{f.label}{f.numeric && <span className="text-xs text-slate-400">عددی</span>}</label>)}</div>
      <div className="border-t pt-4 space-y-3">
        <div className="flex justify-between items-center"><h4 className="font-bold">ستون‌های سفارشی</h4><button type="button" className="flex gap-1 text-emerald-700" onClick={() => setColumns(current => [...current, { id: crypto.randomUUID(), label: '', mode: 'constant', value: '', left: '', right: '' }])}><Plus size={18} />افزودن ستون</button></div>
        <p className="text-xs text-slate-500">مقدار ثابت متنی یا عملیات بین دو فیلد عددی؛ فیلدهای محاسبه لازم نیست در خروجی انتخاب شده باشند. مقادیر غیرعددی، خالی و تقسیم بر صفر، خالی نمایش داده می‌شوند. محاسبات به‌صورت مقدار نهایی در اکسل ذخیره می‌شوند.</p>
        {columns.map(c => <div key={c.id} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-slate-50 rounded-xl p-3">
          <input aria-label="عنوان ستون سفارشی" placeholder="عنوان ستون" className={input} value={c.label} onChange={e => update(c.id, { label: e.target.value })} />
          <select aria-label="نوع ستون" className={input} value={c.mode} onChange={e => update(c.id, { mode: e.target.value as CustomReportColumn['mode'] })}><option value="constant">مقدار ثابت</option><option value="multiply">ضرب ×</option><option value="add">جمع +</option><option value="subtract">تفریق (اول منهای دوم)</option><option value="divide">تقسیم (اول بر دوم)</option></select>
          {c.mode === 'constant' ? <input aria-label="مقدار ثابت" className={`${input} lg:col-span-2`} placeholder="مقدار دلخواه برای همه ردیف‌ها" value={c.value} onChange={e => update(c.id, { value: e.target.value })} /> : <>{(['left', 'right'] as const).map((side, index) => <select key={side} aria-label={`فیلد ${index + 1} محاسبه`} className={input} value={c[side]} onChange={e => update(c.id, { [side]: e.target.value })}><option value="">فیلد عددی {index + 1}</option>{numeric.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select>)}</>}
          <button type="button" aria-label="حذف ستون سفارشی" className="text-red-600 justify-self-end" onClick={() => setColumns(current => current.filter(item => item.id !== c.id))}><Trash2 size={20} /></button>
        </div>)}
      </div>
      {invalid && <p className="text-sm text-amber-700">عنوان و فیلدهای محاسباتی همه ستون‌های سفارشی را تکمیل کنید.</p>}
      <div className="flex flex-wrap gap-3"><button type="button" disabled={busy || invalid || (!fields.length && !columns.length)} className="rounded-xl border px-4 py-2 disabled:opacity-50" onClick={() => run(false)}>پیش‌نمایش گزارش</button><button type="button" disabled={busy || invalid || (!fields.length && !columns.length)} className="rounded-xl bg-emerald-600 text-white px-4 py-2 flex gap-2 items-center disabled:opacity-50" onClick={() => run(true)}><Download size={18} />{busy ? 'در حال ساخت گزارش...' : 'دریافت اکسل'}</button></div>
      {rows && <div className="space-y-3"><p className="text-sm">تعداد رکوردها: {rows.length.toLocaleString('fa-IR')} — پیش‌نمایش ۱۰ ردیف اول؛ اکسل شامل تمام رکوردهاست.</p><div className="overflow-auto max-h-96"><table className="w-full text-sm border-collapse"><thead><tr>{fields.map(f => <th key={f.id} className="border p-2 whitespace-nowrap">{f.label}</th>)}{columns.map(c => <th key={c.id} className="border p-2 whitespace-nowrap">{c.label}</th>)}</tr></thead><tbody>{rows.slice(0, 10).map((row, index) => <tr key={index}>{fields.map(f => <td className="border p-2 whitespace-pre-wrap min-w-32" key={f.id}>{row[f.id] ?? ''}</td>)}{columns.map(c => <td className="border p-2" key={c.id}>{customReportValue(c, row)}</td>)}</tr>)}</tbody></table></div></div>}
    </>}
  </section>;
}
