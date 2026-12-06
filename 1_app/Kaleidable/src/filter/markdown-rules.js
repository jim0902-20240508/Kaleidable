import { signal } from '@preact/signals';
import { pathsCaseSensitive } from '@global/workspace/path-rule.js';
import { formatLineRules, parseLineRules } from '../markdown/line-filter.js';
import { NO_RULES, fileTitle, tableSettings } from './settings.js';
import { tableRules, tablesFile, updateFileRow } from './tables.js';

const STORAGE_PREFIX = 'kaleidable_line_filters:';

const edited = signal(new Map());

const matchOptions = () => ({ ignoreCase: !pathsCaseSensitive() });

function readText(path) {
  const fromFile = tablesFile.value ? tableSettings.lineFilters(tableRules.peek(), path, matchOptions()) : null;
  try {
    return fromFile ?? localStorage.getItem(STORAGE_PREFIX + path) ?? '';
  } catch {
    return fromFile ?? '';
  }
}

const parsed = new Map();

function stored(path) {
  const text = readText(path);
  if (!parsed.has(text)) parsed.set(text, parseLineRules(text === NO_RULES ? '' : text));
  return parsed.get(text);
}

const editKey = path => `${tablesFile.value}\u0000${path}`;

export const lineRulesOf = path => edited.value.get(editKey(path)) ?? stored(path);

export function setLineRules(path, rules) {
  const { unmatched } = lineRulesOf(path);
  edited.value = new Map(edited.peek()).set(editKey(path), { rules, unmatched });
  const text = formatLineRules(rules, unmatched) || NO_RULES;
  localStorage.setItem(STORAGE_PREFIX + path, text);
  if (tablesFile.value) updateFileRow(fileTitle(path), { lineFilters: text }, matchOptions());
}
