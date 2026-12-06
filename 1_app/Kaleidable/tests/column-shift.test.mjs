import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertColumn, insertedIndexMap, movedIndexMap, removeColumn, removedIndexMap, reorderColumns, shiftView, uniqueName } from '../src/structure/column-shift.js';

const tableData = {
  columns: [{ name: 'A', type: 'text' }, { name: 'B', type: 'number' }, { name: 'C', type: 'text' }],
  rows: [{ id: 1, cells: ['a1', 'b1', 'c1'] }, { id: 2, cells: ['a2', 'b2', 'c2'] }],
};

const filter = (column, operator, value, enabled) => ({ terms: [{ column, operator, value, join: '' }], enabled });

const view = {
  sorts: [{ column: 2, direction: 'desc', enabled: true }],
  filters: [filter(0, 'contains', 'x', true), filter(2, 'equals', 'y', false)],
  groupBy: 1,
  hidden: [0, 2],
  widths: { 1: 120, 2: 200 },
  collapsed: ['g:b1'],
};

test('insertColumn 在指定位置插入欄位與每列的儲存格', () => {
  const next = insertColumn(tableData, 1, { name: 'N', type: 'text' }, row => `n${row.id}`);
  assert.deepEqual(next.columns.map(column => column.name), ['A', 'N', 'B', 'C']);
  assert.deepEqual(next.rows.map(row => row.cells), [['a1', 'n1', 'b1', 'c1'], ['a2', 'n2', 'b2', 'c2']]);
  assert.deepEqual(next.rows.map(row => row.id), [1, 2]);
});

test('insertColumn 預設填空字串，可插在最後', () => {
  const next = insertColumn(tableData, 3, { name: 'N', type: 'text' });
  assert.deepEqual(next.rows[0].cells, ['a1', 'b1', 'c1', '']);
});

test('removeColumn 移除欄位與每列的儲存格', () => {
  const next = removeColumn(tableData, 1);
  assert.deepEqual(next.columns.map(column => column.name), ['A', 'C']);
  assert.deepEqual(next.rows.map(row => row.cells), [['a1', 'c1'], ['a2', 'c2']]);
});

test('插入欄位後檢視狀態的索引往後位移', () => {
  const next = shiftView(view, insertedIndexMap(1));
  assert.deepEqual(next.sorts, [{ column: 3, direction: 'desc', enabled: true }]);
  assert.equal(next.groupBy, 2);
  assert.deepEqual(next.collapsed, ['g:b1']);
  assert.deepEqual(next.hidden, [0, 3]);
  assert.deepEqual(next.filters, [filter(0, 'contains', 'x', true), filter(3, 'equals', 'y', false)]);
  assert.deepEqual(next.widths, { 2: 120, 3: 200 });
});

test('刪除群組欄時取消群組並清空摺疊狀態，其他索引往前位移', () => {
  const next = shiftView(view, removedIndexMap(1));
  assert.equal(next.groupBy, null);
  assert.deepEqual(next.collapsed, []);
  assert.deepEqual(next.sorts, [{ column: 1, direction: 'desc', enabled: true }]);
  assert.deepEqual(next.hidden, [0, 1]);
  assert.deepEqual(next.filters, [filter(0, 'contains', 'x', true), filter(1, 'equals', 'y', false)]);
  assert.deepEqual(next.widths, { 1: 200 });
});

test('刪除排序欄時取消排序', () => {
  const next = shiftView(view, removedIndexMap(2), 'C');
  assert.deepEqual(next.sorts, []);
  assert.equal(next.groupBy, 1);
  assert.deepEqual(next.hidden, [0]);
});

test('篩選的子條件逐一位移；用到被刪欄位時停用整列並記下欄名', () => {
  const combined = { ...view, filters: [{ terms: [{ column: 0, operator: 'contains', value: 'x', join: '' }, { column: 2, operator: 'empty', value: '', join: 'OR' }], enabled: true }, filter(1, 'equals', 'y', true)] };
  assert.deepEqual(shiftView(combined, insertedIndexMap(1)).filters[0].terms.map(term => term.column), [0, 3]);
  const next = shiftView(combined, removedIndexMap(2), 'C');
  assert.deepEqual(next.filters, [
    { terms: [{ column: 0, operator: 'contains', value: 'x', join: '' }, { column: null, missing: 'C', operator: 'empty', value: '', join: 'OR' }], enabled: false },
    filter(1, 'equals', 'y', true)
  ]);
  const [kept, lost] = next.filters[0].terms;
  assert.deepEqual(shiftView(next, insertedIndexMap(0)).filters[0], { ...next.filters[0], terms: [{ ...kept, column: 1 }, lost] });
});

test('沒有排序與群組時維持空值', () => {
  const next = shiftView({ ...view, sorts: [], groupBy: null, collapsed: [] }, insertedIndexMap(0));
  assert.deepEqual(next.sorts, []);
  assert.equal(next.groupBy, null);
});

test('uniqueName 重名時加上數字', () => {
  assert.equal(uniqueName(['A', 'B'], '新欄位'), '新欄位');
  assert.equal(uniqueName(['新欄位'], '新欄位'), '新欄位 2');
  assert.equal(uniqueName(['新欄位', '新欄位 2'], '新欄位'), '新欄位 3');
});

test('尚未選欄位的條件不受欄位增刪影響', () => {
  const draftView = { sorts: [{ column: null, direction: 'asc' }, { column: 1, direction: 'desc' }], filters: [{ terms: [], enabled: true }], groupBy: null, hidden: [], widths: {}, collapsed: [] };
  assert.deepEqual(shiftView(draftView, insertedIndexMap(0)).sorts.map(rule => rule.column), [null, 2]);
  assert.deepEqual(shiftView(draftView, removedIndexMap(1)).sorts.map(rule => rule.column), [null]);
  assert.deepEqual(shiftView(draftView, removedIndexMap(0)).filters, [{ terms: [], enabled: true }]);
});

test('reorderColumns 依新順序排列欄位與儲存格，缺少的格子補空字串', () => {
  const next = reorderColumns({ ...tableData, rows: [...tableData.rows, { id: 3, cells: ['a3'] }] }, [2, 0, 1]);
  assert.deepEqual(next.columns.map(column => column.name), ['C', 'A', 'B']);
  assert.deepEqual(next.rows.map(row => row.cells), [['c1', 'a1', 'b1'], ['c2', 'a2', 'b2'], ['', 'a3', '']]);
  assert.deepEqual(next.rows.map(row => row.id), [1, 2, 3]);
});

test('移動欄位後檢視狀態的索引跟著改變', () => {
  const next = shiftView(view, movedIndexMap([2, 0, 1]));
  assert.equal(next.sorts[0].column, 0);
  assert.deepEqual(next.filters.map(rule => rule.terms[0].column), [1, 0]);
  assert.deepEqual(next.filters.map(rule => rule.enabled), [true, false]);
  assert.equal(next.groupBy, 2);
  assert.deepEqual([...next.hidden].sort(), [0, 1]);
  assert.deepEqual(next.widths, { 2: 120, 0: 200 });
  assert.deepEqual(next.collapsed, ['g:b1']);
});
