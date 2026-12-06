import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeFilters, activeRules, arrangeRows, emptyView, matchesCondition, matchesFilter, sanitizeFilters } from '../src/table/rows.js';
import { HEADER_LAYOUT, MIN_COLUMN_WIDTH, cellValue, columnWidth, isChecked, splitMulti, tagValue } from '../src/table/columns.js';
import { joinCategory, splitCategory } from '../src/schema/parse.js';

const columns = [{ name: '章節', type: 'category' }, { name: '名稱', type: 'text' }, { name: '數量', type: 'number' }];
const row = (id, ...cells) => ({ id, cells });
const rows = [
  row(1, '甲', 'b', '10'),
  row(2, '甲/乙', 'a', '2'),
  row(3, '丙', 'c', ''),
  row(4, '甲', 'd', '1'),
  row(5, '丁', '', ''),
];
const ids = items => items.map(item => (item.kind === 'row' ? item.row.id : item.key));

test('分類路徑以 / 分隔並支援跳脫', () => {
  assert.deepEqual(splitCategory('網路/TCP\\/IP/C:\\\\temp'), ['網路', 'TCP/IP', 'C:\\temp']);
  assert.equal(joinCategory(['網路', 'TCP/IP', 'C:\\temp']), '網路/TCP\\/IP/C:\\\\temp');
  assert.deepEqual(splitCategory(' /甲// 乙 /'), ['甲', '乙']);
});

test('數字依數值比較，空白排最後', () => {
  assert.ok(cellValue.compare('number', '2', '10') < 0);
  assert.ok(cellValue.compare('text', '', 'a') > 0);
  assert.ok(cellValue.compare('checkbox', '', '1') > 0);
});

test('勾選、多選與輸入正規化', () => {
  assert.equal(isChecked('TRUE'), true);
  assert.deepEqual(splitMulti('a; b;;c'), ['a', 'b', 'c']);
  assert.equal(cellValue.normalize('checkbox', 'yes'), '1');
  assert.equal(cellValue.normalize('text', ' a\nb '), 'a b');
  assert.equal(cellValue.normalize('longtext', 'a\r\nb'), 'a\nb');
  assert.equal(cellValue.normalize('multiselect', ' a; b;;a;'), 'a;b');
});

test('排序穩定且不改原陣列', () => {
  const view = { ...emptyView(), sorts: [{ column: 2, direction: 'asc' }] };
  assert.deepEqual(ids(arrangeRows(rows, columns, view)), [4, 2, 1, 3, 5]);
  assert.equal(rows[0].id, 1);
});

test('多欄排序依序比較，停用的條件略過', () => {
  const view = { ...emptyView(), sorts: [{ column: 0, direction: 'desc' }, { column: 2, direction: 'asc' }, { column: 1, direction: 'asc', enabled: false }] };
  assert.deepEqual(ids(arrangeRows(rows, columns, view)), [2, 4, 1, 3, 5]);
});

test('篩選不分大小寫，多個條件同時成立，停用的條件略過', () => {
  const single = (column, operator, value) => ({ terms: [{ column, operator, value, join: '' }] });
  const view = { ...emptyView(), filters: [single(0, 'contains', '甲'), single(1, 'contains', 'B'), { ...single(2, 'empty', ''), enabled: false }] };
  assert.deepEqual(ids(arrangeRows(rows, columns, view)), [1]);
});

test('組合條件：AND 先於 OR', () => {
  const terms = [
    { column: 0, operator: 'contains', value: '丙', join: '' },
    { column: 1, operator: 'equals', value: 'x', join: 'AND' },
    { column: 1, operator: 'equals', value: 'd', join: 'OR' }
  ];
  assert.deepEqual(rows.filter(item => matchesCondition(item, terms, columns)).map(item => item.id), [4]);
  const either = [{ column: 1, operator: 'equals', value: 'a', join: '' }, { column: 2, operator: 'greater', value: '5', join: 'OR' }, { column: 0, operator: 'equals', value: '甲', join: 'AND' }];
  assert.deepEqual(rows.filter(item => matchesCondition(item, either, columns)).map(item => item.id), [1, 2]);
  const view = { ...emptyView(), filters: [{ terms: either, enabled: true }] };
  assert.deepEqual(ids(arrangeRows(rows, columns, view)), [1, 2]);
});

