import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySuggestion, formatCondition, formatFilter, formatSort, parseCondition, parseFilter, parseSort, suggestRule, suggestionChangesText } from '../src/filter/rule-text.js';

const NAMES = ['名', '名稱', '完整 名稱', '狀態'];
const ROWS = [
  { cells: ['a', 'Apple', 'x', '完成'] },
  { cells: ['b', 'Banana', 'y', '進行中'] },
  { cells: ['c', 'apple pie', 'z', '完成'] },
  { cells: ['d', '', 'w', ''] }
];
const filterOptions = { kind: 'filter', names: NAMES, rows: ROWS };
const labels = (result) => result.items.map(item => item.label);

test('篩選條件格式化成一行文字', () => {
  assert.equal(formatFilter({ column: 1, operator: 'contains', value: 'abc' }, NAMES), '名稱 ~ abc');
  assert.equal(formatFilter({ column: 3, operator: 'not_equals', value: '完成' }, NAMES), '狀態 != 完成');
  assert.equal(formatFilter({ column: 1, operator: 'empty', value: '' }, NAMES), '名稱 =');
  assert.equal(formatFilter({ column: 1, operator: 'not_empty', value: 'x' }, NAMES), '名稱 !=');
  assert.equal(formatFilter({ column: 1, operator: 'contains', value: '' }, NAMES), '名稱 ~');
});

test('解析篩選文字：六種符號', () => {
  assert.deepEqual(parseFilter('名稱 ~ abc', NAMES), { column: 1, operator: 'contains', value: 'abc' });
  assert.deepEqual(parseFilter('名稱 !~ abc', NAMES), { column: 1, operator: 'not_contains', value: 'abc' });
  assert.deepEqual(parseFilter('狀態 = 完成', NAMES), { column: 3, operator: 'equals', value: '完成' });
  assert.deepEqual(parseFilter('狀態 != 完成', NAMES), { column: 3, operator: 'not_equals', value: '完成' });
});

test('= 與 != 後面不填值表示為空、不為空', () => {
  assert.deepEqual(parseFilter('名稱 =', NAMES), { column: 1, operator: 'empty', value: '' });
  assert.deepEqual(parseFilter('名稱 = ', NAMES), { column: 1, operator: 'empty', value: '' });
  assert.deepEqual(parseFilter('名稱!=', NAMES), { column: 1, operator: 'not_empty', value: '' });
  assert.deepEqual(parseFilter('名稱 =空', NAMES), { column: 1, operator: 'equals', value: '空' });
  assert.deepEqual(parseFilter(formatFilter({ column: 1, operator: 'not_empty', value: '' }, NAMES), NAMES), { column: 1, operator: 'not_empty', value: '' });
});

test('輸入到 = 時以為空生效，空白後仍列出已有的值', () => {
  assert.deepEqual(labels(suggestRule('狀態 = ', filterOptions)), ['完成', '進行中']);
  assert.equal(parseFilter('狀態 = ', NAMES).operator, 'empty');
  assert.equal(parseFilter('狀態 = 完', NAMES).operator, 'equals');
});

test('解析篩選文字：欄名取最長相符、可含空白、符號可緊貼欄名', () => {
  assert.equal(parseFilter('名稱~a', NAMES).column, 1);
  assert.equal(parseFilter('名 ~ a', NAMES).column, 0);
  assert.equal(parseFilter('完整 名稱 = x', NAMES).column, 2);
});

test('無法解析時回傳 null', () => {
  assert.equal(parseFilter('不存在 ~ a', NAMES), null);
  assert.equal(parseFilter('名稱 abc', NAMES), null);
  assert.equal(parseFilter('名稱x ~ a', NAMES), null);
  assert.equal(parseFilter('', NAMES), null);
});

test('排序條件格式化與解析', () => {
  assert.equal(formatSort({ column: 1, direction: 'asc' }, NAMES), '名稱 ↑');
  assert.equal(formatSort({ column: 3, direction: 'desc' }, NAMES), '狀態 ↓');
  assert.deepEqual(parseSort('名稱 ↓', NAMES), { column: 1, direction: 'desc' });
  assert.deepEqual(parseSort('完整 名稱↑', NAMES), { column: 2, direction: 'asc' });
  assert.equal(parseSort('名稱', NAMES), null);
  assert.equal(parseSort('名稱 ~', NAMES), null);
});

