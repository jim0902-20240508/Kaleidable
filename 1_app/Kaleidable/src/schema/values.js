const DATE_INPUT = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T_]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
const TIME_INPUT = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/;
const PARTIAL_DATE = /^(\d{4})(?:[-/.](\d{1,2}))?$/;
const STORED_DATE = /^(\d{4}-\d{2}-\d{2})(?:_(\d{2}:\d{2}(?::\d{2})?))?$/;
const STORED_TIME = /^\d{2}:\d{2}(?::\d{2})?$/;
const DURATION_NUMBER = /^\d+(?:\.\d+)?$/;
const DURATION_CLOCK = /^(\d+):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?$/;
const DURATION_UNITS = /^(?:(\d+(?:\.\d+)?)\s*(?:hr|h|小時|時))?\s*(?:(\d+(?:\.\d+)?)\s*(?:min|m|分鐘|分))?\s*(?:(\d+(?:\.\d+)?)\s*(?:sec|s|秒鐘|秒))?$/i;
const DATE_TIME_SEPARATOR = '_';

const pad = (number, length = 2) => String(number).padStart(length, '0');

function validDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function clockText(hour, minute, second) {
  if (hour > 23 || minute > 59 || (second ?? 0) > 59) return null;
  return `${pad(hour)}:${pad(minute)}${second === undefined ? '' : `:${pad(second)}`}`;
}

const numbers = match => match.slice(1).map(part => (part === undefined ? undefined : Number(part)));

function normalizeDate(text) {
  const trimmed = String(text ?? '').trim();
  const timeOnly = TIME_INPUT.exec(trimmed);
  if (timeOnly) return clockText(...numbers(timeOnly)) ?? trimmed;
  const match = DATE_INPUT.exec(trimmed);
  if (!match) return trimmed;
  const [year, month, day, hour, minute, second] = numbers(match);
  if (!validDate(year, month, day)) return trimmed;
  const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  if (hour === undefined) return date;
  const time = clockText(hour, minute, second);
  return time ? `${date}${DATE_TIME_SEPARATOR}${time}` : trimmed;
}

function dateKind(value) {
  const text = String(value ?? '').trim();
  if (STORED_TIME.test(text)) return 'time';
  const match = STORED_DATE.exec(text);
  if (!match) return '';
  return match[2] ? 'datetime' : 'date';
}

function dateTime(value) {
  const text = normalizeDate(value);
  if (STORED_TIME.test(text)) return Date.parse(`1970-01-01T${text}Z`);
  const match = STORED_DATE.exec(text);
  if (match) return Date.parse(`${match[1]}T${match[2] || '00:00'}Z`);
  const partial = PARTIAL_DATE.exec(text);
  if (!partial) return NaN;
  const month = Number(partial[2] || 1);
  return month >= 1 && month <= 12 ? Date.UTC(Number(partial[1]), month - 1, 1) : NaN;
}

function formatDateTime(time, kind) {
  const date = new Date(time);
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const seconds = date.getUTCSeconds() ? `:${pad(date.getUTCSeconds())}` : '';
  const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}${seconds}`;
  if (kind === 'time') return clock;
  return kind === 'datetime' ? `${day}${DATE_TIME_SEPARATOR}${clock}` : day;
}

export function nowValues(now = new Date()) {
  const local = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
  return { datetime: formatDateTime(local, 'datetime'), date: formatDateTime(local, 'date'), time: formatDateTime(local, 'time') };
}

const MINUTE_PRECISION = 1e4;
const trimMinutes = minutes => String(Math.round(minutes * MINUTE_PRECISION) / MINUTE_PRECISION);
const part = text => Number(text || 0);

export function normalizeDuration(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed || DURATION_NUMBER.test(trimmed)) return trimmed;
  const clock = DURATION_CLOCK.exec(trimmed);
  if (clock) return trimMinutes(part(clock[1]) * 60 + part(clock[2]) + part(clock[3]) / 60);
  const units = DURATION_UNITS.exec(trimmed);
  if (units && (units[1] || units[2] || units[3])) return trimMinutes(part(units[1]) * 60 + part(units[2]) + part(units[3]) / 60);
  return trimmed;
}

export const dateValue = {
  normalize: normalizeDate,
  kind: dateKind,
  time: dateTime,
  format: formatDateTime,
};
