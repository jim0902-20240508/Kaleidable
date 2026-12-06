import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, formatClock, formatDay, formatWeek, monthDays, movedValue, parseEntry, weekDays } from '../src/views/calendar-dates.js';

const SUNDAY = 7;
const date = new Date(2026, 11, 5);

test('星期日起的週與月格', () => {
  assert.equal(dayKey(weekDays(date, SUNDAY)[0]), '2026-11-29');
  const days = monthDays(date, SUNDAY);
  assert.equal(days.length, 35);
  assert.equal(dayKey(days[0]), '2026-11-29');
});

test('標題與時間格式', () => {
  assert.equal(formatDay('{YYYY}-{MM}-{DD}', date), '2026-12-05');
  assert.equal(formatWeek('{YYYY}-W{WW}', date, SUNDAY), '2026-W49');
  assert.equal(formatWeek('{YYYY}年 第{W}週', new Date(2026, 0, 6), SUNDAY), '2026年 第2週');
  assert.equal(formatDay('{YYYY}年{M}月{D}日', date), '2026年12月5日');
  assert.equal(formatClock('{HH}:{mm}:{ss}', parseEntry('2026-12-05_09:30')), '09:30:00');
});

test('拖曳改日期與小時，保留分與秒', () => {
  assert.equal(movedValue('2026-12-05_09:30:15', '2026-12-07'), '2026-12-07_09:30:15');
  assert.equal(movedValue('2026-12-05_09:30', '2026-12-07', 14), '2026-12-07_14:30');
  assert.equal(movedValue('2026-12-05', '2026-12-07', 8), '2026-12-07_08:00');
  assert.equal(movedValue('2026-12-05_09:30', '2026-12-07', null), '2026-12-07');
  assert.equal(movedValue('不是日期', '2026-12-07'), null);
});
