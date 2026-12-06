import { assignSet, clickSelection, commitRange, createSelection, emptySelection, listRange, pressSelection, selectedKeys } from '../src/list/selection.js';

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

const ORDER = ['a', 'b', 'c', 'd', 'e', 'f'];
const rangeBetween = listRange(ORDER);
const keysOf = (state) => ORDER.filter(key => selectedKeys(state).has(key));
const click = (state, key, modifiers) => clickSelection(state, key, modifiers, { rangeBetween });

let state = click(emptySelection(), 'b');
expect([keysOf(state), state.anchor], [['b'], 'b'], '一般點擊只選該項並設定錨點');

state = click(state, 'e', { shift: true });
expect([keysOf(state), state.anchor], [['b', 'c', 'd', 'e'], 'b'], 'Shift 從錨點選到目標，錨點不動');

state = click(state, 'c', { shift: true });
expect(keysOf(state), ['b', 'c'], '再按 Shift 以新範圍取代即時範圍');

state = click(state, 'f', { ctrl: true });
expect([keysOf(state), state.anchor, [...state.range]], [['b', 'c', 'f'], 'f', []], 'Ctrl 先確定即時範圍再加入，錨點移到該項');

state = click(state, 'c', { ctrl: true });
expect(keysOf(state), ['b', 'f'], 'Ctrl 點已選取的項目取消選取');

state = click(state, 'd', { ctrl: true, shift: true });
expect(keysOf(state), ['b', 'c', 'd', 'f'], 'Ctrl+Shift 在已確定集合上疊加從錨點（取消選取的 c）到目標的範圍');

const before = state;
state = click(state, 'd');
assert(state === before, '一般點擊已選取的項目保留選取，讓拖曳得以開始');

state = click(state, 'a');
expect(keysOf(state), ['a'], '一般點擊未選取的項目改為只選該項');

expect(keysOf(click(emptySelection(), 'c', { shift: true })), ['c'], '沒有錨點時 Shift 視同一般點擊');

const row = clickSelection(emptySelection(), ['a', 'b'], { ctrl: true }, { anchor: 1 });
expect([keysOf(row), row.anchor], [['a', 'b'], 1], '一次點選多個鍵，錨點可由呼叫端指定');
expect(keysOf(clickSelection(row, ['b', 'c'], { ctrl: true })), ['a'], 'Ctrl 點多個鍵時，任一已選取就全部取消');
expect(keysOf(clickSelection(row, 'a', {}, { keep: false })), ['a'], 'keep: false 時一般點擊已選取的項目也會重設');

expect(keysOf(commitRange(click(click(emptySelection(), 'a'), 'c', { shift: true }))), ['a', 'b', 'c'], 'commitRange 把即時範圍併入已確定集合');
expect([rangeBetween('e', 'c'), rangeBetween('x', 'b'), rangeBetween('a', 'x')], [['c', 'd', 'e'], ['b'], []], 'listRange 依清單順序取區段，錨點不在清單時只選目標');

const selection = createSelection({ rangeBetween });
selection.click('b');
selection.click('d', { shift: true });
expect([[...selection.selected.value], selection.anchor.value, selection.isSelected('c')], [['b', 'c', 'd'], 'b', true], 'createSelection 以 signals 提供選取集合與錨點');
selection.selectAll(ORDER);
expect(selection.selected.value.size, ORDER.length, 'selectAll 選取全部');
selection.clear();
expect([selection.selected.value.size, selection.anchor.value], [0, null], 'clear 清除選取與錨點');

const target = new Set(['x']);
const sameTarget = assignSet(target, ['y', 'z']);
expect([[...target], sameTarget === target], [['y', 'z'], true], 'assignSet 原地替換集合內容，供原生程式保留集合參照');
expect([...assignSet(target, target)], ['y', 'z'], 'assignSet 來源與目標相同時內容不變');

