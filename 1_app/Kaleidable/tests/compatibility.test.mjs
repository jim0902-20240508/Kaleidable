import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertCompatibility } from '../src/convert/compatibility.js';
import { createDocumentSource } from '../src/convert/document-source.js';
import { applyEdits } from '../src/convert/source-scan.js';

const rules = [
  { from: '<span class="r-t">', to: '<span class="fg-red">' },
  { from: '<span class="y-t">', to: '<span class="fg-yellow">' },
  { from: '<span class="l-t">', to: '<span style="color:#66ffff">' },
  { from: '<mark class="y-bg">', to: '<mark class="bg-yellow">' },
];
const palette = { fg: { red: 'ff6666', black: '000000' }, bg: { red: '990000', white: 'dadada', default: '999900' } };

function convert(text, mode, options = {}) {
  const { changes, converted, skipped } = convertCompatibility(text, mode, { rules, palette, ...options });
  return { text: applyEdits(text, changes).text, converted, skipped };
}

const converts = (mode, source, expected) => assert.equal(convert(source, mode).text, expected);
const keeps = (mode, source) => assert.deepEqual(convert(source, mode), { text: source, converted: 0, skipped: 1 });

test('更新 HTML 時保留其他屬性', () => {
  converts('update', '<span class="r-t">a</span>', '<span class="fg-red">a</span>');
  converts('update', '<span class=y-t>a</span>', '<span class="fg-yellow">a</span>');
  converts('update', '<span class="r-t big" style="font-size:2rem">a</span>', '<span class="big fg-red" style="font-size:2rem">a</span>');
  converts('update', '<span class="l-t">a</span>', '<span style="color:#66ffff">a</span>');
  keeps('update', '<span class="r-t">a');
});

test('第一條符合的規則優先，停用的規則不套用', () => {
  const ordered = [
    { from: '<span class="r-t">', to: '<span class="skip">', enabled: false },
    { from: '<span class="r-t">', to: '<b>' },
    ...rules,
  ];
  assert.equal(convert('<span class="r-t">a</span>', 'update', { rules: ordered }).text, '<b>a</b>');
});

test('HTML 轉成自訂格式', () => {
  converts('custom', '<span class="r-t">a</span>', '=🔴a=');
  converts('custom', '<mark class="y-bg">a</mark>', '==🟡a==');
  converts('custom', '<mark>a</mark>', '==a==');
  converts('custom', '<font color=#67ff66>a</font>', '=🎨67ff66 a=');
  converts('custom', '<span style="color:#f00">a </span>b', '=🎨ff0000 a= b');
  converts('custom', '<mark class="bg-red"><span class="r-t">a</span></mark>', '==🔴=🔴a===');
  converts('custom', '<mark style="background-color:#dadada;color:#000000">a</mark>', '==🎨dadada =🎨000000 a===');
});

test('無法安全轉成自訂格式時保留 HTML', () => {
  keeps('custom', '<span class="r-t" style="font-size:2rem">a</span>');
  keeps('custom', '<span class="r-t">a\n\nb</span>');
  keeps('custom', '<span class="r-t">a=b</span>');
  keeps('custom', '<span style="color:rgba(0,0,0,.5)">a</span>');
  keeps('custom', '<div>\n<span class="r-t">a</span>\n</div>');
});

test('自訂格式轉成 HTML', () => {
  converts('class', '=🔴a= ==b== =🎨FF8800 c=', '<span class="fg-red">a</span> <mark>b</mark> <span style="color:#ff8800">c</span>');
  converts('inline', '=🔴a=', '<span style="color:#ff6666">a</span>');
  converts('inline', '==🔴a==', '<mark style="background-color:#990000;color:inherit">a</mark>');
  converts('inline', '==⚪a==', '<mark style="background-color:#dadada;color:#000000">a</mark>');
  converts('inline', '=🔴==⚪a===', '<span style="color:#ff6666"><mark style="background-color:#dadada;color:inherit">a</mark></span>');
});

test('class 寫法可以來回轉換', () => {
  const source = '=🔴甲= ==🟡乙== ==🔴=⚫丙===';
  assert.equal(convert(convert(source, 'class').text, 'custom').text, source);
});

test('摺疊可以和 HTML 互換，並更新舊的 class', () => {
  const html = '<span class="hover-expand-tooltip">a =🔴b=</span>';
  const old = '<span class="details-hover-inline">a</span>';
  const oldRules = [{ from: '<span class="details-hover-inline">', to: '<span class="hover-expand-tooltip">' }];
  converts('custom', html, '▶a =🔴b=◀');
  converts('class', '▶a◀', '<span class="hover-expand-tooltip">a</span>');
  converts('inline', '▶a◀', '<span class="hover-expand-tooltip">a</span>');
  assert.equal(convert(old, 'update', { rules: oldRules }).text, '<span class="hover-expand-tooltip">a</span>');
  assert.equal(convert(old, 'custom', { rules: oldRules }).text, '▶a◀');
  assert.equal(createDocumentSource('▶=🔴a=◀'), '<span class="hover-expand-tooltip"><span data-fg="red">a</span></span>');
  keeps('custom', '<span class="hover-expand-tooltip" title="x">a</span>');
});

test('不處理 frontmatter、程式碼與註解', () => {
  const html = '<span class="r-t">a</span>';
  const sources = [`---\na: ${html}\n---\n`, `\`${html}\``, `\`\`\`html\n${html}\n\`\`\``, `- ~~~\n  ${html}\n  ~~~`, `<!-- ${html} -->`];
  sources.forEach(source => assert.deepEqual(convert(source, 'custom'), { text: source, converted: 0, skipped: 0 }, source));
});

test('只處理完整落在選取範圍內的項目', () => {
  const first = '<span class="r-t">a</span>';
  const source = `${first}${first}`;
  assert.deepEqual(convert(source, 'custom', { ranges: [{ from: 0, to: first.length }] }), { text: `=🔴a=${first}`, converted: 1, skipped: 0 });
  assert.equal(convert(source, 'custom', { ranges: [{ from: 1, to: first.length }] }).converted, 0);
});

test('文件原文把各種顏色統一成 data 屬性', () => {
  const create = text => createDocumentSource(text, { rules });
  assert.equal(create('=🔴a='), '<span data-fg="red">a</span>');
  assert.equal(create('==a=='), '<span data-bg="default">a</span>');
  assert.equal(create('<span class="r-t" style="font-size:2rem">a</span>'), '<span style="font-size:2rem" data-fg="red">a</span>');
  assert.equal(create('<mark style="background:#abc;color:#000">a</mark>'), '<span data-fg="#000000" data-bg="#aabbcc">a</span>');
  assert.equal(create('`=🔴a=`'), '`=🔴a=`');
});
