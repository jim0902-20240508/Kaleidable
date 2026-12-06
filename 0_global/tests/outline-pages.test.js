import { flattenOutline } from '../src/outline/pages.js';
import { treePages } from '../src/paging/pages.js';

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

const node = (name, children = []) => ({ name, children });
const tree = [node('甲', [node('甲1', [node('甲1a'), node('甲1b')]), node('甲2')]), node('乙', [node('乙1')])];
const collapsedNames = new Set(['乙']);
const rows = flattenOutline(tree, item => collapsedNames.has(item.name));
const names = list => list.map(row => row.node.name);

expect(names(rows), ['甲', '甲1', '甲1a', '甲1b', '甲2', '乙'], '攤平時只含展開的子標題');
expect(rows.map(row => row.depth), [0, 1, 2, 2, 1, 0], '每列帶層深');

const pages = treePages.split(rows, 4);
expect(pages, [{ start: 0, end: 4 }, { start: 4, end: 6 }], '依每頁列數切頁，頁首不重複顯示上層');
expect(treePages.split(rows, 0).length, rows.length, '每頁至少一列，不會卡住');
expect(treePages.split(rows, 4, 9), [{ start: 0, end: 4 }, { start: 4, end: 6, pinned: [0] }], '頁首固定上層並佔用容量');
expect(treePages.split([], 5), [{ start: 0, end: 0 }], '沒有標題時仍有一頁');
expect([treePages.find(pages, 3), treePages.find(pages, 5), treePages.find(pages, 99)], [0, 1, 1], '依列找頁碼，超出範圍時為最後一頁');
