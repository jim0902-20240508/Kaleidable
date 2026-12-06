import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { renderCell, renderInline, renderMarkdown } from '../src/markdown/render.js';

globalThis.marked = createRequire(import.meta.url)('../src/vendor/marked.min.js');

const tagsOf = html => [...html.matchAll(/<([a-z]+\d?)/g)].map(found => found[1]);

test('行內語法與區塊語法', () => {
  assert.equal(renderMarkdown('**a** _b_ ~~c~~ `d`'), '<p><strong>a</strong> <em>b</em> <del>c</del> <code>d</code></p>');
  assert.match(renderMarkdown('3. x\n4. y'), /<ol start="3">/);
  assert.deepEqual(tagsOf(renderMarkdown('> q\n\n- x')), ['blockquote', 'p', 'ul', 'li']);
});

test('標題支援 1～9 層，10 個 # 不是標題', () => {
  for (let level = 1; level <= 9; level++) assert.match(renderMarkdown(`${'#'.repeat(level)} 標題`), new RegExp(`^<h${level}[^>]*>標題</h${level}>$`));
  assert.equal(renderMarkdown('####### 標題 #######'), '<h7>標題</h7>');
  assert.equal(renderMarkdown(`${'#'.repeat(10)} x`), '<p>########## x</p>');
});

test('儲存格內的 md 表格保留表格標籤', () => {
  assert.deepEqual(tagsOf(renderCell('|a|b|\n|-|-|\n|1|2|')), ['table', 'thead', 'tr', 'th', 'th', 'tbody', 'tr', 'td', 'td']);
});

test('含空行與縮排的 HTML 表格不顯示原文，格內語法照常渲染', () => {
  const source = '<table>\n  <tbody>\n\n    <tr>\n      <td>**a**</td>\n    </tr>\n  </tbody>\n</table>';
  assert.equal(renderCell(source), '<table><tbody><tr><td><strong>a</strong></td></tr></tbody></table>');
  assert.equal(renderMarkdown(source), renderCell(source));
});

test('單個 ~ 不是刪除線', () => {
  assert.equal(renderMarkdown('3~5 天，6~8 天'), '<p>3~5 天，6~8 天</p>');
  assert.equal(renderCell('3~5 天，6~8 天'), null);
});

test('顯示允許的 HTML，並繼續處理行內語法', () => {
  assert.equal(renderMarkdown('a <span class="r-t">**b**</span>'), '<p>a <span class="r-t"><strong>b</strong></span></p>');
  assert.equal(renderInline('<kbd>a</kbd><br>b'), '<kbd>a</kbd><br>b');
  assert.equal(renderMarkdown('<hr>'), '<hr>');
  assert.match(renderMarkdown('<table><tr><td style="color:red">a</td></tr></table>'), /<td style="color:red">a<\/td>/);
  assert.doesNotMatch(renderMarkdown('<span style="background:url(x)">a</span>'), /url/);
});

test('顏色語法可以包含其他行內語法，程式碼與跳脫字元除外', () => {
  assert.equal(renderInline('=🔴**a**= ==b=='), '<span class="fg-red"><strong>a</strong></span> <mark>b</mark>');
  assert.equal(renderInline('==🔴=🎨00FF00 a==='), '<mark class="bg-red"><span style="color:#00ff00">a</span></mark>');
  assert.equal(renderInline('`=🔴a=`'), '<code>=🔴a=</code>');
  assert.equal(renderInline('\\=🔴a='), '=🔴a=');
});

test('摺疊顯示成懸浮展開，可以跳脫', () => {
  assert.equal(renderInline('a▶**b**◀'), 'a<span class="hover-expand-tooltip" data-source="**b**"><strong>b</strong></span>');
  assert.equal(renderInline('\\▶a\\◀'), '▶a◀');
  assert.equal(renderCell('✦術語▶定義'), null);
  assert.match(renderCell('▶a◀'), /^<span class="hover-expand-tooltip"/);
});

test('懸浮展開保留原文供提示框使用，不能由原始碼指定', () => {
  const content = 'a <span class="r-t">**b**</span>';
  const html = renderInline(`<span class="hover-expand-tooltip" data-source="x">${content}</span>`);
  assert.equal(html, '<span class="hover-expand-tooltip" data-source="a &lt;span class=&quot;r-t&quot;&gt;**b**&lt;/span&gt;">a <span class="r-t"><strong>b</strong></span></span>');
  assert.doesNotMatch(renderInline('<span class="hover-expand-tooltip"><img src=x onerror=alert(1)></span>'), /<img/);
});

