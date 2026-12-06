import { formatDisplay } from '../schema/display.js';
import { dateValue } from '../schema/values.js';

export const CALENDAR_MODES = ['year', 'month', 'week', 'day'];
export const DAYS_PER_WEEK = 7;
export const MONTHS_PER_YEAR = 12;
export const HOURS_PER_DAY = 24;

const THURSDAY = 4;
const MONDAY = 1;
const DAY_MS = 86400000;
const ENTRY = /^(\d{4}-\d{2}-\d{2})(?:_(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

export const twoDigits = number => String(number).padStart(2, '0');
export const dayKey = date => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
export const addDays = (date, step) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + step);
export const isoWeekday = date => date.getDay() || DAYS_PER_WEEK;

export const weekStart = (date, firstDay) => addDays(date, -((isoWeekday(date) - firstDay + DAYS_PER_WEEK) % DAYS_PER_WEEK));

export function weekDays(date, firstDay) {
  const start = weekStart(date, firstDay);
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => addDays(start, index));
}

export function monthDays(date, firstDay) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const start = weekStart(first, firstDay);
  const leading = (isoWeekday(first) - firstDay + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  const count = Math.ceil((leading + length) / DAYS_PER_WEEK) * DAYS_PER_WEEK;
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export function weekNumber(date, firstDay) {
  const monday = weekDays(date, firstDay).find(day => isoWeekday(day) === MONDAY);
  const thursday = addDays(monday, THURSDAY - MONDAY);
  const elapsed = Math.round((thursday - new Date(thursday.getFullYear(), 0, 1)) / DAY_MS);
  return { year: thursday.getFullYear(), week: Math.floor(elapsed / DAYS_PER_WEEK) + 1 };
}

export function shiftDate(date, mode, step) {
  if (mode === 'year') return new Date(date.getFullYear() + step, date.getMonth(), 1);
  if (mode === 'month') return new Date(date.getFullYear(), date.getMonth() + step, 1);
  return addDays(date, mode === 'week' ? step * DAYS_PER_WEEK : step);
}

export const formatDay = (pattern, date) => formatDisplay('date', dayKey(date), pattern);

export const formatClock = (pattern, entry) => formatDisplay('date', `${twoDigits(entry.hour)}:${entry.minute}:${entry.second ?? '00'}`, pattern);

export function formatWeek(pattern, date, firstDay) {
  const { year, week } = weekNumber(date, firstDay);
  const filled = pattern.replaceAll('{YYYY}', String(year)).replaceAll('{WW}', twoDigits(week)).replaceAll('{W}', String(week));
  return formatDay(filled, weekStart(date, firstDay));
}

export function parseEntry(value) {
  const found = ENTRY.exec(dateValue.normalize(value ?? ''));
  if (!found) return null;
  const [, day, hour, minute, second] = found;
  return { day, hour: hour === undefined ? null : Number(hour), minute, second };
}

export function movedValue(value, day, hour) {
  const entry = parseEntry(value);
  if (!entry) return null;
  const nextHour = hour === undefined ? entry.hour : hour;
  if (nextHour === null) return day;
  const seconds = entry.second === undefined ? '' : `:${entry.second}`;
  return `${day}_${twoDigits(nextHour)}:${entry.minute ?? '00'}${seconds}`;
}

const timeOrder = ({ entry }) => (entry.hour === null ? '' : `${twoDigits(entry.hour)}:${entry.minute}:${entry.second ?? '00'}`);

export function entriesByDay(rows, columnIndex) {
  const days = new Map();
  rows.forEach((row) => {
    const entry = parseEntry(row.cells[columnIndex]);
    if (!entry) return;
    if (!days.has(entry.day)) days.set(entry.day, []);
    days.get(entry.day).push({ row, entry });
  });
  days.forEach(list => list.sort((a, b) => timeOrder(a).localeCompare(timeOrder(b))));
  return days;
}
