import {
  applyEditsToText, applyLineEdits, copySections, cutSections, deleteSections, duplicateSections, formatHeadingNumber,
  moveSections, numberHeadings, pasteSections, renameHeading, sectionRange, splitSource, stripHeadingNumber
} from '../src/headings/rewrite.js';
import { extractHeadings } from '../src/headings/headings.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};
const expect = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  assert(a === e, `${message}（得到 ${a}）`);
};
const md = (...lines) => `${lines.join('\n')}\n`;
const run = (src, result) => applyEditsToText(src, result.edits);

expect(splitSource('a\r\nb\r\n'), { lines: ['a', 'b'], eol: '\r\n', finalNewline: true }, 'splitSource 記住換行與結尾換行');
expect(applyLineEdits(['a', 'b', 'c'], [{ start: 2, end: 3, lines: ['C'] }, { start: 0, end: 1, lines: ['A', 'A2'] }]), ['A', 'A2', 'b', 'C'], 'applyLineEdits 以原行號套用多個編輯');
let threw = false;
try {
  applyLineEdits(['a', 'b'], [{ start: 0, end: 2, lines: [] }, { start: 1, end: 2, lines: [] }]);
} catch {
  threw = true;
}
assert(threw, '重疊的編輯會拋出錯誤');

const heading = extractHeadings('  ## 標題 ##', 'a.md')[0];
expect([heading.textColumn, heading.wholeLine], [5, true], 'Markdown 標題記錄文字起點並獨佔一行');
const commentHeadings = extractHeadings(['// # 行首', 'x(); // ## 行尾', '/* # 區塊', ' * ## 中段', ' */'].join('\n'), 'a.js');
expect(commentHeadings.map(item => [item.text, item.textColumn, item.wholeLine]), [['行首', 5, true], ['行尾', 11, false], ['區塊', 5, true], ['中段', 6, false]], '註解標題記錄文字起點與是否獨佔一行');

expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(level => formatHeadingNumber(Array(level).fill(1))),
  ['1', '1-1', '1-1-1', '1-1-1｜1', '1-1-1｜1-1', '1-1-1｜1-1-1', '1-1-1｜1-1-1｜1', '1-1-1｜1-1-1｜1-1', '1-1-1｜1-1-1｜1-1-1'], '編號每 3 層一組，組內 -、組間 ｜');
expect([stripHeadingNumber('1-2 標題'), stripHeadingNumber('2024 回顧'), stripHeadingNumber('1-1-1｜2 標題'), stripHeadingNumber('1｜2 標題'), stripHeadingNumber('1-2-3-4 標題')],
  ['標題', '2024 回顧', '標題', '1｜2 標題', '1-2-3-4 標題'], '只移除格式正確、每段在 1～999 的舊編號，不限段數，避免誤刪年份');
const promoted = md('# A', '## 1 Intro');
expect(run(promoted, numberHeadings(promoted, 'a.md')), md('# 1 A', '## 1-1 Intro'), '標題改了層級後重新編號，不會疊出兩組編號');

const doc = md('# A', '## A1', '#### deep', '## A2', '# B', '### B1');
const numbered = run(doc, numberHeadings(doc, 'a.md'));
expect(numbered, md('# 1 A', '## 1-1 A1', '#### 1-1-1｜1 deep', '## 1-2 A2', '# 2 B', '### 2-1-1 B1'), '依層級編號，跳過的中間層以 1 計，更深層歸零');
expect(numberHeadings(numbered, 'a.md').edits, [], '重複執行不會重複加號');
const reordered = md('# 2 B', '# 1 A');
expect(run(reordered, numberHeadings(reordered, 'a.md')), md('# 1 B', '# 2 A'), '移動後重新編號');

const codeDoc = ['/* # 區塊 */', 'call(); // ## 行尾', '# ### py 註解'].join('\n');
expect(run(codeDoc, numberHeadings(codeDoc, 'a.py')), ['/* # 1 區塊 */', 'call(); // ## 1-1 行尾', '# ### 1-1-1 py 註解'].join('\n'), '註解標題保留註解符號、結尾 */ 與同行程式碼');
const twoOnLine = '/* # 甲 */ x(); /* # 乙 */';
expect(run(twoOnLine, numberHeadings(twoOnLine, 'a.js')), '/* # 1 甲 */ x(); /* # 2 乙 */', '同一行兩個標題只改寫各自的欄位範圍');
const crlf = '# A\r\n## B\r\n';
expect(run(crlf, numberHeadings(crlf, 'a.md')), '# 1 A\r\n## 1-1 B\r\n', '保留 CRLF 與結尾換行');

