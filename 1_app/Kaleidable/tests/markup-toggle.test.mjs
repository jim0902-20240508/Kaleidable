import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEdits } from '../src/convert/source-scan.js';
import { toggleMarkup } from '../src/edit/markup-toggle.js';

const red = { start: '=🔴', end: '=' };
const orange = { start: '=🟠', end: '=' };
const lightblue = { start: '=🎨66ffff ', end: '=' };
const redBackground = { start: '==🔴', end: '==' };
const fold = { start: '▶', end: '◀' };
const horror = { start: '<p class="horror">', end: '</p>' };
const read = name => readFileSync(new URL(`../src/config/${name}`, import.meta.url), 'utf8').replace(/^﻿/, '').split(/\r?\n/).map(line => line.split(','));

function toggle(source, markup) {
  const start = source.indexOf('|');
  const end = source.lastIndexOf('|');
  const collapsed = start === end;
  const plain = source.replaceAll('|', '');
  const { changes, from, to } = toggleMarkup(plain, start, collapsed ? start : end - 1, markup);
  const { text } = applyEdits(plain, changes);
  return `${text.slice(0, from)}|${text.slice(from, to)}${from === to ? '' : '|'}${text.slice(to)}`;
}

test('選取文字時加上格式並保留選取，再按一次移除', () => {
  for (const markup of [red, lightblue, redBackground, fold, horror]) {
    const marked = `a ${markup.start}|b|${markup.end} c`;
    assert.equal(toggle('a |b| c', markup), marked);
    assert.equal(toggle(marked, markup), 'a |b| c');
    assert.equal(toggle(`a |${markup.start}b${markup.end}| c`, markup), 'a |b| c');
  }
});

test('沒有選取時游標放在中間，再按一次移除', () => {
  for (const markup of [red, lightblue, redBackground, fold, horror]) {
    assert.equal(toggle('a|b', markup), `a${markup.start}|${markup.end}b`);
    assert.equal(toggle(`a${markup.start}|${markup.end}b`, markup), 'a|b');
  }
  assert.equal(toggle('=🔴a|b=', red), 'a|b');
});

test('在同類的其他顏色中時換色，不同類的顏色可以並用', () => {
  assert.equal(toggle('=🔴|a|=', orange), '=🟠|a|=');
  assert.equal(toggle('=🔴a|b=', lightblue), '=🎨66ffff a|b=');
  assert.equal(toggle('=🔴|a|=', redBackground), '=🔴==🔴|a|===');
  assert.equal(toggle('|a =🔴b= c|', orange), '=🟠|a b c|=');
});

test('頭尾空白留在格式外', () => {
  assert.equal(toggle('a| b |c', red), 'a =🔴|b|= c');
});

test('多行時顏色逐行處理並略過行首符號，摺疊包住整段且換行寫成 <br>', () => {
  const plain = '|# 標題\n- [ ] 甲\n\n1. 乙|';
  const marked = '# =🔴|標題=\n- [ ] =🔴甲=\n\n1. =🔴乙|=';
  assert.equal(toggle(plain, red), marked);
  assert.equal(toggle(marked, red), '# |標題\n- [ ] 甲\n\n1. 乙|');
  assert.equal(toggle('|a\nb|', fold), '▶|a<br>b|◀');
  assert.equal(toggle('▶|a<br>b|◀', fold), '|a\nb|');
});

test('每個文字格式都有快捷鍵，而且按鍵不重複', () => {
  const actions = read('markups.csv').slice(1).filter(([action]) => action).map(([action]) => action);
  const rows = read('hotkeys.csv').filter(([category]) => category === 'markup');
  assert.deepEqual(rows.map(([, action]) => action), actions);
  assert.equal(new Set(rows.map(([, , hotkey]) => hotkey)).size, 20);
});