function pressHarness({ selected = false, canDrag } = {}) {
  const listeners = new Map();
  const target = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); }
  };
  const log = [];
  const press = (event = {}) => pressSelection({ button: 0, clientX: 0, clientY: 0, ...event }, {
    isSelected: () => selected,
    click: (modifiers) => log.push(['click', modifiers.ctrl, modifiers.shift]),
    onTap: (wasSelected) => log.push(['tap', wasSelected]),
    canDrag,
    onDragStart: () => log.push(['start']),
    onDragMove: () => log.push(['move']),
    onDrop: () => log.push(['drop']),
    onEnd: () => log.push(['end']),
    target
  });
  const fire = (type, event = {}) => listeners.get(type)?.({ clientX: 0, clientY: 0, buttons: 1, ...event });
  return { press, fire, log, listeners };
}

let harness = pressHarness();
harness.press();
harness.fire('pointerup');
expect(harness.log, [['click', false, false], ['tap', false], ['end']], '按下未選取的項目立即選取，放開時先回報原本未選取再結束');
expect(harness.listeners.size, 0, '放開後清除所有監聽');

harness = pressHarness({ selected: true });
harness.press();
harness.fire('pointermove', { clientX: 3 });
harness.fire('pointerup');
expect(harness.log, [['tap', true], ['end']], '按下已選取的項目保留選取，門檻內移動不算拖曳，放開回報原本已選取');

harness = pressHarness({ selected: true });
harness.press();
harness.fire('pointermove', { clientX: 10 });
harness.fire('pointermove', { clientX: 20 });
harness.fire('pointerup');
expect(harness.log, [['start'], ['move'], ['move'], ['drop'], ['end']], '超過門檻開始拖曳，放開時先放下再結束，放下時仍可讀取拖曳狀態');

let canDragCalls = 0;
harness = pressHarness({ canDrag: () => { canDragCalls += 1; return false; } });
harness.press();
harness.fire('pointermove', { clientX: 10 });
harness.fire('pointermove', { clientX: 20 });
harness.fire('pointerup');
expect([harness.log, canDragCalls], [[['click', false, false], ['tap', false], ['end']], 1], 'canDrag 回傳 false 時不拖曳、只詢問一次，放開仍視為點擊');

harness = pressHarness({ selected: true });
expect([harness.press({ ctrlKey: true }), harness.log, harness.listeners.size], [null, [['click', true, false]], 0], 'Ctrl 點選已選取的項目只切換選取，不監聽拖曳');

harness = pressHarness();
expect(harness.press({ button: 2 }), null, '非左鍵不處理');
expect(harness.log, [], '非左鍵不選取');

harness = pressHarness();
harness.press();
harness.fire('pointermove', { clientX: 10 });
harness.fire('pointercancel');
harness.fire('pointerup');
expect([harness.log, harness.listeners.size], [[['click', false, false], ['start'], ['move'], ['end']], 0], 'pointercancel 清除監聽，不放下也不回報點擊');

harness = pressHarness();
const stopPress = harness.press();
stopPress();
stopPress();
expect(harness.log.filter(entry => entry[0] === 'end').length, 1, '重複結束只清除一次');

const tapOnly = [];
const tapListeners = new Map();
pressSelection({ button: 0, clientX: 0, clientY: 0 }, {
  isSelected: () => true,
  click: () => tapOnly.push('click'),
  onTap: (wasSelected) => tapOnly.push(['tap', wasSelected]),
  target: { addEventListener: (type, fn) => tapListeners.set(type, fn), removeEventListener: (type) => tapListeners.delete(type) }
});
tapListeners.get('pointermove')({ clientX: 20, clientY: 0, buttons: 1 });
tapListeners.get('pointerup')({ clientX: 20, clientY: 0 });
expect(tapOnly, [['tap', true]], '沒有拖曳動作的使用處，移動超過門檻放開仍視為點擊');

harness = pressHarness();
harness.press();
harness.fire('pointermove', { clientX: 10, buttons: 0 });
expect([harness.log, harness.listeners.size], [[['click', false, false], ['end']], 0], '移動時按鍵已放開（錯過 pointerup）就結束，不拖曳');
