import { buildTree, extractHeadings, filterTree, formatOutlineAsText } from '../src/headings/headings.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};

const summarize = (source, fileName) => extractHeadings(source, fileName).map(heading => `${heading.line}:${heading.level}:${heading.text}`).join('|');
const expectHeadings = (source, fileName, expected, message) => {
  const actual = summarize(source, fileName);
  assert(actual === expected, `${message}（得到 ${actual || '無'}）`);
};

expectHeadings('# A\n\n## B\ntext', 'note.md', '1:1:A|3:2:B', 'markdown 標題');
expectHeadings('```\n# 不是標題\n```\n# 是標題', 'note.md', '4:1:是標題', 'markdown 程式碼區塊內不解析');
expectHeadings('#標籤\n#fff', 'note.md', '', 'markdown 井號後無空白不算標題');

expectHeadings('// # 一\nfoo();\n  // ## 二', 'a.js', '1:1:一|3:2:二', '行首 // 註解');
expectHeadings('# # 一\nx = 1', 'a.py', '1:1:一', '行首 # 註解');
expectHeadings('/* # 一 */\n/*\n * ## 二\n */', 'a.css', '1:1:一|3:2:二', '行首區塊註解');
expectHeadings('"""\n# 一\n"""\nx = 1', 'a.py', '2:1:一', 'Python 文件字串');

expectHeadings('foo(); // ## 區段', 'a.js', '1:2:區段', '行尾 // 註解');
expectHeadings('foo();// # 緊貼', 'a.js', '1:1:緊貼', '行尾 // 註解緊貼程式碼');
expectHeadings('x = 1  # ## 區段', 'a.py', '1:2:區段', '行尾 # 註解');
expectHeadings('SELECT 1 -- # 查詢', 'a.sql', '1:1:查詢', '行尾 -- 註解');
expectHeadings('x = 1; % ## 區段', 'a.m', '1:2:區段', '行尾 % 註解');
expectHeadings('foo(); /* ## 區段 */', 'a.js', '1:2:區段', '行尾區塊註解');
expectHeadings('foo(); /*\n * ## 區段\n */\nbar(); // # 之後', 'a.js', '2:2:區段|4:1:之後', '行中開啟的多行區塊註解');
expectHeadings('/* a */ foo(); // # 後段', 'a.js', '1:1:後段', '區塊註解結束後的行尾註解');
expectHeadings('a = b % c; // ## 取餘數後', 'a.js', '1:2:取餘數後', '運算子不會擋住後面的註解');
expectHeadings('<div></div> <!-- # 區塊 -->', 'a.html', '1:1:區塊', '行尾 HTML 註解');

expectHeadings('const s = "// # 不是"; const t = \'# 也不是\';', 'a.js', '', '字串內的註解符號不解析');
expectHeadings('const s = `a # # 不是`;', 'a.js', '', '樣板字串內不解析');
expectHeadings('const s = "\\" // # 不是";', 'a.js', '', '跳脫引號後仍在字串內');
expectHeadings('寬度: 338  # var: --width, unit: px', 'a.yaml', '', 'YAML 行尾說明不算標題');
expectHeadings('color: #fff; // 白色', 'a.css', '', '色碼與一般註解不算標題');
expectHeadings('echo $# # 參數數量', 'a.sh', '', '未以空白分隔的井號不算註解');
expectHeadings('ls src/*\n// # 之後', 'a.sh', '2:1:之後', '路徑萬用字元不會開啟區塊註解');
expectHeadings('i--; j = {-1};\n// # 之後', 'a.js', '2:1:之後', '遞減與負數不會開啟區塊註解');

const sameLine = extractHeadings('/* # 一 */ foo(); // ## 二', 'a.js');
assert(sameLine.length === 2 && sameLine[0].id !== sameLine[1].id, '同一行兩個標題的 id 不重複');
assert(extractHeadings('foo(); // ## 區段', 'a.js')[0].column === 10, '行尾標題的欄位指向井號');
assert(extractHeadings('a\r\nfoo(); // # 一\r\n', 'a.js')[0].text === '一', 'CRLF 換行不殘留 \\r');

const tree = buildTree(extractHeadings('# A\n## B\n### C\n## D\n# E', 'note.md'));
assert(tree.length === 2 && tree[0].children.length === 2, '依層級建立樹');
assert(tree[0].direct === 2 && tree[0].total === 3, '計算直屬與全部子項數');
assert(tree[0].children[0].children[0].index === 2 && tree[1].index === 4, '節點編號等於標題順序');
const filtered = filterTree(tree, 'c');
assert(filtered.length === 1 && filtered[0].children[0].children[0].heading.text === 'C', '搜尋保留符合項目的祖先');
assert(filterTree(tree, '') === tree, '空白關鍵字回傳原樹');
assert(formatOutlineAsText(extractHeadings('# A\n## B', 'note.md')) === '- A\n  - B\n', '輸出縮排清單');

const counted = buildTree(extractHeadings('# A\n## B\n## C', 'note.md'), { 1: 2, 2: 3, 3: 4 });
assert(counted[0].direct === 2 && counted[0].total === 9, '給定每行數量時以數量計算直屬與總計');
const missing = buildTree(extractHeadings('# A\n## B', 'note.md'), { 2: 5 });
assert(missing[0].direct === 0 && missing[0].total === 5, '沒有數量的標題記為 0');
