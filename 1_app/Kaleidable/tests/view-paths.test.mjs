import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planViewMoves } from '../src/tabs/view-paths.js';

const ignoreCase = path => path.toLowerCase();
const remap = path => (path.toLowerCase().startsWith('d:/x/') ? `D:/Y/${path.slice(5)}` : path);

test('planViewMoves 只搬資料夾底下的路徑，含子資料夾', () => {
  const plan = planViewMoves(['D:/X/a.csv', 'D:/X/sub/b.csv', 'D:/XX/c.csv'], remap, '', ignoreCase);
  assert.deepEqual(plan.sources, ['D:/X/a.csv', 'D:/X/sub/b.csv']);
  assert.deepEqual(plan.moves, [{ from: 'D:/X/a.csv', to: 'D:/Y/a.csv' }, { from: 'D:/X/sub/b.csv', to: 'D:/Y/sub/b.csv' }]);
});

test('planViewMoves 大小寫不同的重複路徑只搬一份，優先保留作用中的路徑', () => {
  const paths = ['D:/X/a.csv', 'd:/x/a.csv'];
  assert.deepEqual(planViewMoves(paths, remap, '', ignoreCase).moves, [{ from: 'D:/X/a.csv', to: 'D:/Y/a.csv' }]);
  const preferred = planViewMoves(paths, remap, 'd:/x/a.csv', ignoreCase);
  assert.deepEqual(preferred.moves, [{ from: 'd:/x/a.csv', to: 'D:/Y/a.csv' }]);
  assert.deepEqual(preferred.sources, paths);
});

test('planViewMoves 重複出現的路徑只算一次，沒有要搬的時回傳空清單', () => {
  assert.deepEqual(planViewMoves(['D:/X/a.csv', 'D:/X/a.csv'], remap, '', ignoreCase).sources, ['D:/X/a.csv']);
  assert.deepEqual(planViewMoves(['E:/a.csv'], remap, '', ignoreCase), { sources: [], moves: [] });
});

test('planViewMoves 區分大小寫的平台上，大小寫不同的路徑分開搬移', () => {
  const sensitiveRemap = path => (path.startsWith('/data/x/') ? `/data/y/${path.slice(8)}` : path);
  const plan = planViewMoves(['/data/x/a.csv', '/data/x/A.csv'], sensitiveRemap, '', path => path);
  assert.deepEqual(plan.moves.map(move => move.to), ['/data/y/a.csv', '/data/y/A.csv']);
});
