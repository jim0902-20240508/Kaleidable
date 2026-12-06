import { batch } from '@preact/signals';
import { createOutline } from '../src/outline/state.js';
import { createOutlineMemory, headingKeys } from '../src/outline/memory.js';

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

const createStorage = () => {
  const data = {};
  return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, data };
};
const heading = (level, text) => ({ level, text, line: 0 });
const A = [heading(1, '甲'), heading(2, '子'), heading(1, '乙'), heading(2, '子')];
const B = [heading(1, '丙'), heading(2, '丁')];

expect(headingKeys(A), ['1|甲|0', '2|子|0', '1|乙|0', '2|子|1'], '同層級同名的標題以序號區分');

const storage = createStorage();
let clock = 0;
const outline = createOutline({ defaultExpandLevel: 9 });
const memory = createOutlineMemory(outline, { storage, limit: 2, now: () => ++clock });
const show = (headings, path) => batch(() => {
  outline.setHeadings(headings, { resetNodes: true });
  memory.open(path);
});
const overrides = () => [...outline.expandOverrides.value];

assert(storage.data.outline_views === undefined, '還沒開啟檔案時不寫入');

show(A, 'a.md');
outline.setExpandLevel(2);
outline.toggleNode({ index: 3, heading: A[3] });
outline.page.value = 2;
expect(JSON.parse(storage.data.outline_views)['a.md'].overrides, [['2|子|1', true]], '個別展開以標題鍵保存');

show(B, 'b.md');
expect([outline.expandLevel.value, overrides(), outline.page.value], [9, [], 0], '沒有紀錄的檔案使用預設層級與第一頁');
outline.setExpandLevel(1);
assert(JSON.parse(storage.data.outline_views)['a.md'].expandLevel === 2, '切換檔案時不把新檔內容寫進舊路徑');

show(A, 'a.md');
expect([outline.expandLevel.value, overrides(), outline.page.value], [2, [[3, true]], 2], '切回檔案時還原層級、個別展開與頁碼');

show([heading(1, '新'), ...A], 'a.md');
expect(overrides(), [[4, true]], '前面新增標題後仍套用到同一個標題');

show(B, 'b.md');
show(B, 'c.md');
const saved = Object.keys(JSON.parse(storage.data.outline_views)).sort();
expect(saved, ['b.md', 'c.md'], '超過上限時刪除最久沒用的紀錄');
