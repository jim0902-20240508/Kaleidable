import { dateValue, normalizeDuration } from './values.js';

const SEGMENT = /\[([^\]]*)\]|([^[]+)/g;
const TOKEN = /\{(\w+)\}/g;
const DATE_PART = /^(\d{4})-(\d{2})-(\d{2})/;
const TIME_PART = /(\d{2}):(\d{2})(?::(\d{2}))?$/;

function durationTokens(value) {
  const total = Number(normalizeDuration(value));
  if (String(value ?? '').trim() === '' || !Number.isFinite(total)) return null;
  const seconds = Math.round(total * 60);
  return { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60), s: seconds % 60, M: Math.floor(seconds / 60), S: seconds };
}

function dateTokens(value) {
  const text = dateValue.normalize(value);
  const kind = dateValue.kind(text);
  if (!kind) return null;
  const date = kind === 'time' ? null : DATE_PART.exec(text);
  const time = kind === 'date' ? null : TIME_PART.exec(text);
  return {
    YYYY: date?.[1],
    YY: date?.[1].slice(2),
    MM: date?.[2],
    M: date && String(Number(date[2])),
    DD: date?.[3],
    D: date && String(Number(date[3])),
    HH: time?.[1],
    H: time && String(Number(time[1])),
    mm: time?.[2],
    ss: time?.[3],
    s: time?.[3] && String(Number(time[3])),
  };
}

const TOKENS_OF = { duration: durationTokens, date: dateTokens };

function renderSegment(text, tokens, { optional, dropZero }) {
  let missing = false;
  let used = 0;
  let zeros = 0;
  const rendered = text.replace(TOKEN, (whole, name) => {
    if (!Object.hasOwn(tokens, name)) return whole;
    const token = tokens[name];
    if (token === undefined || token === null) {
      missing = true;
      return '';
    }
    used += 1;
    if (Number(token) === 0) zeros += 1;
    return String(token);
  });
  if (optional && (missing || (dropZero && used > 0 && zeros === used))) return '';
  if (missing && used === 0) return '';
  return rendered;
}

export const hasDisplayFormat = type => Object.hasOwn(TOKENS_OF, type);

export function formatDisplay(type, value, pattern) {
  const raw = String(value ?? '');
  if (!pattern || !hasDisplayFormat(type)) return raw;
  const tokens = TOKENS_OF[type](raw);
  if (!tokens) return raw;
  const dropZero = type === 'duration';
  let result = '';
  for (const [, optional, plain] of pattern.matchAll(SEGMENT)) {
    result += optional !== undefined ? renderSegment(optional, tokens, { optional: true, dropZero }) : renderSegment(plain, tokens, { optional: false, dropZero });
  }
  return result.trim() || raw;
}
