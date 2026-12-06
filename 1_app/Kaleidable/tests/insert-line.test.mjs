import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnInsertIndex, movedOrder, nearestBoundary } from '../src/structure/boundary.js';

test('nearestBoundary 回傳容許範圍內最近的格線', () => {
  const edges = [0, 24, 48];
  assert.equal(nearestBoundary(0, edges, 6), 0);
  assert.equal(nearestBoundary(-5, edges, 6), 0);
  assert.equal(nearestBoundary(20, edges, 6), 1);
  assert.equal(nearestBoundary(30, edges, 6), 1);
  assert.equal(nearestBoundary(54, edges, 6), 2);
});

test('nearestBoundary 離格線太遠或沒有格線時回傳 -1', () => {
  assert.equal(nearestBoundary(12, [0, 24], 6), -1);
  assert.equal(nearestBoundary(55, [0, 24, 48], 6), -1);
  assert.equal(nearestBoundary(0, [], 6), -1);
});

test('nearestBoundary 距離相同時取前面的格線', () => {
  assert.equal(nearestBoundary(5, [0, 10], 6), 0);
});

test('columnInsertIndex 有隱藏欄時緊接在左側顯示的欄之後', () => {
  assert.equal(columnInsertIndex([1, 4, 5], 0), 1);
  assert.equal(columnInsertIndex([1, 4, 5], 1), 2);
  assert.equal(columnInsertIndex([1, 4, 5], 3), 6);
  assert.equal(columnInsertIndex([], 0), 0);
});

test('movedOrder 把選取的項目整組放到指定的線，順序不變時為 null', () => {
  assert.deepEqual(movedOrder(4, [0], 3), [1, 2, 0, 3]);
  assert.deepEqual(movedOrder(4, [3, 1], 0), [1, 3, 0, 2]);
  assert.deepEqual(movedOrder(4, [0, 3], 2), [1, 0, 3, 2]);
  assert.equal(movedOrder(4, [1], 1), null);
  assert.equal(movedOrder(4, [1], 2), null);
  assert.equal(movedOrder(4, [0, 1, 2, 3], 2), null);
});
