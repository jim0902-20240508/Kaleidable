import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellChange, cellChanges, columnChanges, decodeCell, encodeCell, locateCell, minimalChange, newTable, parseTable, rowChanges } from '../src/markdown/table/source.js';
import { sortedRows } from '../src/markdown/table/sort.js';

const apply = (text, change) => (change ? text.slice(0, change.from) + change.insert + text.slice(change.to) : text);
const edit = (text, change) => apply(text, change(parseTable(text)));
const raws = text => parseTable(text).rows.map(row => row.cells.map(cell => cell.raw));
const SAMPLE = '| a | b |\n| :-- | --: |\n| 1 |   |\n| 3 | 4 |';

test('解析空白格、對齊與位置', () => {
  const table = parseTable(SAMPLE);
  assert.equal(table.columns, 2);
  assert.deepEqual(table.aligns, ['left', 'right']);
  assert.deepEqual(raws(SAMPLE), [['a', 'b'], ['1', ''], ['3', '4']]);
  table.rows.flatMap(row => row.cells).filter(cell => cell.raw).forEach(cell => assert.equal(SAMPLE.slice(cell.from, cell.to), cell.raw));
  assert.deepEqual(parseTable('|a|b|c|\n|-|:-:|-|').aligns, ['', 'center', '']);
});