test('建議：先列欄名，開頭相符的排前面', () => {
  assert.deepEqual(labels(suggestRule('名', filterOptions)), ['名', '名稱', '完整 名稱']);
  assert.deepEqual(labels(suggestRule('稱', filterOptions)), ['名稱', '完整 名稱']);
  assert.deepEqual(labels(suggestRule('', filterOptions)), NAMES);
  assert.equal(suggestRule('名稱', filterOptions).items[0].insert, '名稱 ');
});

test('建議：欄名之後列比較符號，依已輸入的字元過濾', () => {
  assert.deepEqual(labels(suggestRule('名稱 ', filterOptions)), ['!~', '!=', '>=', '<=', '>', '<', '~', '=']);
  assert.deepEqual(labels(suggestRule('名稱 >', filterOptions)), ['>=', '>']);
  assert.deepEqual(labels(suggestRule('名稱 =', filterOptions)), ['=']);
  assert.deepEqual(labels(suggestRule('名稱 !', filterOptions)), ['!~', '!=']);
});

test('建議：符號之後列該欄已有的值', () => {
  const result = suggestRule('名稱 ~ app', filterOptions);
  assert.deepEqual(labels(result), ['Apple', 'apple pie']);
  assert.equal(applySuggestion('名稱 ~ app', result.start, result.items[1]), '名稱 ~ apple pie');
  assert.deepEqual(labels(suggestRule('狀態 = ', filterOptions)), ['完成', '進行中']);
});

test('建議：排序在欄名之後列方向', () => {
  const options = { kind: 'sort', names: NAMES };
  assert.deepEqual(labels(suggestRule('名稱 ', options)), ['↑', '↓']);
  assert.deepEqual(suggestRule('名稱 ↑', options).items, []);
});

test('Tab 依序填入：欄名 → 符號 → 值', () => {
  let text = '狀';
  let result = suggestRule(text, filterOptions);
  text = applySuggestion(text, result.start, result.items[0]);
  assert.equal(text, '狀態 ');
  result = suggestRule(text, filterOptions);
  text = applySuggestion(text, result.start, result.items.find(item => item.label === '='));
  assert.equal(text, '狀態 = ');
  result = suggestRule(text, filterOptions);
  text = applySuggestion(text, result.start, result.items[0]);
  assert.equal(text, '狀態 = 完成');
  assert.deepEqual(parseFilter(text, NAMES), { column: 3, operator: 'equals', value: '完成' });
});

test('欄名不分大小寫，解析結果用實際欄名的索引', () => {
  assert.deepEqual(parseFilter('STATUS ~ a', ['id', 'Status']), { column: 1, operator: 'contains', value: 'a' });
  assert.deepEqual(parseSort('status ↓', ['id', 'Status']), { column: 1, direction: 'desc' });
});

test('欄名重複時保留條件原本的欄位', () => {
  const names = ['備註', '名稱', '備註'];
  assert.equal(parseFilter('備註 ~ a', names).column, 0);
  assert.equal(parseFilter('備註 ~ a', names, 2).column, 2);
  assert.equal(parseSort('備註 ↑', names, 2).column, 2);
});

test('比較符號：>= 與 <= 優先於 > 與 <', () => {
  assert.deepEqual(parseFilter('狀態 > 3', NAMES), { column: 3, operator: 'greater', value: '3' });
  assert.deepEqual(parseFilter('狀態 >= 3', NAMES), { column: 3, operator: 'greater_equal', value: '3' });
  assert.deepEqual(parseFilter('狀態 < 3', NAMES), { column: 3, operator: 'less', value: '3' });
  assert.deepEqual(parseFilter('狀態<=3', NAMES), { column: 3, operator: 'less_equal', value: '3' });
  assert.equal(formatFilter({ column: 3, operator: 'greater_equal', value: '10' }, NAMES), '狀態 >= 10');
});

test('值只去掉符號後的一個空白，其餘空白保留', () => {
  assert.equal(parseFilter('名稱 =  A ', NAMES).value, ' A ');
  assert.equal(parseFilter('名稱 ~abc', NAMES).value, 'abc');
  const rule = { column: 1, operator: 'equals', value: ' A' };
  assert.deepEqual(parseFilter(formatFilter(rule, NAMES), NAMES), { column: 1, operator: 'equals', value: ' A' });
});

