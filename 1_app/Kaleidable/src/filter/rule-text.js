import { operatorNeedsValue } from '../table/rows.js';

export const SORT_ARROWS = { asc: '↑', desc: '↓' };
const MAX_VALUE_SUGGESTIONS = 10;
const BOUNDARY = /[\s~!=<>↑↓]/;

export const FILTER_TOKENS = [
  { operator: 'not_contains', text: '!~' },
  { operator: 'not_equals', text: '!=' },
  { operator: 'greater_equal', text: '>=' },
  { operator: 'less_equal', text: '<=' },
  { operator: 'greater', text: '>' },
  { operator: 'less', text: '<' },
  { operator: 'contains', text: '~' },
  { operator: 'equals', text: '=' }
];

const EMPTY_OPERATORS = { equals: 'empty', not_equals: 'not_empty' };
const TOKEN_TEXT = { ...Object.fromEntries(FILTER_TOKENS.map(token => [token.operator, token.text])), empty: '=', not_empty: '!=' };

const sortTokens = () => Object.entries(SORT_ARROWS).map(([direction, text]) => ({ direction, text }));

function matchColumn(text, names, preferred) {
  const lower = text.toLowerCase();
  let best = -1;
  names.forEach((name, index) => {
    if (!name || !lower.startsWith(name.toLowerCase())) return;
    if (text.length > name.length && !BOUNDARY.test(text[name.length])) return;
    const longer = best === -1 || name.length > names[best].length;
    const preferredTie = best !== -1 && name.length === names[best].length && index === preferred;
    if (longer || preferredTie) best = index;
  });
  if (best === -1) return null;
  const afterName = text.slice(names[best].length);
  const rest = afterName.trimStart();
  return { column: best, rest, restStart: text.length - rest.length, complete: afterName.length > 0 };
}

function matchFilterToken(rest) {
  const token = FILTER_TOKENS.find(item => rest.startsWith(item.text));
  if (!token) return null;
  const value = rest.slice(token.text.length);
  const operator = value.trim() === '' ? EMPTY_OPERATORS[token.operator] ?? token.operator : token.operator;
  return { ...token, operator, value };
}

const stripSeparator = value => value.replace(/^\s/, '');

const JOIN_PATTERN = / (AND|OR) /;
const LAST_JOIN = / (?:AND|OR) (?!.* (?:AND|OR) )/s;

export function formatFilter(rule, names) {
  const name = Number.isInteger(rule.column) ? names[rule.column] : rule.missing;
  if (name === undefined || name === null) return '';
  const head = `${name} ${TOKEN_TEXT[rule.operator] ?? ''}`;
  const value = rule.value ?? '';
  return operatorNeedsValue(rule.operator) && value !== '' ? `${head} ${value}` : head;
}

export const formatSort = (rule, names) =>
  (Number.isInteger(rule.column) ? `${names[rule.column] ?? ''} ${SORT_ARROWS[rule.direction] ?? ''}` : '');

export const CURRENT_CELL = 'cell';

const currentCell = text => (matchFilterToken(text) ? { column: CURRENT_CELL, rest: text } : null);

export function parseFilter(text, names, preferred, { implicitColumn = false } = {}) {
  const trimmed = text.trimStart();
  const column = matchColumn(trimmed, names, preferred) ?? (implicitColumn ? currentCell(trimmed) : null);
  if (!column) return null;
  const token = matchFilterToken(column.rest);
  if (!token) return null;
  return { column: column.column, operator: token.operator, value: operatorNeedsValue(token.operator) ? stripSeparator(token.value) : '' };
}

const JOIN_WORDS = / (AND|OR)(?= )/g;
const ESCAPED_JOIN_WORDS = / \\(AND|OR)(?= )/g;
const escapeJoins = text => text.replace(JOIN_WORDS, ' \\$1');
const unescapeJoins = text => text.replace(ESCAPED_JOIN_WORDS, ' $1');

export const formatCondition = (terms, names) =>
  (terms || []).map((term, index) => (index === 0 ? '' : ` ${term.join} `) + escapeJoins(formatFilter(term, names))).join('');

export function parseCondition(text, names, preferred = [], options = {}) {
  const parts = text.split(JOIN_PATTERN);
  const terms = [];
  for (let index = 0; index < parts.length; index += 2) {
    const term = parseFilter(unescapeJoins(parts[index]), names, preferred[index / 2], options);
    if (!term) return null;
    terms.push({ ...term, join: index === 0 ? '' : parts[index - 1] });
  }
  return { terms };
}

export function parseSort(text, names, preferred) {
  const column = matchColumn(text.trim(), names, preferred);
  const token = column && sortTokens().find(item => item.text === column.rest.trim());
  return token ? { column: column.column, direction: token.direction } : null;
}

const LIST_SEPARATOR = ';';
const ESCAPE = '\\';
const DISABLED_MARK = '#';

