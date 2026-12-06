import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTags, parseTag, sanitizeHtml, updateOpenTags } from '../src/markdown/html-tags.js';

test('解析有引號、沒有引號與沒有值的屬性', () => {
  assert.deepEqual(parseTag('<SPAN class=y-t title=\'a b\' hidden>x').attributes, [['class', 'y-t'], ['title', 'a b'], ['hidden', '']]);
  assert.equal(parseTag('</span >').closing, true);
  assert.equal(parseTag('<br/>').selfClosing, true);
  ['< span>', '<span', '<https://x.com>', 'span'].forEach(text => assert.equal(parseTag(text), null, text));
});

test('尋找標籤時略過註解', () => {
  assert.deepEqual(findTags('a<b>x<!-- <i> --></b>').map(({ from, raw }) => [from, raw]), [[1, '<b>'], [17, '</b>']]);
});

test('只保留允許的屬性與樣式', () => {
  assert.equal(sanitizeHtml('<span class="r-t cm-checkbox md-table" id="a" onclick="x()">a</span>'), '<span class="r-t">a</span>');
  assert.equal(sanitizeHtml('<div style="color: red; position: fixed; width: 50%">a</div>'), '<div style="color:red;width:50%">a</div>');
  assert.equal(sanitizeHtml('<td colspan="2" rowspan="x" align="center">a</td>'), '<td align="center" colspan="2">a</td>');
  assert.equal(sanitizeHtml('<font color=#67ff66>a</font>'), '<span style="color:#67ff66">a</span>');
  assert.equal(sanitizeHtml('<center>a</center>'), '<div style="text-align:center">a</div>');
  assert.equal(sanitizeHtml('<details open><summary>a</summary></details>'), '<details open=""><summary>a</summary></details>');
});

test('移除危險的樣式值', () => {
  const values = ['url(https://x.com/a.png)', 'u\\72l(x)', 'expression(alert(1))', 'red/*x*/', 'image-set(x)', 'URL(x)'];
  values.forEach(value => assert.equal(sanitizeHtml(`<span style="background:${value}">a</span>`), '<span>a</span>', value));
  assert.equal(sanitizeHtml('<div style="margin-top:-100px">a</div>'), '<div>a</div>');
});

test('不允許的標籤與一般文字會跳脫，註解會移除', () => {
  assert.equal(sanitizeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(sanitizeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(sanitizeHtml('a<!-- b -->c < d &amp; e'), 'ac &lt; d &amp; e');
  assert.equal(sanitizeHtml('<span title=\'"><img>\'>a</span>'), '<span title="&quot;&gt;&lt;img&gt;">a</span>');
});

test('計算未關閉的標籤', () => {
  const update = (open, text) => updateOpenTags(open, findTags(text));
  assert.deepEqual(update([], '<details><summary>a</summary>'), ['details']);
  assert.deepEqual(update(['details'], '</details>'), []);
  assert.deepEqual(update([], '<ul><li>a<li>b</ul><hr><br>'), []);
  assert.equal(update([], '</div>'), null);
  assert.equal(update([], '<div><b></div>'), null);
});
