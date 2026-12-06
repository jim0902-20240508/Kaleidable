import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPageSize, pageCapacity, pageSlice } from '../src/table/rows.js';
import { clampPage, pageCount, pageOfIndex } from '../../../0_global/src/paging/pages.js';

const group = key => ({ kind: 'group', key });
const row = r => ({ kind: 'row', r });

test('pageCount 至少一頁並無條件進位', () => {
  assert.equal(pageCount(0, 20), 1);
  assert.equal(pageCount(20, 20), 1);
  assert.equal(pageCount(21, 20), 2);
  assert.equal(pageCount(5, 0), 5);
});

test('clampPage 限制在 0 到最後一頁', () => {
  assert.equal(clampPage(-1, 3), 0);
  assert.equal(clampPage(5, 3), 2);
  assert.equal(clampPage(1, 3), 1);
  assert.equal(clampPage(2, 0), 0);
});

test('pageOfIndex 依每頁筆數換算頁碼', () => {
  assert.equal(pageOfIndex(0, 10), 0);
  assert.equal(pageOfIndex(9, 10), 0);
  assert.equal(pageOfIndex(10, 10), 1);
  assert.equal(pageOfIndex(-3, 10), 0);
});

test('autoPageSize 以可用高度除以列高，至少一列', () => {
  assert.equal(autoPageSize(400, 36), 11);
  assert.equal(autoPageSize(10, 36), 1);
  assert.equal(autoPageSize(400, 0), 1);
});

test('pageCapacity 扣除表頭，只有表格比容器寬時才扣除水平捲軸', () => {
  const layout = { height: 100, width: 500, tableWidth: 500, scrollbar: 15, headHeight: 20, rowHeight: 10 };
  assert.equal(pageCapacity(layout), 8);
  assert.equal(pageCapacity({ ...layout, tableWidth: 501 }), 6);
  assert.equal(pageCapacity({ ...layout, height: 10 }), 1);
});

test('pageSlice 取出該頁項目，筆數只算資料列', () => {
  const entries = [group('a'), row(0), row(1), group('b'), row(2), row(3), row(4)];
  assert.deepEqual(pageSlice(entries, 0, 3), { items: [group('a'), row(0), row(1)], from: 1, to: 2 });
  assert.deepEqual(pageSlice(entries, 1, 3), { items: [group('b'), row(2), row(3)], from: 3, to: 4 });
  assert.deepEqual(pageSlice(entries, 2, 3), { items: [row(4)], from: 5, to: 5 });
  assert.deepEqual(pageSlice([group('a')], 0, 3), { items: [group('a')], from: 0, to: 0 });
});