expect(run(doc, renameHeading(doc, 'a.md', 1, '  新名稱  ')), md('# A', '## 新名稱', '#### deep', '## A2', '# B', '### B1'), '重新命名只替換標題文字');
expect(run('x(); // ## 舊 \n', renameHeading('x(); // ## 舊 \n', 'a.js', 0, '新')), 'x(); // ## 新 \n', '註解標題可重新命名，保留前後內容');
expect([renameHeading(doc, 'a.md', 0, '').error, renameHeading(doc, 'a.md', 0, 'a\nb').error, renameHeading(doc, 'a.md', 99, 'x').error], ['invalid_name', 'invalid_name', 'missing_heading'], '空白、多行名稱與不存在的標題回傳錯誤');

const sections = md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# C', 'c');
const sectionHeadings = extractHeadings(sections, 'a.md');
expect([sectionRange(sectionHeadings, 0, 11), sectionRange(sectionHeadings, 1, 11), sectionRange(sectionHeadings, 3, 11)], [{ start: 0, end: 6 }, { start: 3, end: 6 }, { start: 9, end: 11 }], '章節範圍到下一個同級或更高層標題之前');

expect(run(sections, moveSections(sections, 'a.md', [3], 0, 'before')), md('# C', 'c', '', '# A', 'a', '', '## A1', 'a1', '', '# B', 'b'), '把最後一章移到最前面，空白行分隔維持一致');
expect(run(sections, moveSections(sections, 'a.md', [0], 2, 'after')), md('# B', 'b', '', '# A', 'a', '', '## A1', 'a1', '', '# C', 'c'), '移到目標章節之後，子章節跟著走');
expect(run(sections, moveSections(sections, 'a.md', [0, 1, 3], 2, 'after')), md('# B', 'b', '', '# A', 'a', '', '## A1', 'a1', '', '# C', 'c'), '多選時只移動最上層的選取，保持原順序');
expect(run(sections, moveSections(sections, 'a.md', [1], 3, 'after')), md('# A', 'a', '', '# B', 'b', '', '# C', 'c', '', '## A1', 'a1'), '移動保持原層級');
expect(moveSections(sections, 'a.md', [0], 1, 'after').error, 'into_self', '不能移進自己的子章節');
expect(moveSections(sections, 'a.md', [0], 2, 'before').edits, [], '位置不變時不產生編輯');

expect(run(sections, duplicateSections(sections, 'a.md', [2])), md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# B', 'b', '', '# C', 'c'), '複製一份插在原章節之後');
expect(copySections(sections, 'a.md', [2, 3]).text, '# B\nb\n\n# C\nc', '複製章節輸出純文字供系統剪貼簿使用');

const cut = cutSections(sections, 'a.md', [2]);
expect([run(sections, cut), cut.lines], [md('# A', 'a', '', '## A1', 'a1', '', '# C', 'c'), ['# B', 'b']], '剪下移除章節並回傳內容');
expect(run(sections, cutSections(sections, 'a.md', [3])), md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b'), '剪下最後一章時不留下多餘空白行');
expect(run(sections, pasteSections(sections, 'a.md', cut.lines, 3)), md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# C', 'c', '', '# B', 'b'), '貼上在目標章節之後');
expect(run(sections, pasteSections(sections, 'a.md', ['# Z'], null)), md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# C', 'c', '', '# Z'), '沒有目標時貼在文件最後');

const code = '// # A\nx();\n// # B\n';
expect([moveSections(code, 'a.js', [0], 1, 'after').error, duplicateSections(code, 'a.js', [0]).error, cutSections(code, 'a.js', [0]).error, pasteSections(code, 'a.js', ['# Z'], 0).error],
  ['comment_heading', 'comment_heading', 'comment_heading', 'comment_heading'], '註解標題不能移動、複製一份、剪下或貼上');

const tight = md('# A', 'a', '# B', 'b');
expect(run(tight, moveSections(tight, 'a.md', [1], 0, 'before')), md('# B', 'b', '# A', 'a'), '沒有空白行分隔的文件維持緊密排列');
const crlfSections = '# A\r\na\r\n\r\n# B\r\nb\r\n';
expect(run(crlfSections, moveSections(crlfSections, 'a.md', [1], 0, 'before')), '# B\r\nb\r\n\r\n# A\r\na\r\n', '移動章節保留 CRLF');

expect(run(sections, deleteSections(sections, 'a.md', [0])), md('# B', 'b', '', '# C', 'c'), '刪除章節連同子章節');
expect(run(sections, deleteSections(sections, 'a.md', [1, 3])), md('# A', 'a', '', '# B', 'b'), '多選刪除，刪到檔尾不留空白行');
expect(deleteSections(code, 'a.js', [0]).error, 'comment_heading', '註解標題不能刪除');
