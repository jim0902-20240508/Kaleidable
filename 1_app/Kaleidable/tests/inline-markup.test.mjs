import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleMarker } from '../src/edit/inline-markup.js';

function toggle(source, marker) {
  const start = source.indexOf('|');
  const end = source.lastIndexOf('|');
  const collapsed = start === end;
  const text = source.replaceAll('|', '');
  const result = toggleMarker(text, start, collapsed ? start : end - 1, marker);
  const changed = text.slice(0, result.from) + result.insert + text.slice(result.to);
  return `${changed.slice(0, result.start)}|${changed.slice(result.start, result.end)}${result.start === result.end ? '' : '|'}${changed.slice(result.end)}`;
}

test('選取文字時加上符號並保留選取，再按一次移除', () => {
  assert.equal(toggle('a |b c| d', '**'), 'a **|b c|** d');
  assert.equal(toggle('a **|b c|** d', '**'), 'a |b c| d');
  assert.equal(toggle('a |**b c**| d', '**'), 'a |b c| d');
  assert.equal(toggle('|x|', '_'), '_|x|_');
});

test('沒有選取時游標放在符號中間，再按一次移除', () => {
  assert.equal(toggle('a | b', '**'), 'a **|** b');
  assert.equal(toggle('a **|** b', '**'), 'a | b');
});

test('游標在已有符號的文字中時移除符號', () => {
  assert.equal(toggle('a **b|c** d', '**'), 'a |bc| d');
});

test('不會把兩段粗體之間的文字當成粗體', () => {
  assert.equal(toggle('**a** |b| **c**', '**'), '**a** **|b|** **c**');
});
