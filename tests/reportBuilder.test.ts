import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { reportNumber, customReportValue, submittedReportValue, createReportWorkbook, type CustomReportColumn } from '../src/utils/reportBuilder.ts';

const column: CustomReportColumn = { id: 'total', label: 'جمع کل', mode: 'multiply', left: 'price', right: 'count', value: '' };
test('normalizes Persian and Arabic numeric values, not empty or malformed input', () => {
  assert.equal(reportNumber('۱٬۲۳۴٫۵'), 1234.5);
  assert.equal(reportNumber('٢,٥٠٠'), 2500);
  assert.equal(reportNumber('-12.5'), -12.5);
  for (const value of ['', null, undefined, 'abc', 'Infinity', '1.2.3']) assert.equal(reportNumber(value), null);
});
test('supports arithmetic on fields even when they are not selected for export', () => {
  const row = { price: '۲٬۰۰۰', count: '3' };
  assert.equal(customReportValue(column, row), 6000);
  assert.equal(customReportValue({ ...column, mode: 'add' }, row), 2003);
  assert.equal(customReportValue({ ...column, mode: 'subtract' }, row), 1997);
  assert.equal(customReportValue({ ...column, mode: 'divide' }, { price: 9, count: 3 }), 3);
});
test('missing, invalid, divide-by-zero and overflow results are blank', () => {
  assert.equal(customReportValue(column, {}), '');
  assert.equal(customReportValue(column, { price: 'abc', count: 1 }), '');
  assert.equal(customReportValue({ ...column, mode: 'divide' }, { price: 9, count: 0 }), '');
  assert.equal(customReportValue(column, { price: Number.MAX_VALUE, count: 2 }), '');
  assert.equal(customReportValue(column, { price: 0, count: 3 }), 0);
});
test('supports arbitrary constant text without evaluating it', () => {
  assert.equal(customReportValue({ ...column, mode: 'constant', value: '=1+1' }, {}), '=1+1');
});
test('flattens entity rows and file names into single cells', () => {
  assert.equal(submittedReportValue({ id: 'a', label: 'a', type: 'entity_list', value: '', items: [{ name: 'الف', count: '2' }, { name: 'ب', count: '3' }] }), 'الف | 2\nب | 3');
  assert.equal(submittedReportValue({ id: 'f', label: 'f', type: 'file', value: '', files: [{ fileName: 'سند.pdf', fileUrl: '/uploads/a.pdf' }] }), 'سند.pdf');
});
test('xlsx round trip preserves headers, numeric cells, identifiers, row count and text safety', async () => {
  const workbook = await createReportWorkbook([
    { id: 'phone', label: 'تلفن', numeric: false },
    { id: 'price', label: 'قیمت', numeric: true },
  ], [{ phone: '09123456789', price: '۲٬۰۰۰', count: 3 }, { phone: '=HYPERLINK("bad")', price: '', count: 1 }], [column, { ...column, id: 'constant', label: 'ثابت', mode: 'constant', value: '=1+1' }]);
  const restored = new ExcelJS.Workbook();
  await restored.xlsx.load(await workbook.xlsx.writeBuffer());
  const sheet = restored.worksheets[0];
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.columnCount, 4);
  assert.equal(sheet.getCell('A2').value, '09123456789');
  assert.equal(sheet.getCell('B2').value, 2000);
  assert.equal(sheet.getCell('C2').value, 6000);
  assert.equal(sheet.getCell('D2').value, '=1+1');
  assert.equal(sheet.getCell('A3').value, '=HYPERLINK("bad")');
  assert.equal(sheet.views[0].rightToLeft, true);
});
test('empty forms still export a header row', async () => {
  const workbook = await createReportWorkbook([{ id: 'a', label: 'عنوان', numeric: false }], [], []);
  assert.equal(workbook.worksheets[0].rowCount, 1);
});