export function splitRuleList(text) {
  const items = [];
  let current = '';
  const source = String(text ?? '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === ESCAPE && index + 1 < source.length) {
      current += source[index + 1];
      index += 1;
    } else if (char === LIST_SEPARATOR) {
      items.push(current);
      current = '';
    } else current += char;
  }
  items.push(current);
  return items.map(item => item.trim()).filter(Boolean);
}

export const joinRuleList = (items, separator = LIST_SEPARATOR) => items
  .map(item => item.replaceAll(ESCAPE, ESCAPE + ESCAPE).replaceAll(separator, ESCAPE + separator))
  .join(separator);

function partitionRuleList(text, parse) {
  const rules = [];
  const unmatched = [];
  splitRuleList(text).forEach((item) => {
    const disabled = item.startsWith(DISABLED_MARK);
    const rule = parse(disabled ? item.slice(DISABLED_MARK.length).trim() : item);
    if (rule) rules.push({ ...rule, enabled: !disabled });
    else unmatched.push(item);
  });
  return { rules, unmatched };
}

const markDisabled = (rule, text) => (rule.enabled === false ? `${DISABLED_MARK} ${text}` : text);

const parseSortItem = names => item => parseSort(item, names);
const parseFilterItem = names => item => parseCondition(item, names);

export const parseSortList = (text, names) => partitionRuleList(text, parseSortItem(names)).rules;

const unmatchedSortItems = (text, names) => partitionRuleList(text, parseSortItem(names)).unmatched;

export const formatSortList = (sorts, names, unmatched = []) => joinRuleList([...(sorts || [])
  .filter(rule => Number.isInteger(rule.column))
  .map(rule => markDisabled(rule, formatSort(rule, names))), ...unmatched]);

export const parseFilterList = (text, names) => partitionRuleList(text, parseFilterItem(names)).rules;

const unmatchedFilterItems = (text, names) => partitionRuleList(text, parseFilterItem(names)).unmatched;

export const formatFilterList = (filters, names, unmatched = []) => joinRuleList([...(filters || [])
  .filter(rule => rule.terms?.length > 0)
  .map(rule => markDisabled(rule, formatCondition(rule.terms, names))), ...unmatched]);

function columnSuggestions(text, names) {
  const query = text.trim().toLowerCase();
  const scored = names
    .map((name, index) => ({ name, index, at: name.toLowerCase().indexOf(query) }))
    .filter(item => item.name && item.at !== -1);
  scored.sort((a, b) => (b.at === 0) - (a.at === 0) || a.index - b.index);
  return { start: 0, items: scored.map(item => ({ kind: 'column', label: item.name, insert: `${item.name} ` })) };
}

function valueSuggestions(rows, column, query, start) {
  const needle = query.trim().toLowerCase();
  const seen = new Set();
  const items = [];
  for (const row of rows) {
    const value = String(row.cells[column] ?? '').trim();
    if (!value || seen.has(value) || !value.toLowerCase().includes(needle) || value === query.trim()) continue;
    seen.add(value);
    items.push({ kind: 'value', label: value, insert: value });
    if (items.length >= MAX_VALUE_SUGGESTIONS) break;
  }
  return { start, items };
}

export function suggestRule(text, options) {
  const join = options.kind === 'filter' ? LAST_JOIN.exec(text) : null;
  if (!join) return suggestTerm(text, options);
  const offset = join.index + join[0].length;
  const result = suggestTerm(text.slice(offset), options);
  return { ...result, start: result.start + offset };
}

function suggestTerm(text, { kind, names, rows = [] }) {
  const leading = text.length - text.trimStart().length;
  const column = matchColumn(text.slice(leading), names);
  if (!column || !column.complete) {
    const result = columnSuggestions(text, names);
    return { ...result, start: leading };
  }
  const restStart = leading + column.restStart;
  if (kind === 'sort') {
    const items = sortTokens()
      .filter(token => token.text.startsWith(column.rest) && token.text !== column.rest)
      .map(token => ({ kind: 'direction', direction: token.direction, label: token.text, insert: token.text }));
    return { start: restStart, items };
  }
  const token = matchFilterToken(column.rest);
  if (token && /^\s/.test(token.value)) {
    const valueOffset = token.text.length + (token.value.length - token.value.trimStart().length);
    return valueSuggestions(rows, column.column, token.value.trimStart(), restStart + valueOffset);
  }
  const items = FILTER_TOKENS
    .filter(item => item.text.startsWith(column.rest))
    .map(item => ({ kind: 'operator', operator: item.operator, label: item.text, insert: `${item.text} ` }));
  return { start: restStart, items };
}

export const applySuggestion = (text, start, item) => text.slice(0, start) + item.insert;

export const suggestionChangesText = (text, start, item) => applySuggestion(text, start, item).trim() !== text.trim();

export const unmatchedItems = {
  sort: unmatchedSortItems,
  filter: unmatchedFilterItems,
};
