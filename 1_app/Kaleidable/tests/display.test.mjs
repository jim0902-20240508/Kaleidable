import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDisplay } from '../src/schema/display.js';

test('時長樣板：小時、剩餘分鐘、總分鐘，全為 0 的可省略區段拿掉', () => {
  const hm = '[{h}h ][{m}m]';
  assert.equal(formatDisplay('duration', '121', hm), '2h 1m');
  assert.equal(formatDisplay('duration', '60', hm), '1h');
  assert.equal(formatDisplay('duration', '45', hm), '45m');
  assert.equal(formatDisplay('duration', '0', hm), '0');
  assert.equal(formatDisplay('duration', '121', '{M}m'), '121m');
  assert.equal(formatDisplay('duration', '121', '[{h} 小時 ][{m} 分]'), '2 小時 1 分');
  assert.equal(formatDisplay('duration', '90.25', '[{h}h ][{m}m ][{s}s]'), '1h 30m 15s');
  assert.equal(formatDisplay('duration', '0.5', '[{h}h ][{m}m ][{s}s]'), '30s');
  assert.equal(formatDisplay('duration', '121', '{M}m[ {s}s]'), '121m');
  assert.equal(formatDisplay('duration', '1.1667', '{S} 秒'), '70 秒');
  assert.equal(formatDisplay('duration', '61.0167', '{h}:{m}:{s}'), '1:1:1');
});

test('日期樣板：缺少時間或日期的可省略區段拿掉', () => {
  const zh = '{YYYY} 年 {M} 月 {D} 日[ {H} 時 {mm} 分]';
  assert.equal(formatDisplay('date', '2026-11-27_20:57', zh), '2026 年 11 月 27 日 20 時 57 分');
  assert.equal(formatDisplay('date', '2026-11-27', zh), '2026 年 11 月 27 日');
  assert.equal(formatDisplay('date', '2026-01-05_08:03', '{YY}/{MM}/{DD}[ {HH}:{mm}][:{ss}]'), '26/01/05 08:03');
  assert.equal(formatDisplay('date', '2026-01-05_08:03:07', '{YY}/{MM}/{DD}[ {HH}:{mm}][:{ss}]'), '26/01/05 08:03:07');
  assert.equal(formatDisplay('date', '2026-11-27_20:57:05', zh + '[ {s} 秒]'), '2026 年 11 月 27 日 20 時 57 分 5 秒');
  assert.equal(formatDisplay('date', '09:05', '[{YYYY}/{MM}/{DD} ]{H} 時 {mm} 分'), '9 時 05 分');
  assert.equal(formatDisplay('date', '09:05', zh), '9 時 05 分');
});

test('沒有樣板、型別不支援或值無法解析時顯示原值；不認得的代碼原樣保留', () => {
  assert.equal(formatDisplay('date', '2026-11-27', ''), '2026-11-27');
  assert.equal(formatDisplay('number', '121', '{M}m'), '121');
  assert.equal(formatDisplay('duration', '很久', '{M}m'), '很久');
  assert.equal(formatDisplay('date', '下週', '{YYYY}'), '下週');
  assert.equal(formatDisplay('date', '2026-11-27', '{YYYY}{X}'), '2026{X}');
});
