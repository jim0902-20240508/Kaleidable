import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editTextLines, buildOutlineSource, findOutlineColumn, rebuildRows } from '../src/outline/outline-csv.js';

const row = (id, section, term = '') => ({ id, cells: [section, term] });
const rows = [
  row(1, '', '前'),
  row(2, '甲', 'a'),
  row(3, '甲/乙', 'b'),
  row(4, '甲/乙', 'c'),
  row(5, '甲', 'd'),
  row(6, '丙'),
  row(7, '網路/TCP\\/IP', 'e'),
];
let counter = 100;
const newId = () => ++counter;
const rebuild = (text, source = rows) => rebuildRows(text, source, 0, 'T', newId);
const summary = list => list.map(item => [item.cells[0], item.cells[1]]);

test('findOutlineColumn 取第一個 category 欄', () => {
  assert.equal(findOutlineColumn([{ type: 'text' }, { type: 'category' }, { type: 'category' }]), 1);
  assert.equal(findOutlineColumn([{ type: 'text' }]), null);
});

test('合成的 Markdown 依列順序產生標題與佔位行', () => {
  const { text, rowByLine, lineByRow } = buildOutlineSource(rows, 0, 'T');
  assert.equal(text, [
    '⟦row:T:1:keep⟧',
    '# 甲',
    '⟦row:T:2⟧',
    '## 乙',
    '⟦row:T:3⟧',
    '⟦row:T:4⟧',
    '# 甲',
    '⟦row:T:5⟧',
    '# 丙',
    '# 網路',
    '## TCP/IP',
    '⟦row:T:7⟧',
  ].join('\n'));
  assert.deepEqual(lineByRow, { 2: 2, 3: 4, 4: 4, 5: 7, 6: 9, 7: 11 });
  assert.deepEqual(rowByLine[10], { id: 7, number: 7 });
});

test('標題只來自第一個分類欄，第二個分類欄的列與層級不影響', () => {
  const headings = list => buildOutlineSource(list, 0, 'T').text.split('\n').filter(line => line.startsWith('#'));
  const single = [row(1, '甲', 'a'), row(2, '甲/乙', 'b')];
  const nested = [row(1, '甲', 'a'), row(2, '甲', 'a/細項'), row(3, '甲/乙', 'b'), row(4, '甲/乙', 'b/細項/更細')];
  assert.deepEqual(headings(nested), ['# 甲', '## 乙']);
  assert.deepEqual(headings(nested), headings(single));
});

test('不經編輯讀回時列不變（只填分類的列重新產生）', () => {
  const { text } = buildOutlineSource(rows, 0, 'T');
  const result = rebuild(text);
  assert.deepEqual(summary(result), summary(rows));
  assert.deepEqual(result.map(item => item.id).toSpliced(5, 1), [1, 2, 3, 4, 5, 7]);
});

test('重新命名標題會改寫底下所有列的路徑', () => {
  const { text } = buildOutlineSource(rows, 0, 'T');
  const edited = editTextLines(text, [{ start: 1, end: 2, lines: ['# 甲甲'] }]);
  assert.deepEqual(summary(rebuild(edited)).slice(1, 4), [['甲甲', 'a'], ['甲甲/乙', 'b'], ['甲甲/乙', 'c']]);
});

test('刪除章節移除列，複製章節產生新代號的列', () => {
  const { text } = buildOutlineSource(rows, 0, 'T');
  const deleted = rebuild(editTextLines(text, [{ start: 3, end: 6, lines: [] }]));
  assert.deepEqual(deleted.map(item => item.id).slice(0, 3), [1, 2, 5]);
  const duplicated = rebuild(editTextLines(text, [{ start: 6, end: 6, lines: ['## 乙', '⟦row:T:3⟧'] }]));
  const copies = duplicated.filter(item => item.cells[1] === 'b');
  assert.equal(copies.length, 2);
  assert.notEqual(copies[0].id, copies[1].id);
  assert.equal(copies[0].id, 3);
});

test('其他分頁的佔位行略過，搬到其他層級時路徑跟著變', () => {
  const moved = rebuild('# 丁\n⟦row:T:2⟧\n⟦row:X:3⟧\n### 戊\n⟦row:T:4⟧');
  assert.deepEqual(summary(moved), [['丁', 'a'], ['丁/戊', 'c']]);
});

test('editTextLines 由後往前套用多個編輯', () => {
  assert.equal(editTextLines('a\nb\nc', [{ start: 0, end: 1, lines: ['A'] }, { start: 2, end: 3, lines: ['C', 'D'] }]), 'A\nb\nC\nD');
});

test('lineByRow 指向每排所屬章節的行號，沒有分類的排不列入', () => {
  assert.deepEqual(buildOutlineSource(rows, 0, 'T').lineByRow, { 2: 2, 3: 4, 4: 4, 5: 7, 6: 9, 7: 11 });
});
