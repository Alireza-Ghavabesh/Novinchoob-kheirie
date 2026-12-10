import type { SubmittedCustomFieldValue } from './publicFormConfig';

export interface ReportField { id: string; label: string; numeric: boolean }
export interface ReportForm { id: string; title: string; fields: ReportField[] }
export type ReportRow = Record<string, string | number>;
export interface CustomReportColumn {
  id: string;
  label: string;
  mode: 'constant' | 'multiply' | 'add' | 'subtract' | 'divide';
  value: string;
  left: string;
  right: string;
}
export function reportNumber(value: unknown): number | null {
  const text = String(value ?? '').trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[,٬\s]/g, '').replace(/٫/g, '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}
export function submittedReportValue(field: SubmittedCustomFieldValue): string {
  if (field.items?.length) return field.items.map(row => Object.values(row).join(' | ')).join('\n');
  if (field.files?.length) return field.files.map(file => file.fileName || file.fileUrl).join('\n');
  return field.fileName || field.fileUrl || String(field.value ?? '');
}
export function customReportValue(column: CustomReportColumn, row: ReportRow): string | number {
  if (column.mode === 'constant') return column.value;
  const left = reportNumber(row[column.left]);
  const right = reportNumber(row[column.right]);
  if (left === null || right === null) return '';
  let result: number;
  switch (column.mode) {
    case 'multiply': result = left * right; break;
    case 'add': result = left + right; break;
    case 'subtract': result = left - right; break;
    case 'divide': if (right === 0) return ''; result = left / right; break;
    default: return '';
  }
  return Number.isFinite(result) ? result : '';
}
export async function createReportWorkbook(fields: ReportField[], rows: ReportRow[], columns: CustomReportColumn[]) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('گزارش', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  const headers = [...fields.map(f => f.label), ...columns.map(c => c.label.trim())];
  sheet.addRow(headers);
  for (const row of rows) {
    // Strings are explicitly stored as text, never interpreted as spreadsheet formulas.
    sheet.addRow([...fields.map(f => f.numeric ? (reportNumber(row[f.id]) ?? String(row[f.id] ?? '')) : (row[f.id] ?? '')),
      ...columns.map(c => customReportValue(c, row))]);
  }
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
  sheet.columns.forEach(column => { column.width = 26; column.alignment = { horizontal: 'right', vertical: 'top', wrapText: true }; });
  if (headers.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, sheet.rowCount), column: headers.length } };
  return workbook;
}
