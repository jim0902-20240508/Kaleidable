import { createWheelPaging, wheelNotches } from '../src/paging/wheel.js';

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

function setup({ page = 0, total = 10, accept = () => true } = {}) {
  const state = { page, total, shown: [], frames: [], time: 1000 };
  const paging = createWheelPaging({
    current: () => state.page,
    count: () => state.total,
    show: (next) => {
      state.shown.push(next);
      if (accept()) state.page = next;
    },
    schedule: callback => state.frames.push(callback),
    unschedule: (id) => { state.frames[id - 1] = null; },
  });
  const wheel = (wheelDeltaY, wait = 10) => {
    state.time += wait;
    paging.push({ wheelDeltaY, deltaY: -wheelDeltaY, deltaMode: 0, timeStamp: state.time });
  };
  const frame = () => {
    const callbacks = state.frames.filter(Boolean);
    state.frames = [];
    callbacks.forEach(callback => callback());
  };
  return { state, paging, wheel, frame };
}

{
  const { state, wheel, frame } = setup();
  wheel(-120);
  frame();
  expect(state.page, 1, '滾一格換一頁');
  wheel(120);
  frame();
  expect(state.page, 0, '往上一格回到上一頁');
}

{
  const { state, wheel, frame } = setup();
  for (let index = 0; index < 5; index++) {
    wheel(-120, 8);
    frame();
  }
  expect(state.page, 5, '150 毫秒內連續滾 5 格，每格都換頁');
}

{
  const { state, wheel, frame } = setup();
  wheel(-120);
  wheel(-120);
  wheel(-120);
  frame();
  expect([state.page, state.shown], [3, [3]], '同一影格內的多格合併成一次換頁，頁數不少算');
}

{
  const { state, wheel, frame } = setup();
  wheel(-360);
  frame();
  expect(state.page, 3, '一個事件含三格時換三頁');
}

{
  const { state, wheel, frame } = setup();
  for (let index = 0; index < 3; index++) wheel(-30);
  frame();
  expect(state.page, 0, '觸控板不足一格時不換頁');
  wheel(-30);
  frame();
  expect(state.page, 1, '累積到一格才換頁');
  wheel(-90);
  wheel(90);
  frame();
  expect(state.page, 1, '改變方向時重新累計');
}

{
  const { state, wheel, frame } = setup();
  wheel(-90);
  wheel(-30, 201);
  frame();
  expect(state.page, 0, '停止超過 200 毫秒後歸零');
}

{
  const { state, wheel, frame } = setup({ page: 8 });
  wheel(-600);
  wheel(120);
  frame();
  expect(state.page, 8, '超出最後一頁的格數不保留，反向立即生效');
  wheel(-600);
  frame();
  expect(state.page, 9, '停在最後一頁');
  wheel(-120);
  frame();
  expect(state.shown, [9], '已在最後一頁時不再換頁');
}

{
  const { state, wheel, frame } = setup();
  wheel(240);
  frame();
  expect([state.page, state.shown], [0, []], '停在第一頁');
}

{
  const { state, wheel, frame, paging } = setup();
  wheel(-120);
  paging.cancel();
  frame();
  expect(state.shown, [], '取消後不換頁');
  wheel(-120);
  state.page = 4;
  frame();
  expect([state.page, state.shown], [4, []], '等待期間頁碼被改變時放棄');
  wheel(-120);
  state.total = 6;
  frame();
  expect([state.page, state.shown], [4, []], '等待期間總頁數改變時放棄');
}

{
  const { state, wheel, frame } = setup({ accept: () => false });
  wheel(-210);
  frame();
  wheel(-30);
  frame();
  expect([state.page, state.shown], [0, [1]], '換頁失敗時清除剩餘距離');
}

{
  const { state, paging, frame } = setup();
  paging.push({ deltaY: 100, deltaMode: 0, timeStamp: 1 });
  paging.push({ deltaY: 5, deltaMode: 1, timeStamp: 2 });
  frame();
  expect(state.page, 3, '沒有 wheelDeltaY 時由 deltaY 與 deltaMode 換算');
}

expect(wheelNotches(60, 60, 0), { notches: 1, distance: 20 }, '滿一格後保留剩餘距離');
expect(wheelNotches(60, -60, 0), { notches: 0, distance: -60 }, '反向時捨棄原距離');
