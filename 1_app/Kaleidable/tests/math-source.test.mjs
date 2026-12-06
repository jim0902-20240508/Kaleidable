import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceInnerDollars } from '../src/markdown/math-source.js';

test('MathLive 文字模式內的 $ 改為 \\( \\)', () => {
  assert.equal(replaceInnerDollars('\\colorbox{green}{$ x+1 $}'), '\\colorbox{green}{\\( x+1 \\)}');
  assert.equal(replaceInnerDollars('\\text{a $x$ b $y$}'), '\\text{a \\(x\\) b \\(y\\)}');
});

test('$$ 改為 \\[ \\]', () => {
  assert.equal(replaceInnerDollars('\\text{$$x$$}'), '\\text{\\[x\\]}');
});

test('跳脫的 \\$ 保留原樣', () => {
  assert.equal(replaceInnerDollars('\\text{\\$5}'), '\\text{\\$5}');
  assert.equal(replaceInnerDollars('\\text{\\$5 $x$}'), '\\text{\\$5 \\(x\\)}');
});

test('沒有成對時不修改', () => {
  assert.equal(replaceInnerDollars('\\text{$x}'), '\\text{$x}');
  assert.equal(replaceInnerDollars('x^2'), 'x^2');
});