test('儲存格保留顏色，移除會改變排高的標籤與樣式', () => {
  assert.equal(renderCell('=🔴a='), '<span class="fg-red">a</span>');
  assert.equal(renderCell('<span style="color:red;font-size:2rem">a</span>'), '<span style="color:red">a</span>');
  assert.equal(renderCell('a<br>b'), 'a b');
  assert.ok(tagsOf(renderCell('<div><details><summary>a</summary>b</details></div>')).every(tag => tag === 'span'));
});

test('不允許的 HTML 當純文字，不會產生額外的標籤與事件', () => {
  const sources = [
    '<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<code><img src=x onerror=alert(1) \\>', '<pre>\n<img src=x onerror=alert(1)>\n</pre>',
    'a <b onclick="x">b</b>', '<!-- x --><svg/onload=alert(1)>', '<a href="javascript:alert(1)">x</a>', '- <iframe src=x>', '<kbd>*<img src=x>*</kbd>', '&lt;img src=x&gt;',
  ];
  const allowed = new Set(['p', 'ul', 'li', 'em', 'br', 'a', 'b', 'code', 'pre', 'kbd']);
  sources.forEach((source) => {
    const html = renderMarkdown(source);
    assert.ok(tagsOf(html).every(tag => allowed.has(tag)), `${source} → ${html}`);
    assert.doesNotMatch(html, /<[^>]*\son\w+=/, source);
  });
});

test('只有允許的連結會變成連結，其餘與圖片保留原始文字', () => {
  assert.equal(renderMarkdown('[a](https://x.com/?b=1&c=2)'), '<p><a data-url="https://x.com/?b=1&amp;c=2" target="_blank" rel="noopener">a</a></p>');
  for (const source of ['[a](javascript:alert(1))', '[a](JaVaScRiPt:alert(1))', '[a](javascript&#58;alert(1))', '[a](data:text/html,x)', '[a](file.md)', '![a](https://x.com/a.png)']) {
    const html = renderMarkdown(source);
    assert.deepEqual(tagsOf(html), ['p'], `${source} → ${html}`);
  }
  assert.equal(renderMarkdown('![a](https://x.com/a.png)'), '<p>![a](https://x.com/a.png)</p>');
  assert.doesNotMatch(renderMarkdown('[a](https://x.com/"onclick="y)'), /"onclick=/);
});

test('儲存格與提示框都保留表格；儲存格的單一換行改成空格', () => {
  const source = '| a | b |\n|:--|---|\n| 1 | 2 |';
  assert.ok(['table', 'th', 'td'].every(tag => tagsOf(renderCell(source)).includes(tag)), renderCell(source));
  assert.ok(tagsOf(renderMarkdown(source)).includes('table'));
  assert.equal(renderCell('**a**\nb'), '<strong>a</strong> b');
  assert.equal(renderCell('**a**\n\nb'), '<p><strong>a</strong></p>\n<p>b</p>');
});

test('沒有語法時不轉換；轉換後沒有內容時顯示原始文字', () => {
  ['一般文字', 'a-b', 'C#', '1.5', 'A & B', '', 'x = 1'].forEach(text => assert.equal(renderCell(text), null, text));
  ['**a**', '# a', '- 5', '1. 名稱', '> q', 'https://x.com', '標題\n==='].forEach(text => assert.notEqual(renderCell(text), null, text));
  assert.equal(renderMarkdown('[1]: https://x.com'), '[1]: https://x.com');
});

test('renderInline 只處理行內語法', () => {
  assert.equal(renderInline('**a** `b`'), '<strong>a</strong> <code>b</code>');
  assert.equal(renderInline('1. 名稱'), '1. 名稱');
  assert.equal(renderInline('# 標題'), '# 標題');
  assert.equal(renderInline('a\nb'), 'a<br>b');
});

test('renderInline 不產生額外的標籤與不允許的連結', () => {
  const sources = ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<a href="javascript:alert(1)">x</a>', '![x](http://a/b.png)', '[x](javascript:alert(1))'];
  sources.forEach(source => assert.deepEqual(tagsOf(renderInline(source)), [], source));
  assert.match(renderInline('[x](https://example.com)'), /^<a data-url="https:\/\/example\.com" target="_blank" rel="noopener">x<\/a>$/);
});
