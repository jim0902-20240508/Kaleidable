import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupProfiles, regexCheck, ruleChanges, runRules } from '../src/search/batch/rules.js';
import { ruleTables } from '../../../0_global/src/config/csv.js';

const text = (search, replace = '') => ({ type: 'text', search, replace });
const regex = (search, replace = '') => ({ type: 'regex', search, replace });

test('依序執行，後面的規則處理前面的結果', () => {
  assert.deepEqual(runRules('a', [text('a', 'bb'), text('b', 'c')]), { value: 'cc', count: 3 });
});

test('文字規則區分大小寫，逐字比對並保留頭尾空白', () => {
  assert.equal(runRules('a.b A.b axb', [text('a.b', '$1 $&')]).value, '$1 $& A.b axb');
  assert.equal(runRules('x # y#', [text(' # ', '：')]).value, 'x：y#');
  assert.equal(runRules('aaa', [text('aa', 'b')]).value, 'ba');
  assert.equal(runRules('a\\nabla', [text('\\nabla', '∇')]).value, 'a∇');
});

test('Regex 逐行比對 ^ 與 $，取代文字支援群組與跳脫字元', () => {
  assert.equal(runRules('x1\nx2', [regex('^x(\\d)$', '$1\\t')]).value, '1\t\n2\t');
  assert.equal(runRules('a\n\nb', [regex('\\n\\n', '\\n')]).value, 'a\nb');
  assert.equal(runRules('X x', [regex('x', 'y')]).value, 'X y');
  assert.equal(runRules('a', [regex('a', '\\\\n')]).value, '\\n');
});

test('每處修改套用後與 replace 相同', () => {
  [['abc', 'x*', '-'], ['foo bar', '(?<=foo )bar', '[$&|$`]'], ['x1 y2', '(?<n>\\d)', '<$<n>>'], ['aaa', 'a', '']].forEach(([source, search, replace]) => {
    assert.equal(runRules(source, [regex(search, replace)]).value, source.replace(new RegExp(search, 'gm'), replace));
  });
});

test('略過停用、沒有搜尋文字與寫錯的規則', () => {
  const broken = regex('(', 'x');
  assert.deepEqual(runRules('a(', [{ ...text('a', 'b'), enabled: false }, text('', 'x'), broken]), { value: 'a(', count: 0 });
  assert.deepEqual(regexCheck.findInvalid([broken, { ...broken, enabled: false }, text('(')]), [broken]);
  assert.deepEqual(ruleChanges('a(', broken), []);
});

test('同名規則組採用最前面的檔案，分類不同時分開', () => {
  const rule = (category, source, search) => ({ category, profile: '組', source, ...text(search) });
  const groups = groupProfiles([rule('甲', 'top', '1'), rule('甲', 'low', '2'), rule('乙', 'low', '3'), rule('甲', 'top', '4')]);
  assert.deepEqual(groups.map(({ id, source, rules }) => [id, source, rules.map(item => item.search).join('')]), [['甲/組', 'top', '14'], ['乙/組', 'low', '3']]);
});

test('內建規則檔可以讀取，反斜線與空白不變', () => {
  const rules = ruleTables.replacements(readFileSync(new URL('../src/config/replacements.csv', import.meta.url), 'utf8'));
  assert.ok(rules.some(rule => rule.type === 'text' && rule.search === '\\nabla' && rule.replace === '∇'));
  assert.ok(rules.some(rule => rule.type === 'regex' && rule.search === '\\n\\n' && rule.replace === '\\n'));
  assert.ok(rules.some(rule => rule.search === ': # '));
  assert.deepEqual(regexCheck.findInvalid(rules), []);
});