test('篩選存檔：舊的單一條件轉成一個子條件，超出範圍的列刪除', () => {
  const saved = [
    { column: 1, operator: 'equals', value: 'a', enabled: false },
    { terms: [{ column: 0, operator: 'bad', value: 3 }, { column: 2, operator: 'empty', value: '', join: 'XOR' }] },
    { terms: [{ column: 5, operator: 'equals', value: '' }] },
    { terms: [] }
  ];
  assert.deepEqual(sanitizeFilters(saved, 3), [
    { terms: [{ column: 1, operator: 'equals', value: 'a', join: '' }], enabled: false },
    { terms: [{ column: 0, operator: 'contains', value: '3', join: '' }, { column: 2, operator: 'empty', value: '', join: 'AND' }], enabled: true }
  ]);
});

test('篩選存檔：保留欄位已刪除的子條件並維持停用', () => {
  const saved = [{ terms: [{ column: null, missing: '舊欄', operator: 'equals', value: 'a', join: '' }], enabled: true }];
  assert.deepEqual(sanitizeFilters(saved, 3), [{ terms: [{ column: null, missing: '舊欄', operator: 'equals', value: 'a', join: '' }], enabled: false }]);
  assert.deepEqual(activeFilters(saved), []);
});

test('篩選的比較方式', () => {
  const target = row(9, '甲', 'Apple', '');
  const check = (column, operator, value) => matchesFilter(target, { column, operator, value });
  assert.deepEqual([check(1, 'contains', 'PP'), check(1, 'not_contains', 'pp'), check(1, 'equals', 'apple'), check(1, 'not_equals', 'apple')], [true, false, true, false]);
  assert.deepEqual([check(2, 'empty'), check(2, 'not_empty'), check(1, 'empty'), check(1, 'contains', '')], [true, false, false, true]);
});

test('大於、小於依欄位型別比較，空白儲存格不符合', () => {
  const numbers = { cells: ['9', '10', '2024-03-01', ''] };
  const check = (column, operator, value, type) => matchesFilter(numbers, { column, operator, value }, type);
  assert.deepEqual([check(0, 'greater', '10', 'number'), check(1, 'greater_equal', '10', 'number'), check(1, 'less', '9', 'number'), check(0, 'less_equal', '9', 'number')], [false, true, false, true]);
  assert.deepEqual([check(0, 'greater', '10', 'text'), check(0, 'greater', '8', 'text')], [false, true]);
  assert.deepEqual([check(2, 'greater', '2024-02-28', 'date'), check(2, 'less', '2024-02-28', 'date')], [true, false]);
  assert.deepEqual([check(3, 'less', '5', 'number'), check(3, 'greater', '5', 'number'), check(0, 'greater', '', 'number')], [false, false, false]);
});

test('沒有欄位的條件不生效', () => {
  assert.deepEqual(activeRules([{ column: null, enabled: true }, { column: 1, enabled: true }, { column: 2, enabled: false }]), [{ column: 1, enabled: true }]);
});

test('分類欄巢狀群組，章節自己的列在子章節之前，只填分類的列只成為群組', () => {
  const items = arrangeRows(rows, columns, { ...emptyView(), groupBy: 0 });
  assert.deepEqual(ids(items), ['g:甲', 1, 4, 'g:甲/乙', 2, 'g:丙', 3, 'g:丁']);
  assert.deepEqual(items.filter(item => item.kind === 'group').map(item => [item.depth, item.count]), [[0, 3], [1, 1], [0, 1], [0, 0]]);
});

test('摺疊的群組隱藏子項目', () => {
  const items = arrangeRows(rows, columns, { ...emptyView(), groupBy: 0, collapsed: ['g:甲'] });
  assert.deepEqual(ids(items), ['g:甲', 'g:丙', 3, 'g:丁']);
});

test('一般欄位依值分組', () => {
  const items = arrangeRows(rows, columns, { ...emptyView(), groupBy: 2 });
  assert.deepEqual(ids(items), ['g:10', 1, 'g:2', 2, 'g:', 3, 5, 'g:1', 4]);
});

test('預設欄寬為內距、圖示、間距、標題、排序符號與框線的總和，取整並有最小值', () => {
  const { padding, icon, iconGap, sortMark, border } = HEADER_LAYOUT;
  assert.equal(columnWidth.header(100.2), Math.ceil(padding * 2 + icon + iconGap + 100.2 + sortMark + border));
  assert.equal(columnWidth.header(0), Math.max(MIN_COLUMN_WIDTH, padding * 2 + icon + iconGap + sortMark + border));
  assert.equal(columnWidth.header(0, { padding: 0, icon: 0, iconGap: 0, sortMark: 0, border: 0 }), MIN_COLUMN_WIDTH);
  assert.ok(columnWidth.header(80) > columnWidth.header(40));
});

