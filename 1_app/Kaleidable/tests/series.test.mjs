import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seriesValues } from '../src/range/series.js';

test('數字與時長依平均公差延伸，只有一格時 +1', () => {
  assert.deepEqual(seriesValues('number', ['1', '3'], 3), ['5', '7', '9']);
  assert.deepEqual(seriesValues('number', ['0.1', '0.2'], 2), ['0.3', '0.4']);
  assert.deepEqual(seriesValues('number', ['5'], 2), ['6', '7']);
  assert.deepEqual(seriesValues('duration', ['30', '60'], 2), ['90', '120']);
});

test('日期依天數或時間差延伸，帶時間時寫回時間', () => {
  assert.deepEqual(seriesValues('date', ['2026-12-30'], 3), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(seriesValues('date', ['2026-11-27', '2026-12-04'], 1), ['2026-12-11']);
  assert.deepEqual(seriesValues('date', ['2026-11-27_23:00', '2026-11-27_23:30'], 2), ['2026-11-28_00:00', '2026-11-28_00:30']);
  assert.deepEqual(seriesValues('date', ['22:30'], 2), ['23:30', '00:30']);
  assert.deepEqual(seriesValues('date', ['2026-11', '2026-12'], 1), ['2026-11']);
});

test('文字或無法解析的值依序重複來源', () => {
  assert.deepEqual(seriesValues('text', ['a', 'b'], 3), ['a', 'b', 'a']);
  assert.deepEqual(seriesValues('number', ['1', 'x'], 2), ['1', 'x']);
});
