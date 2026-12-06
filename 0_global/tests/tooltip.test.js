import { destroyTooltip, exceedsContentEdge, isTooltipBlocked, isTruncated, setMenuOpen, setTooltipOptions, truncationTargets } from '../src/overlay/tooltip.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};

const box = (scrollWidth, clientWidth) => ({ scrollWidth, clientWidth, scrollHeight: 20, clientHeight: 20 });
const text = box(80, 120);
const shortText = box(40, 60);
const row = { ...box(200, 200), querySelectorAll: selector => (selector === '.outline-text' ? [shortText, text] : []) };
const anyTruncated = options => truncationTargets(row, options).some(isTruncated);

assert(truncationTargets(row).length === 1 && truncationTargets(row)[0] === row, '沒有指定選擇器時檢查整列');
assert(truncationTargets(row, { truncatedSelector: '.outline-text' }).length === 2, '指定選擇器時檢查所有符合的區塊');
assert(!anyTruncated({ truncatedSelector: '.outline-text' }), '文字完整顯示時不算截斷');
text.scrollWidth = 160;
assert(anyTruncated({ truncatedSelector: '.outline-text' }), '任一個區塊出現 … 時算截斷');
assert(!anyTruncated({ truncatedSelector: '.missing' }), '找不到文字區塊時不顯示');
assert(!isTruncated(null), '沒有元素時不算截斷');
assert(exceedsContentEdge(191.3, 200, 9), '文字超出內容區不到 1px 也算截斷');
assert(!exceedsContentEdge(191, 200, 9) && !exceedsContentEdge(191.05, 200, 9), '剛好放得下時不算截斷');
assert(exceedsContentEdge(287.5, 300, 9, 1.5) && !exceedsContentEdge(286.5, 300, 9, 1.5), '縮放時內距一併換算');
assert(!exceedsContentEdge(-Infinity, 200, 9), '沒有文字時不算截斷');
assert(!isTruncated({ scrollWidth: 183, clientWidth: 183, scrollHeight: 15, clientHeight: 14 }), '行高有小數時差 1px 不算截斷');
assert(isTruncated({ scrollWidth: 120, clientWidth: 120, scrollHeight: 40, clientHeight: 20 }), '多行文字被裁掉時算截斷');

const inMenu = { closest: selector => (selector === '.global-context-menu' ? {} : null) };
const outside = { closest: () => null };
assert(!isTooltipBlocked(outside), '沒有開啟選單時不擋提示框');
setMenuOpen(true);
assert(isTooltipBlocked(outside), '選單開啟時擋下選單外的提示框');
assert(!isTooltipBlocked(inMenu), '選單開啟時仍顯示選單項目的提示框');
setMenuOpen(false);
assert(!isTooltipBlocked(outside), '選單關閉後恢復顯示');

const listeners = [];
globalThis.window = {
  addEventListener: (name, listener) => listeners.push({ name, listener }),
  removeEventListener: (name, listener) => {
    const index = listeners.findIndex(item => item.name === name && item.listener === listener);
    if (index >= 0) listeners.splice(index, 1);
  }
};
const fire = (name, event) => listeners.filter(item => item.name === name).forEach(item => item.listener(event));

setTooltipOptions({});
assert(listeners.length === 0, '預設不監聽 Ctrl');
setTooltipOptions({ disableOnCtrl: true });
const listenerCount = listeners.length;
setTooltipOptions({ disableOnCtrl: true });
assert(listenerCount > 0 && listeners.length === listenerCount, '重複套用設定不會重複監聽');
fire('keydown', { ctrlKey: true });
assert(isTooltipBlocked(outside) && isTooltipBlocked(inMenu), '按住 Ctrl 時停用所有提示框');
fire('keyup', { ctrlKey: false });
assert(!isTooltipBlocked(outside), '放開 Ctrl 後恢復');
fire('keydown', { ctrlKey: true });
fire('pointerover', { ctrlKey: false });
assert(!isTooltipBlocked(outside), '沒收到放開事件時由滑鼠事件修正');
fire('keydown', { ctrlKey: true });
fire('blur', { target: {} });
assert(isTooltipBlocked(outside), '元素失焦時維持停用');
fire('blur', { target: globalThis.window });
assert(!isTooltipBlocked(outside), '視窗失焦時恢復');
fire('keydown', { ctrlKey: true });
setTooltipOptions({ disableOnCtrl: false });
assert(listeners.length === 0 && !isTooltipBlocked(outside), '關閉設定時移除監聽並恢復');
setTooltipOptions({ disableOnCtrl: true });
destroyTooltip();
assert(listeners.length === 0, '卸載時移除監聽');
