import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, customElement, customOpening, matchCustom } from '../src/markdown/custom-syntax.js';

const describe = (text, position) => {
  const found = matchCustom(text, position);
  return found && [found.kind, found.name || found.hex, text.slice(found.contentFrom, found.contentTo), found.to];
};

test('每種顏色都能用於文字與背景', () => {
  for (const { emoji, name } of COLORS) {
    for (const symbol of [emoji, `${emoji}️`]) {
      assert.deepEqual(describe(`=${symbol}內容=`).slice(0, 3), ['fg', name, '內容']);
      assert.deepEqual(describe(`==${symbol}內容==`).slice(0, 3), ['bg', name, '內容']);
    }
  }
});

test('自訂顏色需要 6 位色碼與一個空格', () => {
  assert.deepEqual(describe('=🎨FF8800 內容=').slice(0, 3), ['fg', 'ff8800', '內容']);
  assert.deepEqual(describe('==🎨ff8800  內容==').slice(0, 3), ['bg', 'ff8800', ' 內容']);
  ['=🎨ff8800內容=', '=🎨ff88 內容=', '=🎨gggggg 內容='].forEach(text => assert.equal(matchCustom(text), null, text));
});

test('沒有顏色 emoji 的 == 使用預設背景', () => {
  assert.deepEqual(describe('==內容==').slice(0, 3), ['bg', '', '內容']);
  assert.deepEqual(describe('==😀內容==').slice(0, 3), ['bg', '', '😀內容']);
});

test('一般等號、空白內容與跨段落不轉換', () => {
  ['=內容=', '= 🔴內容=', '== 內容 ==', '====', '==🔴==', '==🔴 ==', '=🔴內容', '=🔴甲\n\n乙='].forEach(text => assert.equal(matchCustom(text), null, text));
  assert.equal(matchCustom('x = 1', 2), null);
});

test('巢狀時先關閉最內層', () => {
  const text = '==🔴=⚫內容===';
  assert.deepEqual(describe(text), ['bg', 'red', '=⚫內容=', text.length]);
  assert.deepEqual(describe('=⚫內容=').slice(0, 3), ['fg', 'black', '內容']);
  assert.deepEqual(describe('=⚫==🔴內容===').slice(0, 3), ['fg', 'black', '==🔴內容==']);
  assert.deepEqual(describe('=🔴甲==🟡乙=').slice(0, 3), ['fg', 'red', '甲']);
});

test('略過跳脫字元、程式碼、標籤與連結網址中的等號', () => {
  const contents = ['a\\=b', '`a=b`', '<span class="x">a</span>', '[a](https://x.com?a=b)'];
  contents.forEach(content => assert.equal(describe(`=🔴${content}=`)[2], content));
});

test('大量未關閉的符號不會出錯', () => {
  assert.equal(matchCustom('=🔴x '.repeat(500)), null);
});

test('摺疊只接受成對的符號，可以巢狀並與顏色並用', () => {
  assert.deepEqual(describe('▶內容◀').slice(0, 3), ['fold', '', '內容']);
  assert.deepEqual(describe('▶a▶b◀c◀').slice(0, 3), ['fold', '', 'a▶b◀c']);
  assert.deepEqual(describe('▶=🔴a=◀').slice(0, 3), ['fold', '', '=🔴a=']);
  assert.deepEqual(describe('=🔴a▶b=c◀d=').slice(0, 3), ['fg', 'red', 'a▶b=c◀d']);
  assert.deepEqual(describe('▶`◀` \\◀ a◀').slice(0, 3), ['fold', '', '`◀` \\◀ a']);
  ['▶', '▶ ◀', '▶a', '▶a\n\nb◀', '▶\uFE0Fa◀', '◀a▶'].forEach(text => assert.equal(matchCustom(text), null, text));
});

test('前面沒有配對的分隔符號不影響後面的摺疊', () => {
  const text = `${'✦術語▶定義\n'.repeat(20)}✦術語▶定義 ▶內容◀`;
  assert.equal(matchCustom(text, text.indexOf('▶')), null);
  assert.deepEqual(describe(text, text.lastIndexOf('▶')).slice(0, 3), ['fold', '', '內容']);
});

test('產生元素與開頭符號', () => {
  assert.deepEqual(customElement({ kind: 'fold', name: '', hex: '' }), { tag: 'span', attributes: { class: 'hover-expand-tooltip' } });
  assert.equal(customOpening({ kind: 'fold', name: '', hex: '' }), '▶');
  assert.deepEqual(customElement({ kind: 'fg', name: 'red', hex: '' }), { tag: 'span', attributes: { class: 'fg-red' } });
  assert.deepEqual(customElement({ kind: 'bg', name: '', hex: 'ff8800' }), { tag: 'mark', attributes: { style: 'background-color:#ff8800' } });
  assert.deepEqual(customElement({ kind: 'bg', name: '', hex: '' }), { tag: 'mark', attributes: {} });
  assert.equal(customOpening({ kind: 'bg', name: 'red', hex: '' }), '==🔴');
  assert.equal(customOpening({ kind: 'fg', name: '', hex: 'ff8800' }), '=🎨ff8800 ');
});
