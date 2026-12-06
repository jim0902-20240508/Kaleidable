import { isEnabled, moveIndices, removeIndices, setEnabled, shiftAfterRemoval } from '../src/list/sortable-list.js';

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
const moved = (result) => ({ items: result.items, indices: [...result.indices] });

const LIST = ['a', 'b', 'c', 'd', 'e'];
expect(moved(moveIndices(LIST, new Set([0]), 2, false)), { items: ['b', 'c', 'a', 'd', 'e'], indices: [2] }, '單列往下拖到目標之後');
expect(moved(moveIndices(LIST, new Set([4]), 0, true)), { items: ['e', 'a', 'b', 'c', 'd'], indices: [0] }, '單列往上拖到目標之前');
expect(moved(moveIndices(LIST, new Set([0, 2]), 3, false)), { items: ['b', 'd', 'a', 'c', 'e'], indices: [2, 3] }, '多列一起移動並保持原本順序，選取跟著移到新位置');
expect(moved(moveIndices(LIST, new Set([1, 3]), 0, true)), { items: ['b', 'd', 'a', 'c', 'e'], indices: [0, 1] }, '不相鄰的多列往上集中到目標之前');
expect(moved(moveIndices(LIST, new Set([1, 2]), 2, true)), { items: LIST, indices: [1, 2] }, '目標在選取內時不移動');

expect(removeIndices(LIST, new Set([0, 3])), ['b', 'c', 'e'], '刪除多列');

const rules = [{ id: 1 }, { id: 2, enabled: false }, { id: 3, enabled: true }];
expect(rules.map(isEnabled), [true, false, true], '沒有 enabled 欄位視為啟用');
expect(setEnabled(rules, new Set([0, 1]), false).map(isEnabled), [false, false, true], '批次停用選取的列');
expect(setEnabled(rules, new Set([1]), true)[1], { id: 2, enabled: true }, '切換時保留其他欄位');

expect(shiftAfterRemoval(new Set([0, 2, 3]), 1), [0, 1, 2], '刪除未選取的列時，後面的選取往前位移');
