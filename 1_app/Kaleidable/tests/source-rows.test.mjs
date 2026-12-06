import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canApplyColumns, fitRecords, matchRows, mergeRows } from '../src/source/source-rows.js';

const cellsOf = text => [...text].map(letter => [letter]);
const rowsOf = text => [...text].map((letter, index) => ({ id: index + 1, cells: [letter] }));
const pick = (rows, text) => [...text].map(letter => rows.find(row => row.cells[0] === letter));
const textOf = rows => rows.map(row => row.cells[0]).join('');
const idsFrom = start => () => start++;

test('matchRows：編輯、插入、刪除與重複列各自對到原列', () => {
  assert.deepEqual(matchRows(cellsOf('abc'), cellsOf('aXc')), [0, 1, 2]);
  assert.deepEqual(matchRows(cellsOf('abc'), cellsOf('abXc')), [0, 1, -1, 2]);
  assert.deepEqual(matchRows(cellsOf('abc'), cellsOf('ac')), [0, 2]);
  assert.deepEqual(matchRows(cellsOf('aaa'), cellsOf('aa')), [0, 1]);
  assert.deepEqual(matchRows([], cellsOf('ab')), [-1, -1]);
  assert.deepEqual(matchRows(cellsOf('ab'), []), []);
});

test('matchRows：同時在多處修改時以相同的列分段配對', () => {
  assert.deepEqual(matchRows(cellsOf('abcdefg'), cellsOf('aXcdfgY')), [0, 1, 2, 3, 5, 6, -1]);
  assert.deepEqual(matchRows(cellsOf('abcdef'), cellsOf('XbcNdeY')), [0, 1, 2, -1, 3, 4, 5]);
});

test('matchRows：相鄰的列同時刪除、插入與編輯時，改過的列仍對到原列', () => {
  const before = [['第6章', '甲', '98', '備註54'], ['第9章', '乙', '97', '備註81']];
  const after = [['第9章', '新', '5', '新增'], ['第6章', '甲', '98', '備註54改']];
  assert.deepEqual(matchRows(before, after), [-1, 0]);
  assert.deepEqual(matchRows([['甲', '']], [['', '']]), [0]);
});

test('matchRows：修改範圍太大時依序配對', () => {
  const before = Array.from({ length: 1100 }, (_, index) => [`a${index}`]);
  const after = Array.from({ length: 1101 }, (_, index) => [`b${index}`]);
  const matched = matchRows(before, after);
  assert.deepEqual([matched[0], matched[1099], matched[1100]], [0, 1099, -1]);
});

test('mergeRows：篩選後編輯、刪除與插入，未顯示的列不變', () => {
  const rows = rowsOf('abcdef');
  const shown = pick(rows, 'bdf');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('bXf'), idsFrom(10)).rows), 'abcXef');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('bf'), idsFrom(10)).rows), 'abcef');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('bNdf'), idsFrom(10)).rows), 'abNcdef');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('Nbdf'), idsFrom(10)).rows), 'aNbcdef');
  assert.equal(textOf(mergeRows(rows, shown, [], idsFrom(10)).rows), 'ace');
  const hidden = mergeRows(rows, shown, cellsOf('XYZ'), idsFrom(10)).rows.filter(row => [1, 3, 5].includes(row.id));
  assert.deepEqual(hidden, [rows[0], rows[2], rows[4]]);
});

test('mergeRows：排序後依畫面上的前一列放置新列，檔案順序不變', () => {
  const rows = rowsOf('abcd');
  const shown = pick(rows, 'dcba');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('dcXa'), idsFrom(10)).rows), 'aXcd');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('dca'), idsFrom(10)).rows), 'acd');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('dNcba'), idsFrom(10)).rows), 'abcdN');
  assert.equal(textOf(mergeRows(rows, shown, cellsOf('Ndcba'), idsFrom(10)).rows), 'abcNd');
});

test('mergeRows：全部取代時保留位置，沒有顯示任何列時新列加到最後', () => {
  const rows = rowsOf('abc');
  const result = mergeRows(rows, pick(rows, 'b'), cellsOf('XY'), idsFrom(10));
  assert.deepEqual(result.rows.map(row => [row.id, row.cells[0]]), [[1, 'a'], [2, 'X'], [10, 'Y'], [3, 'c']]);
  assert.deepEqual(result.shown.map(row => row.id), [2, 10]);
  assert.equal(textOf(mergeRows(rows, [], cellsOf('XY'), idsFrom(10)).rows), 'abcXY');
  assert.equal(mergeRows(rows, rows, cellsOf('abc'), idsFrom(10)).rows[1], rows[1]);
});

test('mergeRows：只轉換修改過的格子與新列，沒改的列以表格目前的內容為準', () => {
  const rows = [{ id: 1, cells: ['true', 'a'] }, { id: 2, cells: ['true', 'b'] }];
  const convert = (column, value) => (column === 0 && value === 'TRUE' ? '1' : value);
  const result = mergeRows(rows, rows, [['true', 'X'], ['TRUE', 'b'], ['TRUE', 'TRUE']], idsFrom(10), convert);
  assert.deepEqual(result.rows.map(row => row.cells), [['true', 'X'], ['1', 'b'], ['1', 'TRUE']]);
  const current = [rows[0], { id: 2, cells: ['0', 'other'] }];
  const merged = mergeRows(current, rows, [['true', 'X'], ['true', 'b']], idsFrom(10));
  assert.deepEqual(merged.rows.map(row => row.cells), [['true', 'X'], ['0', 'other']]);
  assert.equal(merged.shown[1], current[1]);
  assert.equal(mergeRows(rows, rows, rows.map(row => [...row.cells]), idsFrom(10)).rows, rows);
});

test('fitRecords：多欄略過沒有逗號的空行並保留空白列，單欄的空行是資料', () => {
  assert.deepEqual(fitRecords([['a', '1'], [''], ['', ''], ['b']], 2), [['a', '1'], ['', ''], ['b', '']]);
  assert.deepEqual(fitRecords([['a'], [''], ['']], 1), [['a'], [''], ['']]);
  assert.deepEqual(fitRecords([['a'], ['']], 2, { keepBlank: true }), [['a', ''], ['', '']]);
});

test('canApplyColumns：有列未顯示時不能增減欄位', () => {
  const check = fields => canApplyColumns({ columnCount: 2, headerCount: 2, records: [['a', 'b'], ['c']], allShown: false, ...fields });
  assert.equal(check({}), true);
  assert.equal(check({ headerCount: 1 }), false);
  assert.equal(check({ headerCount: 3 }), false);
  assert.equal(check({ records: [['a', 'b', 'c']] }), false);
  assert.equal(check({ headerCount: 3, records: [['a', 'b', 'c']], allShown: true }), true);
});
