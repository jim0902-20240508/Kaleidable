import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatHeaderCell, parseHeaderCell } from '../src/schema/parse.js';

test('text 型別且沒有參數與說明時只輸出欄名', () => {
  assert.equal(formatHeaderCell({ name: '縮寫', type: 'text', options: [], description: '' }), '縮寫');
  assert.equal(formatHeaderCell({ name: '縮寫' }), '縮寫');
});

test('其他型別輸出 欄名:型別', () => {
  assert.equal(formatHeaderCell({ name: '章節', type: 'category', options: [], description: '' }), '章節:category');
});

test('有參數與說明時依序附加', () => {
  assert.equal(formatHeaderCell({ name: '狀態', type: 'select', options: ['待辦', '完成'], description: '' }), '狀態:select[待辦|完成]');
  assert.equal(formatHeaderCell({ name: '定義', type: 'longtext', options: [], description: '術語的定義' }), '定義:longtext(術語的定義)');
  assert.equal(formatHeaderCell({ name: '標籤', type: 'multiselect', options: ['a', 'b'], description: '說明' }), '標籤:multiselect[a|b](說明)');
});

test('text 型別有說明時仍寫出型別', () => {
  assert.equal(formatHeaderCell({ name: '備註', type: 'text', options: [], description: '自由填寫' }), '備註:text(自由填寫)');
});

const parseCases = [
  ['縮寫', { name: '縮寫', type: 'text', options: [], description: '' }],
  ['章節:category', { name: '章節', type: 'category', options: [], description: '' }],
  ['狀態:select[ 待辦 | 完成 |]', { name: '狀態', type: 'select', options: ['待辦', '完成'], description: '' }],
  ['定義:longtext(術語的定義)', { name: '定義', type: 'longtext', options: [], description: '術語的定義' }],
  ['時間:10:30', { name: '時間:10:30', type: 'text', options: [], description: '' }],
  ['比例:未知型別', { name: '比例:未知型別', type: 'text', options: [], description: '' }],
  ['備註:說明:text(含:冒號)', { name: '備註:說明', type: 'text', options: [], description: '含:冒號' }],
  [':category', { name: ':category', type: 'text', options: [], description: '' }],
  ['  網址:url  ', { name: '網址', type: 'url', options: [], description: '' }],
];

test('parseHeaderCell 與後端 parse_header_cell 規則一致', () => {
  parseCases.forEach(([cell, expected]) => assert.deepEqual(parseHeaderCell(cell), expected, cell));
});

test('parseHeaderCell 與 formatHeaderCell 互為反向', () => {
  ['縮寫', '章節:category', '狀態:select[待辦|完成]', '定義:longtext(術語的定義)', '標籤:multiselect[a|b](說明)'].forEach(cell => {
    assert.equal(formatHeaderCell(parseHeaderCell(cell)), cell);
  });
});

test('欄名本身像標註的 text 欄寫回時保留 :text', () => {
  const column = { name: '時間:date', type: 'text', options: [], description: '' };
  assert.equal(formatHeaderCell(column), '時間:date:text');
  assert.deepEqual(parseHeaderCell(formatHeaderCell(column)), column);
});
