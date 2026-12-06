import { nextSuggestionIndex, toggleTargets } from '../src/controls/suggest-input.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};

assert(nextSuggestionIndex(-1, 5, 1) === 0, '沒有選取時按下鍵選第一項');
assert(nextSuggestionIndex(-1, 5, -1) === 4, '沒有選取時按上鍵選最後一項');
assert(nextSuggestionIndex(1, 5, 1) === 2 && nextSuggestionIndex(1, 5, -1) === 0, '上下鍵移動一項');
assert(nextSuggestionIndex(4, 5, 1) === 0 && nextSuggestionIndex(0, 5, -1) === 4, '到頭尾時循環');
const tags = [{ label: 'a', checked: true }, { label: 'b', checked: false }, { label: 'c', checked: true }];
const targets = (item, selected) => JSON.stringify(toggleTargets(tags, item, new Set(selected)));
assert(targets(tags[1], ['a', 'c']) === '{"labels":["b"],"enabled":true}', '切換未選取的項目時只影響自己');
assert(targets(tags[0], ['c', 'a', '已隱藏']) === '{"labels":["a","c"],"enabled":false}', '切換已選取的項目時一起改成相同狀態，依清單順序且略過看不到的項目');
assert(nextSuggestionIndex(-1, 1, -1) === 0 && nextSuggestionIndex(0, 1, 1) === 0, '只有一項時都選該項');