test('缺少頭尾的 | 與欄數不同的列', () => {
  assert.deepEqual(raws('a | b\n--- | ---\n1 | 2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(raws('| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n文字'), [['a', 'b'], ['1'], ['1', '2', '3'], ['文字']]);
  assert.deepEqual(raws('| a |\n|---|\n|  |'), [['a'], ['']]);
});

test('跳脫的 | 不分隔儲存格，連續反斜線依奇偶判斷', () => {
  assert.deepEqual(raws('| a \\| b | c |\n|---|---|'), [['a \\| b', 'c']]);
  assert.deepEqual(raws('| a \\\\| b |\n|---|---|'), [['a \\\\', 'b']]);
});

test('編碼與還原', () => {
  assert.equal(encodeCell(' a|b\nc '), 'a\\|b<br>c');
  assert.equal(encodeCell('a\\|b'), 'a\\|b');
  assert.equal(encodeCell('a\\\\|b'), 'a\\\\\\|b');
  assert.equal(decodeCell('a\\|b<br>c<BR />d'), 'a|b\nc\nd');
  assert.equal(decodeCell('a\\\\'), 'a\\\\');
  ['a|b', 'x\ny', 'a\\\\|b', '`a|b`', '\\'].forEach(text => assert.equal(decodeCell(encodeCell(text)), text));
});

test('修改一格時其他文字不變', () => {
  const source = '|a  |  b|\n|-|-|\n|1|   |';
  assert.equal(edit(source, table => cellChange(table, 0, 0, 'xy')), '|xy  |  b|\n|-|-|\n|1|   |');
  assert.equal(edit(source, table => cellChange(table, 1, 1, '2')), '|a  |  b|\n|-|-|\n|1| 2 |');
  assert.equal(cellChange(parseTable(source), 0, 0, ' a '), null);
  assert.equal(edit(source, table => cellChange(table, 1, 0, 'a\\')), '|a  |  b|\n|-|-|\n|a\\ |   |');
});

test('修改缺少的格子或清空沒有頭尾 | 的格子時保持欄數', () => {
  assert.equal(edit('| a | b | c |\n|---|---|---|\n| 1 |', table => cellChange(table, 1, 2, '3')), '| a | b | c |\n|---|---|---|\n| 1 |  | 3 |');
  assert.equal(cellChange(parseTable('| a | b |\n|---|---|\n| 1 |'), 1, 1, ''), null);
  assert.deepEqual(raws(edit('a | b\n--- | ---\n1 | 2', table => cellChange(table, 1, 0, ''))), [['a', 'b'], ['', '2']]);
  assert.deepEqual(raws(edit('a | b\n--- | ---', table => cellChange(table, 0, 1, ''))), [['a', '']]);
});

test('列的插入、複製、刪除與移動只改相關的行', () => {
  assert.equal(edit(SAMPLE, table => rowChanges.insert(table, 1)), '| a | b |\n| :-- | --: |\n|  |  |\n| 1 |   |\n| 3 | 4 |');
  assert.equal(edit(SAMPLE, table => rowChanges.insert(table, 3)), `${SAMPLE}\n|  |  |`);
  assert.equal(edit('| a |\n|---|', table => rowChanges.insert(table, 1)), '| a |\n|---|\n|  |');
  assert.equal(edit(SAMPLE, table => rowChanges.duplicate(table, [1])), '| a | b |\n| :-- | --: |\n| 1 |   |\n| 1 |   |\n| 3 | 4 |');
  assert.equal(edit(SAMPLE, table => rowChanges.remove(table, [2])), '| a | b |\n| :-- | --: |\n| 1 |   |');
  assert.equal(edit(SAMPLE, table => rowChanges.move(table, [2], 1)), '| a | b |\n| :-- | --: |\n| 3 | 4 |\n| 1 |   |');
  assert.equal(edit(SAMPLE, table => rowChanges.move(table, [1], 3)), '| a | b |\n| :-- | --: |\n| 3 | 4 |\n| 1 |   |');
  assert.equal(rowChanges.move(parseTable(SAMPLE), [1], 2), null);
});

test('欄的插入、複製、刪除、移動與對齊', () => {
  const source = '| a | b |\n| :-- | --: |\n| 1 |\n| 3 | 4 | 多 |';
  assert.equal(edit(source, table => columnChanges.insert(table, 1)), '| a |  | b |\n| :-- | --- | --: |\n| 1 |  |  |\n| 3 |  | 4 | 多 |');
  assert.equal(edit(source, table => columnChanges.duplicate(table, [0])), '| a | a | b |\n| :-- | :-- | --: |\n| 1 | 1 |  |\n| 3 | 3 | 4 | 多 |');
  assert.equal(edit(source, table => columnChanges.remove(table, [0])), '| b |\n| --: |\n|  |\n| 4 | 多 |');
  assert.equal(edit(source, table => columnChanges.move(table, [0], 2)), '| b | a |\n| --: | :-- |\n|  | 1 |\n| 4 | 3 | 多 |');
  assert.equal(edit(source, table => columnChanges.move(table, [1], 0)), '| b | a |\n| --: | :-- |\n|  | 1 |\n| 4 | 3 | 多 |');
  assert.deepEqual(parseTable(edit(source, table => columnChanges.align(table, [0], 'center'))).aligns, ['center', 'right']);
  assert.deepEqual(parseTable(edit(source, table => columnChanges.align(table, [1], ''))).aligns, ['left', '']);
});

test('依位置尋找儲存格', () => {
  const table = parseTable(SAMPLE);
  assert.deepEqual(locateCell(table, 0), { r: 0, c: 0 });
  assert.deepEqual(locateCell(table, SAMPLE.indexOf('b') + 1), { r: 0, c: 1 });
  assert.deepEqual(locateCell(table, SAMPLE.indexOf(':--')), { r: 0, c: 1 });
  assert.deepEqual(locateCell(table, SAMPLE.length), { r: 2, c: 1 });
});

test('縮小修改範圍與產生空白表格', () => {
  assert.equal(minimalChange(5, 'abc', 'abc'), null);
  assert.deepEqual(minimalChange(5, 'aa', 'aaa'), { from: 7, to: 7, insert: 'a' });
  assert.equal(newTable({ rows: 1, columns: 2 }), '|  |  |\n| --- | --- |\n|  |  |');
  assert.deepEqual(raws(newTable({ rows: 1, columns: 2 })), [['', ''], ['', '']]);
});

const MANY = '| a | b | c |\n|---|:-:|--:|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n| 7 | 8 | 9 |';
const firstCells = text => raws(text).map(row => row[0]).join('');
const header = text => raws(text)[0].join('');

test('一次處理多列', () => {
  assert.equal(firstCells(edit(MANY, table => rowChanges.move(table, [1, 3], 3))), 'a417');
  assert.equal(firstCells(edit(MANY, table => rowChanges.move(table, [2, 3], 1))), 'a471');
  assert.equal(firstCells(edit(MANY, table => rowChanges.duplicate(table, [1, 2]))), 'a14147');
  assert.equal(edit(MANY, table => rowChanges.remove(table, [1, 2, 3])), '| a | b | c |\n|---|:-:|--:|');
  assert.equal(firstCells(edit(MANY, table => rowChanges.arrange(table, [0, 3, 2, 1]))), 'a741');
  assert.equal(rowChanges.move(parseTable(MANY), [1, 2], 2), null);
});

test('一次處理多欄，對齊跟著移動', () => {
  const moved = edit(MANY, table => columnChanges.move(table, [0, 1], 3));
  assert.equal(header(moved), 'cab');
  assert.deepEqual(parseTable(moved).aligns, ['right', '', 'center']);
  assert.equal(header(edit(MANY, table => columnChanges.duplicate(table, [0, 2]))), 'abcac');
  assert.equal(header(edit(MANY, table => columnChanges.remove(table, [0, 2]))), 'b');
  assert.deepEqual(parseTable(edit(MANY, table => columnChanges.align(table, [0, 2], 'left'))).aligns, ['left', 'center', 'left']);
});

test('寫入多個儲存格，超出最後一列時新增列，其他文字不變', () => {
  const source = '|a  |  b|\n|-|-|\n|1|   |';
  const edits = [{ r: 0, c: 0, text: 'x|y' }, { r: 1, c: 0, text: '' }, { r: 1, c: 1, text: '2\n3' }, { r: 3, c: 1, text: 'z' }];
  assert.equal(edit(source, table => cellChanges.write(table, edits)), '|x\\|y  |  b|\n|-|-|\n|| 2<br>3 |\n|  |  |\n|  | z |');
  assert.equal(cellChanges.write(parseTable(source), [{ r: 1, c: 0, text: '1' }]), null);
  assert.deepEqual(raws(edit('a | b\n--- | ---\n1 | 2', table => cellChanges.write(table, [{ r: 1, c: 0, text: '' }, { r: 1, c: 1, text: '' }]))), [['a', 'b'], ['', '']]);
});

test('排序：全部是數字時比大小，否則依文字；標題不動，相同時維持原順序', () => {
  assert.deepEqual(sortedRows(['3', '12', '5'], 'asc'), [0, 1, 3, 2]);
  assert.deepEqual(sortedRows(['3', '12', '5'], 'desc'), [0, 2, 3, 1]);
  assert.deepEqual(sortedRows(['3', '', '1'], 'asc'), [0, 3, 1, 2]);
  assert.deepEqual(sortedRows(['b', 'a', 'b'], 'asc'), [0, 2, 1, 3]);
  assert.deepEqual(sortedRows([], 'asc'), [0]);
});
