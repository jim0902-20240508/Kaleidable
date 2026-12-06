import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher } from '../src/search/search.js';

function apply(source, changes) {
  return changes.reduceRight((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), source);
}

test('逐處取代的結果與 replace 相同', () => {
  const cases = [
    ['a b A', 'a', 'x', false],
    ['a.b a.b', 'a.b', '$1 $& $$', false],
    ['x1 y22', '([a-z])(\\d+)', '$2$1', true],
    ['x1 y22', '(?<name>\\d+)', '<$<name>>', true],
    ['foo bar', '(?<=foo )bar', '[$&|$`]', true],
    ['a\nb\na', 'a\\n', '-', true],
    ['aaa', 'a', '', true],
    ['abc', '', 'x', true],
    ['abc', 'x*', '-', true],
    ['aa', 'a', '', true],
    ['none', 'zzz', 'x', false],
  ];
  cases.forEach(([source, text, replacement, regex]) => {
    const matcher = createMatcher(text, { regex });
    if (!matcher) return;
    const expected = matcher.replace(source, replacement);
    const changes = matcher.replacementChanges(source, replacement);
    assert.equal(apply(source, changes), expected.value, `${source} ${text} ${replacement}`);
    assert.equal(changes.length, expected.count);
  });
});

test('列出符合處，略過長度為 0 的符合', () => {
  assert.deepEqual(createMatcher('a').matches('aXA'), [{ from: 0, to: 1 }, { from: 2, to: 3 }]);
  assert.deepEqual(createMatcher('x*', { regex: true }).matches('ax'), [{ from: 1, to: 2 }]);
});
