import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileTitle, tableSettings } from '../src/filter/settings.js';

const COLUMNS = [{ name: '章節', type: 'category' }, { name: '術語', type: 'text' }, { name: '縮寫', type: 'text' }, { name: '數量', type: 'number' }];
const rule = fields => ({ file: '', hidden: null, group: null, widths: [], ...fields });
const RULES = [
  rule({ file: '《複習專區》', hidden: ['章節', '術語', '不存在'], group: '章節', widths: [['章節', 120], ['不存在', 80]] }),
  rule({ file: '全隱藏', hidden: ['章節', '術語', '縮寫', '數量'] }),
  rule({ widths: [['術語', 'auto-td'], ['章節', 200]], typeWidths: [['number', 'auto-td'], ['date', 'auto-td'], ['category', 'auto-td'], ['text', 'auto-th']] })
];

test('顯示格式：欄名優先於型別，檔案列優先於預設列，空樣板蓋過型別預設', () => {
  const columns = [{ name: '用時', type: 'duration' }, { name: '休息', type: 'duration' }, { name: '日期', type: 'date' }, { name: '名稱', type: 'text' }];
  const rules = [
    rule({ file: 'a', display: [['用時', '{M}m'], ['休息', '']] }),
    rule({ typeDisplay: [['duration', '[{h}h ][{m}m]'], ['date', '{YYYY} 年']], display: [['用時', '{h}']] })
  ];
  assert.deepEqual(tableSettings.resolve(rules, 'a.csv', columns).display, { 0: '{M}m', 2: '{YYYY} 年' });
  assert.deepEqual(tableSettings.resolve(rules, 'b.csv', columns).display, { 0: '{h}', 1: '[{h}h ][{m}m]', 2: '{YYYY} 年' });
  assert.equal(tableSettings.typeDisplay(rules, 'a.csv', 'duration'), '[{h}h ][{m}m]');
  assert.equal(tableSettings.typeDisplay(rules, 'a.csv', 'number'), '');
});

test('fileTitle 取去副檔名的檔名，支援兩種斜線', () => {
  assert.equal(fileTitle('D:\\筆記\\《複習專區》.csv'), '《複習專區》');
  assert.equal(fileTitle('C:/a/b.c.csv'), 'b.c');
  assert.equal(fileTitle('.csv'), '.csv');
});

test('檔案列的值優先，空白格沿用 file 留空的預設列，欄名轉成索引並略過未知欄名', () => {
  assert.deepEqual(tableSettings.resolve(RULES, 'D:/任何/《複習專區》.csv', COLUMNS), {
    hidden: [0, 1],
    groupBy: 0,
    widths: { 0: 120, 1: 'auto-td', 2: 'auto-th', 3: 'auto-td' },
    unfolded: [],
    display: {},
    sorts: null,
    filters: null
  });
});

test('沒有對應檔名時只用預設列，沒寫到的欄依 type_widths 決定欄寬，都沒寫時依表頭', () => {
  assert.deepEqual(tableSettings.resolve(RULES, 'D:/其他.csv', COLUMNS), { hidden: [], groupBy: null, widths: { 0: 200, 1: 'auto-td', 2: 'auto-th', 3: 'auto-td' }, unfolded: [], display: {}, sorts: null, filters: null });
  assert.deepEqual(tableSettings.resolve([], 'D:/其他.csv', COLUMNS), { hidden: [], groupBy: null, widths: { 0: 'auto-th', 1: 'auto-th', 2: 'auto-th', 3: 'auto-th' }, unfolded: [], display: {}, sorts: null, filters: null });
  assert.deepEqual(Object.values(tableSettings.resolve([rule({ typeWidths: [['text', 90]] }), rule({ typeWidths: [['text', 'auto-td'], ['number', 70]] })], 'x.csv', COLUMNS).widths), ['auto-th', 90, 90, 70]);
});

test('全部隱藏時保留第一欄', () => {
  assert.deepEqual(tableSettings.resolve(RULES, '全隱藏.csv', COLUMNS).hidden, [1, 2, 3]);
});

test('前面的列優先：多個檔案列與預設列逐欄取第一個有填的值', () => {
  const rules = [rule({ file: 'a', group: '術語' }), rule({ file: 'a', group: '章節' }), rule({ hidden: ['章節'] }), rule({ hidden: [] })];
  const settings = tableSettings.resolve(rules, 'a.csv', COLUMNS);
  assert.deepEqual([settings.groupBy, settings.hidden], [1, [0]]);
});

test('檔名完全相符優先，否則不分大小寫比對', () => {
  const rules = [rule({ file: 'Notes', group: '章節' }), rule({ file: 'notes', group: '術語' })];
  assert.equal(tableSettings.resolve(rules, 'D:/x/notes.csv', COLUMNS).groupBy, 1);
  assert.equal(tableSettings.resolve([rule({ file: 'Notes', group: '章節' })], 'D:/x/NOTES.csv', COLUMNS).groupBy, 0);
});

test('區分大小寫的平台上只接受完全相符的檔名', () => {
  const rules = [rule({ file: 'Notes', group: '章節' })];
  assert.equal(tableSettings.resolve(rules, '/x/notes.csv', COLUMNS, { ignoreCase: false }).groupBy, null);
  assert.equal(tableSettings.resolve(rules, '/x/Notes.csv', COLUMNS, { ignoreCase: false }).groupBy, 0);
});

test('內建 tables.csv 的標題列', () => {
  const lines = readFileSync(new URL('../src/config/tables.csv', import.meta.url), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  assert.equal(lines[0], 'file,hidden,group,widths,type_widths,unfolded,sorts,filters');
});

test('sorts、filters 依欄名解析，停用標記保留，欄名不存在的略過，空白沿用預設列', () => {
  const rules = [rule({ file: 'a', sorts: '章節 ↑;# 術語 ↓;不存在 ↑' }), rule({ filters: '數量 >= 3 AND 縮寫 = OR 術語 ~ x;# 縮寫 !=' })];
  const settings = tableSettings.resolve(rules, 'a.csv', COLUMNS);
  assert.deepEqual(settings.sorts, [{ column: 0, direction: 'asc', enabled: true }, { column: 1, direction: 'desc', enabled: false }]);
  assert.deepEqual(settings.filters.map(item => [item.terms.map(term => [term.column, term.operator, term.join]), item.enabled]), [
    [[[3, 'greater_equal', ''], [2, 'empty', 'AND'], [1, 'contains', 'OR']], true],
    [[[2, 'not_empty', '']], false]
  ]);
});

test('檔案列寫 - 表示明確清空，不沿用預設列的規則', () => {
  const rules = [rule({ file: 'a', sorts: '-', filters: '-' }), rule({ sorts: '章節 ↑', filters: '數量 >= 3' })];
  const settings = tableSettings.resolve(rules, 'a.csv', COLUMNS);
  assert.deepEqual([settings.sorts, settings.filters], [[], []]);
});

test('不摺疊的欄以欄名指定，* 為全部，檔案列的 - 蓋過預設列', () => {
  const rules = [rule({ file: 'a', unfolded: ['術語', '不存在'] }), rule({ file: 'b', unfolded: ['-'] }), rule({ unfolded: ['*'] })];
  const unfolded = file => tableSettings.resolve(rules, `${file}.csv`, COLUMNS).unfolded;
  assert.deepEqual(unfolded('a'), [1]);
  assert.deepEqual(unfolded('b'), []);
  assert.deepEqual(unfolded('c'), [0, 1, 2, 3]);
});
