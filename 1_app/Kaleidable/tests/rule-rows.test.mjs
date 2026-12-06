import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatFilterList, formatSortList, joinRuleList, parseFilterList, parseSortList, splitRuleList, unmatchedItems } from '../src/filter/rule-text.js';
import { formatTableRow, fileRow, tableSettings } from '../src/filter/settings.js';

const NAMES = ['章節', '術語', '備註'];

test('規則清單以 ; 分隔，值裡的 ; 與 \\ 跳脫後可往返', () => {
  const items = ['備註 = a;b', '術語 ~ c\\d', '章節 ↑'];
  const text = joinRuleList(items);
  assert.equal(text, '備註 = a\\;b;術語 ~ c\\\\d;章節 ↑');
  assert.deepEqual(splitRuleList(text), items);
  assert.deepEqual(splitRuleList(' a ; ;b '), ['a', 'b']);
});

test('排序清單：# 開頭為停用，欄名不存在的略過，格式化後可往返', () => {
  const sorts = parseSortList('章節 ↑;# 術語 ↓;不存在 ↑', NAMES);
  assert.deepEqual(sorts, [{ column: 0, direction: 'asc', enabled: true }, { column: 1, direction: 'desc', enabled: false }]);
  assert.equal(formatSortList(sorts, NAMES), '章節 ↑;# 術語 ↓');
  assert.equal(formatSortList([{ column: null, direction: 'asc' }], NAMES), '');
});

test('篩選清單：含 AND、OR 與空值，停用與跳脫可往返，空條件略過', () => {
  const text = '備註 = a\\;b AND 術語 ~ x OR 章節 =;# 備註 !=';
  const filters = parseFilterList(text, NAMES);
  assert.deepEqual(filters.map(rule => rule.enabled), [true, false]);
  assert.equal(filters[0].terms[0].value, 'a;b');
  assert.equal(formatFilterList([...filters, { terms: [], enabled: true }], NAMES), text);
});

test('表格設定列序列化成 CSV 欄位，null 寫空白', () => {
  assert.deepEqual(formatTableRow({ file: 'a', hidden: ['章節', '術語'], group: null, widths: [['章節', 120], ['術語', 'auto-td']], typeWidths: [['number', 'auto-td']], unfolded: ['章節'], display: [['用時', '{M}m']], typeDisplay: [['date', '{YYYY} 年']], sorts: '章節 ↑', filters: null }), ['a', '章節;術語', '', '章節:120;術語:auto-td', 'number:auto-td', '章節', '用時:{M}m', 'date:{YYYY} 年', '章節 ↑', '', '']);
  assert.deepEqual(formatTableRow({ file: '', hidden: null, group: null, widths: [], sorts: null, filters: null }), ['', '', '', '', '', '', '', '', '', '', '']);
});

test('表格設定列的欄名含 ; 時跳脫', () => {
  const row = formatTableRow({ file: 'a', hidden: ['x;y'], group: null, widths: [['x;y', 120]], typeWidths: [], sorts: null, filters: null });
  assert.deepEqual([row[1], row[5]], ['x\\;y', 'x\\;y:120']);
});

test('顯示格式寫回：更新或加入該欄，樣板為空時移除，keepEmpty 時保留空樣板', () => {
  const display = [['用時', '{M}m'], ['日期', '{YYYY}']];
  assert.deepEqual(fileRow.mergeDisplay(display, '用時', '{h}'), [['日期', '{YYYY}'], ['用時', '{h}']]);
  assert.deepEqual(fileRow.mergeDisplay(display, '用時', ''), [['日期', '{YYYY}']]);
  assert.deepEqual(fileRow.mergeDisplay(display, '用時', '', { keepEmpty: true }), [['日期', '{YYYY}'], ['用時', '']]);
  assert.deepEqual(fileRow.mergeDisplay(null, '新', '{M}m'), [['新', '{M}m']]);
});

test('寫回檔案列：更新第一個相符的列，沒有時附加新列', () => {
  const rows = [{ file: '', group: 'x' }, { file: 'Notes', sorts: 'x' }, { file: 'notes', sorts: 'y' }];
  assert.deepEqual(fileRow.upsert(rows, 'notes', { sorts: 'z' })[2], { file: 'notes', sorts: 'z' });
  assert.deepEqual(fileRow.upsert(rows, 'NOTES', { sorts: 'z' })[1], { file: 'Notes', sorts: 'z' });
  const appended = fileRow.upsert(rows, 'NOTES', { sorts: 'z' }, { ignoreCase: false });
  assert.equal(appended.length, 4);
  assert.deepEqual(appended[3], { file: 'NOTES', hidden: null, group: null, widths: [], typeWidths: [], unfolded: null, display: [], typeDisplay: [], sorts: 'z', filters: null, tagOrder: [] });
});

test('拖曳欄寬合併進該列的 widths，同名欄取代', () => {
  assert.deepEqual(fileRow.mergeSize([['章節', 'auto-td'], ['術語', 100]], '術語', 180), [['章節', 'auto-td'], ['術語', 180]]);
  assert.deepEqual(fileRow.mergeSize(undefined, '章節', 90), [['章節', 90]]);
  assert.deepEqual(fileRow.mergeSize([['章節', 90]], '章節', null), []);
});

test('比對不到欄名的排序、篩選原文會保留，寫回時附在後面，停用標記與跳脫不變', () => {
  const sortText = '章節 ↑;# 舊欄 ↓';
  assert.deepEqual(unmatchedItems.sort(sortText, NAMES), ['# 舊欄 ↓']);
  assert.equal(formatSortList(parseSortList(sortText, NAMES), NAMES, unmatchedItems.sort(sortText, NAMES)), sortText);
  const filterText = '術語 ~ x;舊欄 = a\\;b';
  const unmatched = unmatchedItems.filter(filterText, NAMES);
  assert.deepEqual(unmatched, ['舊欄 = a;b']);
  assert.equal(formatFilterList(parseFilterList(filterText, NAMES), NAMES, unmatched), filterText);
  assert.equal(formatFilterList([], NAMES, unmatched), '舊欄 = a\\;b');
});

test('tableSettings.unmatched 取該檔案生效列的未比對規則，- 與空白視為沒有', () => {
  const columns = NAMES.map(name => ({ name, type: 'text' }));
  const rows = [{ file: 'a', sorts: '舊欄 ↑', filters: '-' }, { file: '', sorts: null, filters: '舊欄 = 1' }];
  assert.deepEqual(tableSettings.unmatched(rows, 'D:/x/a.csv', columns), { sorts: ['舊欄 ↑'], filters: [] });
  assert.deepEqual(tableSettings.unmatched(rows, 'D:/x/b.csv', columns), { sorts: [], filters: ['舊欄 = 1'] });
});
