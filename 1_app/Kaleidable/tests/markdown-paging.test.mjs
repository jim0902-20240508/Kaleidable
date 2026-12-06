import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageAt, splitPages } from '../src/markdown/paging.js';

function layout(heights) {
  let top = 0;
  const blocks = heights.map((height) => {
    const block = { top, bottom: top + height };
    top = block.bottom;
    return block;
  });
  return { contentHeight: top, blockAt: height => blocks.find(block => height < block.bottom) ?? blocks.at(-1) };
}

const split = (heights, viewHeight, lineHeight = 20) => splitPages({ ...layout(heights), viewHeight, lineHeight });
const tops = pages => pages.map(page => page.top);

function assertCovers(pages, contentHeight) {
  assert.equal(pages[0].top, 0);
  assert.equal(pages.at(-1).bottom, contentHeight);
  pages.slice(1).forEach((page, index) => assert.equal(page.top, pages[index].bottom));
}

test('放不下的行整行移到下一頁', () => {
  const pages = split([20, 20, 20, 20, 20], 50);
  assert.deepEqual(pages, [{ top: 0, bottom: 40 }, { top: 40, bottom: 80 }, { top: 80, bottom: 100 }]);
});

test('剛好放滿時不多留空白，也不多一頁', () => {
  assert.deepEqual(tops(split([20, 20, 20, 20], 40)), [0, 40]);
  assert.deepEqual(tops(split([20, 20], 40)), [0]);
});

test('高度不同的行仍對齊整行', () => {
  assert.deepEqual(tops(split([30, 60, 20, 80, 20], 100)), [0, 90, 190]);
});

test('單行比畫面高時以行高的倍數分段，內容不遺漏', () => {
  const pages = split([20, 200, 20], 90);
  assert.deepEqual(pages, [{ top: 0, bottom: 20 }, { top: 20, bottom: 100 }, { top: 100, bottom: 180 }, { top: 180, bottom: 240 }]);
  assertCovers(pages, 240);
});

test('空內容算一頁，過小或無效的高度不會無限計算', () => {
  assert.equal(split([], 100).length, 1);
  [0, 5, -10].forEach(viewHeight => assertCovers(split([20, 33, 20], viewHeight), 73));
  assertCovers(split([20, 33, 20], 10, 0), 73);
});

test('隨機高度的各頁相連，且不超過畫面高度', () => {
  let seed = 11;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 200; round += 1) {
    const heights = Array.from({ length: 1 + Math.floor(next() * 40) }, () => 20 * (1 + Math.floor(next() * 8)) + (next() < 0.3 ? 7.5 : 0));
    const viewHeight = 40 + Math.floor(next() * 200);
    const pages = split(heights, viewHeight);
    assertCovers(pages, heights.reduce((sum, height) => sum + height, 0));
    pages.forEach(page => assert.ok(page.bottom - page.top <= viewHeight + 0.5));
  }
});

test('換算位置所在的頁，超出範圍時取頭尾', () => {
  const pages = split([20, 20, 20, 20, 20], 50);
  assert.deepEqual([-5, 0, 39, 40, 79.8, 80, 999].map(height => pageAt(pages, height)), [0, 0, 0, 1, 2, 2, 2]);
});

test('區塊有切點時在放得下的最後一個切點換頁', () => {
  const table = layout([20, 100, 20]);
  const cutsOf = block => (block.top === 20 ? [50, 80, 120] : []);
  const pages = splitPages({ ...table, viewHeight: 70, lineHeight: 20, cutsOf });
  assert.deepEqual(pages, [{ top: 0, bottom: 50 }, { top: 50, bottom: 120 }, { top: 120, bottom: 140 }]);
  assertCovers(pages, 140);
});

test('單列高於一頁時仍依行高切分', () => {
  const pages = splitPages({ ...layout([100]), viewHeight: 45, lineHeight: 20, cutsOf: () => [100] });
  assert.deepEqual(tops(pages), [0, 40, 80]);
});