test('沒有欄位的新條件格式化成空字串', () => {
  assert.equal(formatFilter({ column: null, operator: 'contains', value: '' }, NAMES), '');
  assert.equal(formatSort({ column: null, direction: 'asc' }, NAMES), '');
});

test('填入建議不改變文字時 Tab 不攔截', () => {
  const done = suggestRule('名稱 ~', filterOptions);
  assert.equal(suggestionChangesText('名稱 ~', done.start, done.items[0]), false);
  const column = suggestRule('名', filterOptions);
  assert.equal(suggestionChangesText('名', column.start, column.items[1]), true);
  const operator = suggestRule('名稱 ', filterOptions);
  assert.equal(suggestionChangesText('名稱 ', operator.start, operator.items[0]), true);
});

test('組合條件：以 AND、OR 連接，只認大寫且前後要有空白', () => {
  assert.deepEqual(parseCondition('名稱 ~ a AND 狀態 = 完成 OR 狀態 =', NAMES), { terms: [
    { column: 1, operator: 'contains', value: 'a', join: '' },
    { column: 3, operator: 'equals', value: '完成', join: 'AND' },
    { column: 3, operator: 'empty', value: '', join: 'OR' }
  ] });
  assert.deepEqual(parseCondition('名稱 ~ a and b', NAMES).terms, [{ column: 1, operator: 'contains', value: 'a and b', join: '' }]);
  assert.deepEqual(parseCondition('名稱 ~ aANDb', NAMES).terms, [{ column: 1, operator: 'contains', value: 'aANDb', join: '' }]);
});

test('組合條件：值含 AND、OR 時前面加反斜線跳脫，解析後還原', () => {
  const terms = [{ column: 1, operator: 'contains', value: 'Tom AND Jerry OR x', join: '' }, { column: 3, operator: 'equals', value: '完成', join: 'OR' }];
  const text = formatCondition(terms, NAMES);
  assert.equal(text, '名稱 ~ Tom \\AND Jerry \\OR x OR 狀態 = 完成');
  assert.deepEqual(parseCondition(text, NAMES).terms, terms);
});

test('組合條件：任一段無法解析時整串無效', () => {
  assert.equal(parseCondition('名稱 ~ a AND 不存在 = b', NAMES), null);
  assert.equal(parseCondition('名稱 ~ a OR ', NAMES), null);
  assert.equal(parseCondition('', NAMES), null);
});

test('組合條件：格式化與解析互為反向，欄位已刪除時以原欄名輸出且無法解析', () => {
  const text = '名稱 ~ a AND 狀態 != OR 完整 名稱 >= 3';
  assert.equal(formatCondition(parseCondition(text, NAMES).terms, NAMES), text);
  const terms = [{ column: 1, operator: 'contains', value: 'a', join: '' }, { column: null, missing: '舊欄', operator: 'equals', value: 'b', join: 'OR' }];
  assert.equal(formatCondition(terms, NAMES), '名稱 ~ a OR 舊欄 = b');
  assert.equal(parseCondition(formatCondition(terms, NAMES), NAMES), null);
  assert.equal(formatCondition([], NAMES), '');
});

test('組合條件：重複欄名依各段原本的欄位', () => {
  const names = ['備註', '名稱', '備註'];
  assert.deepEqual(parseCondition('備註 ~ a OR 備註 ~ b', names, [2, 0]).terms.map(term => term.column), [2, 0]);
});

test('建議：組合條件只看最後一個 AND、OR 之後的段落', () => {
  const columns = suggestRule('名稱 ~ a AND 狀', filterOptions);
  assert.deepEqual(labels(columns), ['狀態']);
  assert.equal(applySuggestion('名稱 ~ a AND 狀', columns.start, columns.items[0]), '名稱 ~ a AND 狀態 ');
  const values = suggestRule('名稱 ~ a OR 狀態 = 進', filterOptions);
  assert.equal(applySuggestion('名稱 ~ a OR 狀態 = 進', values.start, values.items[0]), '名稱 ~ a OR 狀態 = 進行中');
  assert.deepEqual(labels(suggestRule('名稱 ~ a AND ', filterOptions)), NAMES);
});