test('數字與日期欄的大於、小於只比較能解析的值', () => {
  const check = (cell, operator, value, type) => matchesFilter({ cells: [cell] }, { column: 0, operator, value }, type);
  assert.deepEqual([check('N/A', 'greater', '100', 'number'), check('1,000', 'greater', '500', 'number'), check('200', 'greater', 'abc', 'number')], [false, false, false]);
  assert.deepEqual([check('2024/3/1', 'greater', '2024-02-28', 'date'), check('2024/1/5', 'greater', '2024-02-28', 'date'), check('不明', 'less', '2024-02-28', 'date')], [true, false, false]);
});

test('日期欄排序依日期先後', () => {
  const dateRows = [{ id: 1, cells: ['2024/3/1'] }, { id: 2, cells: ['2024-02-28'] }, { id: 3, cells: ['2023/12/31'] }];
  const view = { ...emptyView(), sorts: [{ column: 0, direction: 'asc', enabled: true }] };
  assert.deepEqual(arrangeRows(dateRows, [{ name: '日期', type: 'date' }], view).map(item => item.row.id), [3, 2, 1]);
});

test('標籤依名稱排序，數字依大小比較，順序固定且不重複', () => {
  assert.deepEqual(tagValue.sort(['t10', 't2', 'T2', 't2']), ['T2', 't2', 't10']);
  assert.deepEqual(tagValue.sort(['t2', 'T2', 't10']), tagValue.sort(['t10', 'T2', 't2']));
  assert.equal(cellValue.normalize('select', ' t10; t2;;t10'), 't2;t10');
  assert.equal(cellValue.convertStored('multiselect', 'b;a'), 'a;b');
  assert.equal(cellValue.convertStored('text', 'b;a'), 'b;a');
});

test('整理整張表的標籤，沒有變更時回傳同一個物件', () => {
  const columns = [{ type: 'text' }, { type: 'multiselect' }];
  const sorted = { id: 1, cells: ['b;a', 'a;b'] };
  const unsorted = { id: 2, cells: ['b;a', 'b; a'] };
  const clean = { columns, rows: [sorted] };
  assert.equal(tagValue.normalizeTable(clean), clean);
  const result = tagValue.normalizeTable({ columns, rows: [sorted, unsorted] });
  assert.equal(result.rows[0], sorted);
  assert.deepEqual(result.rows[1].cells, ['b;a', 'a;b']);
  assert.deepEqual(unsorted.cells, ['b;a', 'b; a']);
  const short = { columns, rows: [{ id: 3, cells: ['x'] }] };
  assert.equal(tagValue.normalizeTable(short), short);
});

test('欄位改成單選或多選時整理整欄，之後只檢查改變的列', () => {
  const rows = [{ id: 1, cells: ['b;a'] }];
  const before = { columns: [{ type: 'text' }], rows };
  const after = tagValue.normalizeTable({ columns: [{ type: 'select' }], rows }, before);
  assert.deepEqual(after.rows[0].cells, ['a;b']);
  assert.deepEqual(before.rows[0].cells, ['b;a']);
  const added = tagValue.normalizeTable({ ...after, rows: [...after.rows, { id: 2, cells: ['d;c'] }] }, after);
  assert.equal(added.rows[0], after.rows[0]);
  assert.deepEqual(added.rows[1].cells, ['c;d']);
});

test('保留的排不受篩選隱藏，只填分類群組欄時也列出', () => {
  const columns = [{ name: '分類', type: 'category' }, { name: '名稱', type: 'text' }];
  const data = [{ id: 1, cells: ['甲', 'a'] }, { id: 2, cells: ['甲', ''] }];
  const view = { ...emptyView(), groupBy: 0, filters: [{ terms: [{ column: 1, operator: 'contains', value: 'a' }], enabled: true }] };
  const shown = kept => arrangeRows(data, columns, view, kept).filter(item => item.kind === 'row').map(item => item.row.id);
  assert.deepEqual(shown(new Set()), [1]);
  assert.deepEqual(shown(new Set([2])), [1, 2]);
});
