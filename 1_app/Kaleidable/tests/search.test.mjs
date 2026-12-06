import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeMatcher, createMatcher, replaceInCells } from '../src/search/search.js';
import { cellValue } from '../src/table/columns.js';

test('勾選欄：整格 true、false 不分大小寫轉成 1、0，部分取代的結果不會誤轉', () => {
  assert.deepEqual(['true', 'TRUE', ' True ', 'False', 'FALSE', 'tru', '', '1', 'yes'].map(value => cellValue.convertStored('checkbox', value)), ['1', '1', '1', '0', '0', 'tru', '', '1', 'yes']);
  assert.equal(cellValue.convertStored('text', 'true'), 'true');
  assert.deepEqual(['TRUE', 'fAlse', ''].map(value => cellValue.normalize('checkbox', value)), ['1', '0', '']);
  const row = { id: 1, cells: ['true', 'True', 'x'] };
  const replace = (from, to) => replaceInCells([{ row, column: 0 }, { row, column: 1 }], createMatcher(from), to, (_, value) => cellValue.convertStored('checkbox', value)).cellsByRow.get(1);
  assert.deepEqual(replace('true', '1'), ['1', '1', 'x']);
  assert.deepEqual(replace('true', 'FALSE'), ['0', '0', 'x']);
  assert.deepEqual(replace('rue', ''), ['t', 'T', 'x']);
});

test('一般搜尋不分大小寫、特殊字元照字面比對，空白也納入比對', () => {
  const matcher = createMatcher(' a.b ');
  assert.equal(matcher.test('x A.B y'), true);
  assert.equal(matcher.test('xA.By'), false);
  assert.equal(createMatcher('  ').test('a  b'), true);
  assert.equal(createMatcher(''), null);
});

test('Regex 寫錯時標記為無效，不參與篩選', () => {
  const matcher = createMatcher('a(', { regex: true });
  assert.equal(matcher.invalid, true);
  assert.equal(activeMatcher(matcher), null);
});

test('切出高亮片段，略過長度為 0 的符合', () => {
  assert.deepEqual(createMatcher('ab').segments('xABab'), [{ text: 'x', match: false }, { text: 'AB', match: true }, { text: 'ab', match: true }]);
  assert.deepEqual(createMatcher('z*', { regex: true }).segments('az'), [{ text: 'a', match: false }, { text: 'z', match: true }]);
});

test('取代：一般搜尋的 $ 照字面，Regex 可用群組', () => {
  assert.deepEqual(createMatcher('a').replace('aXa', '$1'), { value: '$1X$1', count: 2 });
  assert.deepEqual(createMatcher('(\\d+)-(\\d+)', { regex: true }).replace('1-2 3-4', '$2-$1'), { value: '2-1 4-3', count: 2 });
});

test('在指定儲存格取代，同一列多格合併成一份 cells，不改原列', () => {
  const row = { id: 1, cells: ['aa', 'ba', 'a'] };
  const { cellsByRow, count } = replaceInCells([{ row, column: 0 }, { row, column: 1 }], createMatcher('a'), 'x');
  assert.equal(count, 3);
  assert.deepEqual(cellsByRow.get(1), ['xx', 'bx', 'a']);
  assert.deepEqual(row.cells, ['aa', 'ba', 'a']);
});
