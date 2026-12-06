import { isComparable } from '../table/columns.js';
import { normalizeDuration } from './values.js';

export const SAFE_LINK = /^(https?:|mailto:)/i;

const LIST_SEPARATOR = ';';

const PARSERS = {
  number: value => isComparable('number', value),
  date: value => isComparable('date', value),
  duration: value => isComparable('duration', normalizeDuration(value)),
};

const normalized = value => value.trim().toLowerCase();

const BUILDERS = {
  parse: ({ type }) => PARSERS[type],
  pattern: ({ value }) => {
    const pattern = new RegExp(value, 'i');
    return text => pattern.test(text);
  },
  values: ({ value }) => {
    const accepted = new Set(value.split(LIST_SEPARATOR).map(normalized));
    return text => accepted.has(normalized(text));
  },
};

export const CHECK_KINDS = Object.keys(BUILDERS);

export const canParse = type => Object.hasOwn(PARSERS, type);

let checksByType = new Map();

export function initTypeChecks(rules) {
  const first = new Map();
  (rules || []).forEach((rule) => {
    const key = `${rule.type}\u0000${rule.check}`;
    if (!first.has(key)) first.set(key, rule);
  });
  checksByType = new Map();
  first.forEach((rule) => {
    checksByType.set(rule.type, [...(checksByType.get(rule.type) ?? []), BUILDERS[rule.check](rule)]);
  });
}

export function isValidValue(type, value) {
  const text = String(value ?? '').trim();
  return text === '' || (checksByType.get(type) ?? []).every(check => check(text));
}
