import { hideFromTop, placeFloating, showOnTop } from '../src/overlay/floating.js';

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

const viewport = { width: 1000, height: 600 };
const size = { width: 200, height: 240 };
const box = (left, top, width = 100, height = 20) => ({ left, top, right: left + width, bottom: top + height });
const list = { gap: 2 };
const tip = { sides: ['right', 'below', 'above', 'left'], gap: 6, margin: 6 };
const below = { ...tip, sides: ['below', 'above'] };

expect(placeFloating(box(100, 100), size, viewport, list), { left: 100, top: 122, maxHeight: 474 }, '下方足夠時往下開');
expect(placeFloating(box(100, 570), size, viewport, list), { left: 100, top: 328, maxHeight: 564 }, '靠近底部時往上翻');
expect(placeFloating(box(950, 100), size, viewport, list).left, 796, '靠右時不超出視窗');
expect(placeFloating(box(-50, 100), size, viewport, list).left, 4, '靠左時不超出視窗');

const low = { width: 1000, height: 300 };
const limitedAbove = placeFloating(box(100, 180), size, low, list);
expect(limitedAbove, { left: 100, top: 4, maxHeight: 174 }, '上下都不足時用較大的一側並限制高度');
assert(limitedAbove.top + limitedAbove.maxHeight <= 178, '限制高度後不蓋住輸入框');
expect(placeFloating(box(100, 80), size, low, list), { left: 100, top: 102, maxHeight: 194 }, '下方較大時往下開並限制高度');

expect(placeFloating(box(100, 100), size, viewport, tip).left, 206, '提示框預設在右側');
expect(placeFloating(box(850, 100), size, viewport, tip), { left: 794, top: 126, maxHeight: 468 }, '右側不足時改到下方');
expect(placeFloating(box(850, 570), size, viewport, tip).top, 324, '右側與下方都不足時改到上方');
expect(placeFloating(box(850, 130, 100, 60), size, { width: 1000, height: 300 }, tip).left, 644, '只剩左側放得下時改到左側');
expect(placeFloating(box(100, 570), size, viewport, below).top, 324, 'below 在底部時往上翻');
expect(placeFloating(box(100, 570), size, viewport, tip).top, 354, '在右側時只往上移，不超出底部');

const wideAnchor = placeFloating(box(-200, 100, 1400), size, viewport, tip);
expect([wideAnchor.left, wideAnchor.top], [6, 126], '目標比視窗寬時放在下方並留在視窗內');
const fullAnchor = placeFloating(box(0, 0, 1000, 600), size, viewport, tip);
assert(fullAnchor.maxHeight >= size.height && fullAnchor.top >= 6, '目標占滿視窗時仍看得到內容');

const fakeElement = () => {
  const calls = [];
  let open = false;
  return {
    calls,
    isConnected: true,
    popover: null,
    matches: () => open,
    showPopover: () => { open = true; calls.push('show'); },
    hidePopover: () => { open = false; calls.push('hide'); }
  };
};
const element = fakeElement();
showOnTop(element);
showOnTop(element);
hideFromTop(element);
hideFromTop(element);
expect([element.popover, ...element.calls], ['manual', 'show', 'hide', 'show', 'hide'], '再次顯示時重新疊到最上面，重複關閉不出錯');
const detached = { ...fakeElement(), isConnected: false };
showOnTop(detached);
expect(detached.calls, [], '元素已移除時不顯示');
showOnTop({ isConnected: true });
hideFromTop({});
hideFromTop(null);
assert(true, '瀏覽器不支援時不出錯');
