import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestCellValue, toggleCellTags } from '../src/edit/cell-suggest.js';

const row = (id, ...cells) => ({ id, cells });
const labels = result => result.items.map(item => item.label);
const checked = result => result.items.filter(item => item.checked).map(item => item.label);
const rows = [row(1, '標籤10'), row(2, '標籤1;標籤2'), row(3, '標籤1;標籤2;標籤3'), row(4, '')];
const ALL = ['標籤1', '標籤2', '標籤3', '標籤10'];

for (const type of ['select', 'multiselect']) {
  const column = { type, options: [] };

  test(`${type}：列出目前檔案的標籤並依名稱排序`, () => {
    assert.deepEqual(labels(suggestCellValue('', column, rows, 0)), ALL);
  });

  test(`${type}：已選的標籤標示為勾選，位置不變`, () => {
    const result = suggestCellValue('標籤3;標籤1;', column, rows, 0);
    assert.deepEqual(labels(result), ALL);
    assert.deepEqual(checked(result), ['標籤1', '標籤3']);
    assert.deepEqual(checked(suggestCellValue('標籤1; 標籤3', column, rows, 0)), ['標籤1', '標籤3']);
  });

  test(`${type}：依最後一段文字篩選，這一格的新標籤也列出`, () => {
    assert.deepEqual(labels(suggestCellValue('標籤1;籤3', column, rows, 0)), ['標籤3']);
    assert.deepEqual(labels(suggestCellValue('新的;', column, rows, 0)), ['新的', ...ALL].sort(new Intl.Collator('zh-Hant', { numeric: true }).compare));
    assert.deepEqual(labels(suggestCellValue('不存在', column, rows, 0)), []);
  });
}

test('標題列選項也列入', () => {
  assert.ok(labels(suggestCellValue('', { type: 'select', options: ['待辦'] }, rows, 0)).includes('待辦'));
});

test('最多列出 50 項，已勾選的一定列出', () => {
  const options = Array.from({ length: 80 }, (_, index) => `t${index + 1}`);
  const result = suggestCellValue('t80;t79;', { type: 'select', options }, [], 0);
  assert.equal(result.items.length, 50);
  assert.deepEqual(checked(result), ['t79', 't80']);
  assert.equal(suggestCellValue(`${options.join(';')};`, { type: 'select', options }, [], 0).items.length, 80);
});

test('批次加入與移除標籤，結果依名稱排序', () => {
  assert.equal(toggleCellTags('', ['標籤10', '標籤2'], true, ALL), '標籤2;標籤10;');
  assert.equal(toggleCellTags('標籤1;標籤2;標籤3;', ['標籤1', '標籤3'], false, ALL), '標籤2;');
  assert.equal(toggleCellTags('標籤1', ['標籤1'], false, ALL), '');
});

test('切換時移除未完成的篩選文字，保留已完成的新標籤', () => {
  assert.equal(toggleCellTags('標籤1;籤3', ['標籤3'], true, ALL), '標籤1;標籤3;');
  assert.equal(toggleCellTags('新的;籤3', ['標籤3'], true, ALL).split(';').sort().join(), ['', '新的', '標籤3'].sort().join());
});
