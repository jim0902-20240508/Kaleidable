import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLineRules, hiddenLineRanges, parseLineRules, sortSections } from '../src/markdown/line-filter.js';

const text = ['# 乙', '內容 abc', '', '## 子', '```', 'xyz', '```', '# 甲', '內容 def'].join('\n');
const hidden = filter => hiddenLineRanges(text, parseLineRules(filter).rules);

test('沒寫章節的條件篩選行，保留上層標題與整個代碼塊', () => {
  assert.deepEqual(hidden('~ xyz'), [[2, 3], [8, 9]]);
});

test('章節條件依章節路徑顯示整章', () => {
  assert.deepEqual(hidden('section ~ 甲'), [[1, 7]]);
  assert.deepEqual(hidden('section ~ 乙'), [[8, 9]]);
});

test('停用的條件不套用，寫回保持原樣', () => {
  assert.deepEqual(hidden('# ~ xyz'), []);
  const { rules, unmatched } = parseLineRules('~ a AND section != b;# !~ c');
  assert.equal(formatLineRules(rules, unmatched), '~ a AND section != b;# !~ c');
});

test('依標題排序同層章節，空排留在原位置', () => {
  const sorted = sortSections('前言\n# b\n1\n\n# a\n## d\n## c\n', 'asc');
  assert.equal(sorted, '前言\n# a\n\n## c\n## d\n# b\n1\n');
});
