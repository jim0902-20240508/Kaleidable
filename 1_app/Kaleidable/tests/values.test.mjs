import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateValue, normalizeDuration, nowValues } from '../src/schema/values.js';
import { checkboxValue, cellValue } from '../src/table/columns.js';
import { matchesFilter } from '../src/table/rows.js';

test('日期整理成 ISO 8601，時間以底線分隔，無法解析時原樣保留', () => {
  assert.equal(dateValue.normalize('2026/11/27'), '2026-11-27');
  assert.equal(dateValue.normalize('2026-1-5'), '2026-01-05');
  assert.equal(dateValue.normalize('2026/11/27 9:5'), '2026-11-27_09:05');
  assert.equal(dateValue.normalize('2026-11-27T14:30:05'), '2026-11-27_14:30:05');
  assert.equal(dateValue.normalize('2026-11-27_14:30'), '2026-11-27_14:30');
  assert.equal(dateValue.normalize('2026-02-30'), '2026-02-30');
  assert.equal(dateValue.normalize('2026-11-27 25:00'), '2026-11-27 25:00');
  assert.equal(dateValue.normalize('明天'), '明天');
});

test('日期比較與帶時間的寫回', () => {
  assert.ok(dateValue.time('2026-11-27_14:30') > dateValue.time('2026-11-27'));
  assert.ok(cellValue.compare('date', '2026-11-27_08:00', '2026/11/27 9:00') < 0);
  assert.deepEqual(['2026-11-27_14:30', '2026-11-27', '14:30', '2026-11'].map(dateValue.kind), ['datetime', 'date', 'time', '']);
  assert.equal(dateValue.format(dateValue.time('2026-11-27_23:30') + 3600000, 'datetime'), '2026-11-28_00:30');
  assert.equal(dateValue.format(dateValue.time('2026-12-31') + 86400000, 'date'), '2027-01-01');
  assert.equal(dateValue.format(dateValue.time('23:30') + 3600000, 'time'), '00:30');
});

test('純時間與不完整日期', () => {
  assert.equal(dateValue.normalize('9:5'), '09:05');
  assert.equal(dateValue.normalize('14:30:05'), '14:30:05');
  assert.equal(dateValue.normalize('25:00'), '25:00');
  assert.ok(cellValue.compare('date', '08:00', '9:30') < 0);
  assert.ok(cellValue.compare('date', '2026-11-15', '2026-11') > 0);
  assert.ok(cellValue.compare('date', '2026-10-31', '2026/11') < 0);
  assert.ok(dateValue.time('2026') < dateValue.time('2026-01-02'));
  assert.ok(Number.isNaN(dateValue.time('2026-13')));
  assert.deepEqual(nowValues(new Date(2026, 10, 27, 9, 5, 30)), { datetime: '2026-11-27_09:05', date: '2026-11-27', time: '09:05' });
});

test('篩選「日期 > 2026-11」這類不完整日期仍可比較', () => {
  const after = { column: 0, operator: 'greater', value: '2026-11' };
  assert.deepEqual(['2026-12-01', '2026-11-15_09:00', '2026-10-31'].map(value => matchesFilter({ cells: [value] }, after, 'date')), [true, true, false]);
});

test('時長整理成總分鐘數', () => {
  assert.equal(normalizeDuration('90'), '90');
  assert.equal(normalizeDuration('1:30'), '90');
  assert.equal(normalizeDuration('1h30m'), '90');
  assert.equal(normalizeDuration('2 小時'), '120');
  assert.equal(normalizeDuration('45m'), '45');
  assert.equal(normalizeDuration('1.5h'), '90');
  assert.equal(normalizeDuration('1:30:15'), '90.25');
  assert.equal(normalizeDuration('1h30m15s'), '90.25');
  assert.equal(normalizeDuration('2 小時 1 分 30 秒'), '121.5');
  assert.equal(normalizeDuration('10s'), '0.1667');
  assert.equal(normalizeDuration('45 sec'), '0.75');
  assert.equal(normalizeDuration('5min'), '5');
  assert.equal(normalizeDuration('很久'), '很久');
});

test('checkbox 輸入 true、false 不分大小寫轉成 1、0，空白維持空白', () => {
  assert.equal(cellValue.normalize('checkbox', 'TRUE'), '1');
  assert.equal(cellValue.normalize('checkbox', 'False'), '0');
  assert.equal(cellValue.normalize('checkbox', ''), '');
  assert.equal(checkboxValue(false), '0');
});
