import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROW_WINDOW, clampWindow, nearestScroll, rowWindow, windowSegments } from '../src/table/row-window.js';

const view = { count: 1000, viewHeight: 240, rowHeight: 24 };
const drawn = segments => segments.filter(segment => !segment.gap).flatMap(({ start, end }) => Array.from({ length: end - start }, (_, index) => start + index));
const total = segments => segments.reduce((sum, segment) => sum + (segment.gap ?? segment.end - segment.start), 0);

test('rowWindow 涵蓋可見列與前後緩衝', () => {
  assert.deepEqual(rowWindow({ ...view, offset: 0 }), { start: 0, end: 20 });
  const middle = rowWindow({ ...view, offset: 2400 });
  assert.ok(middle.start <= 100 - ROW_WINDOW.overscan && middle.end >= 110 + ROW_WINDOW.overscan);
  assert.equal(rowWindow({ ...view, offset: 24000 - 240 }).end, 1000);
});

test('rowWindow 小幅捲動時範圍不變，縮放後以相同比例計算', () => {
  assert.deepEqual(rowWindow({ ...view, offset: 2401 }), rowWindow({ ...view, offset: 2420 }));
  assert.deepEqual(rowWindow({ count: 1000, offset: 2400 * 1.25, viewHeight: 300, rowHeight: 30 }), rowWindow({ ...view, offset: 2400 }));
});

test('rowWindow 沒有資料、列數少或還沒量到列高', () => {
  assert.deepEqual(rowWindow({ ...view, count: 0, offset: 0 }), { start: 0, end: 0 });
  assert.deepEqual(rowWindow({ ...view, count: 3, offset: 0 }), { start: 0, end: 3 });
  assert.deepEqual(rowWindow({ ...view, offset: 500, rowHeight: 0 }), ROW_WINDOW.initial);
  assert.deepEqual(rowWindow({ ...view, offset: -50 }), rowWindow({ ...view, offset: 0 }));
});

test('clampWindow 列數變少時改取最後一段', () => {
  assert.deepEqual(clampWindow({ start: 500, end: 540 }, 100), { start: 60, end: 100 });
  assert.deepEqual(clampWindow({ start: 500, end: 540 }, 10), { start: 0, end: 10 });
  assert.deepEqual(clampWindow({ start: 5, end: 45 }, 30), { start: 5, end: 30 });
});

test('windowSegments 繪製的列與空白合計為全部列數', () => {
  const cases = [
    { count: 0, start: 0, end: 0 },
    { count: 10, start: 0, end: 10 },
    { count: 100, start: 0, end: 20 },
    { count: 100, start: 40, end: 60 },
    { count: 100, start: 80, end: 100 },
    { count: 100, start: 40, end: 60, pinned: 5 },
    { count: 100, start: 40, end: 60, pinned: 99 },
    { count: 100, start: 40, end: 60, pinned: 39 },
  ];
  cases.forEach(options => assert.equal(total(windowSegments(options)), options.count, JSON.stringify(options)));
  assert.deepEqual(windowSegments({ count: 100, start: 40, end: 60 }), [{ key: 'gap-0', gap: 40 }, { start: 40, end: 60 }, { key: 'gap-end', gap: 40 }]);
});

test('windowSegments 編輯中的列在範圍外時仍繪製，且只繪製一次', () => {
  const before = windowSegments({ count: 100, start: 40, end: 60, pinned: 5 });
  assert.deepEqual(before.map(segment => segment.gap ?? [segment.start, segment.end]), [5, [5, 6], 34, [40, 60], 40]);
  const after = windowSegments({ count: 100, start: 40, end: 60, pinned: 80 });
  assert.deepEqual(drawn(after).slice(-2), [59, 80]);
  assert.equal(new Set(after.filter(segment => segment.gap).map(segment => segment.key)).size, 3);
  assert.deepEqual(drawn(windowSegments({ count: 100, start: 40, end: 60, pinned: 50 })).filter(index => index === 50), [50]);
  assert.equal(drawn(windowSegments({ count: 100, start: 40, end: 60, pinned: 100 })).includes(100), false);
});

test('nearestScroll 只捲動需要的距離', () => {
  const viewport = { viewTop: 100, viewBottom: 500 };
  assert.equal(nearestScroll({ top: 200, bottom: 224, ...viewport }), 0);
  assert.equal(nearestScroll({ top: 76, bottom: 100, ...viewport }), -24);
  assert.equal(nearestScroll({ top: 490, bottom: 514, ...viewport }), 14);
});
