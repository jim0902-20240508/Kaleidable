import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentTypes, expectedMtimeFor } from '../src/tabs/document-types.js';

function setup() {
  const calls = [];
  const record = name => (...args) => {
    calls.push([name, ...args]);
    return name;
  };
  const api = { load: record('load'), save: record('save'), loadText: record('loadText'), saveText: record('saveText') };
  const typeOf = createDocumentTypes({ api, tableFromData: data => ({ table: data }), tableToData: content => content.table });
  return { typeOf, calls };
}

const tableData = { columns: [{ name: '名稱' }], rows: [['a']] };

test('依副檔名取得類型，不分大小寫；資料夾名稱的點不算副檔名', () => {
  const { typeOf } = setup();
  assert.equal(typeOf('D:\\notes\\a.MD').kind, 'text');
  assert.equal(typeOf('D:/notes/a.csv').kind, 'table');
  assert.equal(typeOf('D:/notes.md/a'), null);
  assert.equal(typeOf('D:/notes/a.txt'), null);
  assert.equal(typeOf('D:/notes/a.constructor'), null);
  assert.equal(typeOf(''), null);
});

test('同一類型每次都回傳同一個物件，改名後可直接比較', () => {
  const { typeOf } = setup();
  assert.equal(typeOf('a.md'), typeOf('b.md'));
  assert.notEqual(typeOf('a.md'), typeOf('a.csv'));
});

test('讀檔與存檔使用各類型的 API', () => {
  const { typeOf, calls } = setup();
  typeOf('a.csv').load('a.csv');
  typeOf('a.csv').save('a.csv', { table: tableData }, '1');
  typeOf('a.md').load('a.md');
  typeOf('a.md').save('a.md', '內容\n', null);
  assert.deepEqual(calls, [
    ['load', 'a.csv'],
    ['save', 'a.csv', tableData, { expectedMtime: '1' }],
    ['loadText', 'a.md'],
    ['saveText', 'a.md', '內容\n', null],
  ]);
});

test('md 只有在存檔或暫存時才轉成文字', () => {
  const { typeOf } = setup();
  let converted = 0;
  const content = { toString: () => { converted += 1; return '內容'; } };
  const pending = { path: 'a.md', content };
  assert.equal(converted, 0);
  assert.deepEqual(typeOf('a.md').toData(pending.content), { text: '內容' });
  assert.equal(converted, 1);
});

test('暫存格式：原有的表格格式仍可讀取，格式與類型不符時不還原', () => {
  const { typeOf } = setup();
  const csv = typeOf('a.csv');
  const md = typeOf('a.md');
  assert.equal(csv.isData(tableData), true);
  assert.equal(md.isData({ text: '' }), true);
  assert.equal(csv.isData({ text: '' }), false);
  assert.equal(md.isData(tableData), false);
  for (const data of [null, undefined, {}, { text: 1 }, { columns: [] }]) {
    assert.equal(csv.isData(data), false);
    assert.equal(md.isData(data), false);
  }
  assert.deepEqual(csv.fromData(tableData), { table: tableData });
  assert.equal(md.fromData({ text: 'a' }), 'a');
});

test('md 暫存與檔案相同時視為沒有修改，csv 的行為不變', () => {
  const { typeOf } = setup();
  assert.equal(typeOf('a.md').isSame({ text: 'a' }, { text: 'a', mtime: '1' }), true);
  assert.equal(typeOf('a.md').isSame({ text: 'a' }, { text: 'b' }), false);
  assert.equal(typeOf('a.csv').isSame(tableData, tableData), false);
});

test('md 一律檢查修改時間，csv 只在自動儲存關閉時檢查；選擇覆蓋時都不檢查', () => {
  const { typeOf } = setup();
  const csv = typeOf('a.csv');
  const md = typeOf('a.md');
  assert.equal(expectedMtimeFor(md, '1', { autoSave: true, overwrite: false }), '1');
  assert.equal(expectedMtimeFor(md, '1', { autoSave: false, overwrite: false }), '1');
  assert.equal(expectedMtimeFor(csv, '1', { autoSave: true, overwrite: false }), null);
  assert.equal(expectedMtimeFor(csv, '1', { autoSave: false, overwrite: false }), '1');
  assert.equal(expectedMtimeFor(md, '1', { autoSave: false, overwrite: true }), null);
  assert.equal(expectedMtimeFor(csv, '1', { autoSave: false, overwrite: true }), null);
});
