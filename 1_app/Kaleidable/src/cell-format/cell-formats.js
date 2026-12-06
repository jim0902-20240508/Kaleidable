import { fileTitle, sameFileTitle } from '../filter/settings.js';
import { CURRENT_CELL, parseCondition } from '../filter/rule-text.js';
import { matchesCondition } from '../table/rows.js';

const WHOLE_ROW = '*';
const NO_FORMAT = { fg: null, bg: null };

function targetColumns(rule, columns) {
  const anyName = rule.columns.length === 0 || rule.columns.includes(WHOLE_ROW);
  const named = column => anyName || rule.columns.some(name => sameFileTitle(name, column.name, true));
  const typed = column => rule.types.length === 0 || rule.types.includes(column.type);
  return new Set([...columns.keys()].filter(index => named(columns[index]) && typed(columns[index])));
}

function conditionTest(text, columns) {
  if (text.trim() === '') return () => true;
  const condition = parseCondition(text, columns.map(column => column.name), [], { implicitColumn: true });
  if (!condition) return null;
  const { terms } = condition;
  if (!terms.some(term => term.column === CURRENT_CELL)) return row => matchesCondition(row, terms, columns);
  return (row, columnIndex) => matchesCondition(row, terms.map(term => (term.column === CURRENT_CELL ? { ...term, column: columnIndex } : term)), columns);
}

const tagItems = items => items ?? [];

export function compileFormats(rules, { path, columns, ignoreCase = true }) {
  const title = fileTitle(path);
  return (rules || []).flatMap((rule, index) => {
    if (rule.enabled === false || (rule.file && !sameFileTitle(rule.file, title, ignoreCase)) || (!rule.fg && !rule.bg && tagItems(rule.tagFg).length === 0 && tagItems(rule.tagBg).length === 0)) return [];
    const test = conditionTest(rule.condition, columns);
    return test ? [{ index, fg: Boolean(rule.fg), bg: Boolean(rule.bg), tagFg: tagItems(rule.tagFg), tagBg: tagItems(rule.tagBg), targets: targetColumns(rule, columns), test }] : [];
  });
}

export function cellFormat(compiled, row, columnIndex) {
  if (compiled.length === 0) return NO_FORMAT;
  let fg = null;
  let bg = null;
  for (const rule of compiled) {
    const wanted = (rule.fg && fg === null) || (rule.bg && bg === null);
    if (!wanted || !rule.targets.has(columnIndex) || !rule.test(row, columnIndex)) continue;
    if (rule.fg && fg === null) fg = rule.index;
    if (rule.bg && bg === null) bg = rule.index;
    if (fg !== null && bg !== null) break;
  }
  return { fg, bg };
}

function firstTagColor(rules, key, tag) {
  for (const rule of rules) {
    const position = rule[key].findIndex(item => !item.tag || item.tag.toLowerCase() === tag.toLowerCase());
    if (position >= 0) return `${rule.index}-${position}`;
  }
  return null;
}

const tagColors = (rules, tag) => ({ fg: firstTagColor(rules, 'tagFg', tag), bg: firstTagColor(rules, 'tagBg', tag) });

function tagFormat(compiled, row, columnIndex, tag) {
  const rules = compiled.filter(rule => (rule.tagFg.length > 0 || rule.tagBg.length > 0) && rule.targets.has(columnIndex) && rule.test(row, columnIndex));
  return rules.length === 0 ? NO_FORMAT : tagColors(rules, tag);
}

const MAX_TAG_COLOR_SUGGESTIONS = 50;

function suggestTagColors(text, tags, colors) {
  const itemStart = text.lastIndexOf(';') + 1;
  const item = text.slice(itemStart);
  const colon = item.lastIndexOf(':');
  const start = itemStart + colon + 1;
  const query = text.slice(start).trim().toLowerCase();
  const used = new Set(text.slice(0, itemStart).split(';').map(part => part.slice(0, Math.max(0, part.lastIndexOf(':'))).trim()));
  const tagItemsFound = colon >= 0 ? [] : tags
    .filter(tag => !used.has(tag) && tag.toLowerCase().includes(query))
    .map(tag => ({ kind: 'tag', label: tag, insert: `${tag}:` }));
  const colorItems = colors
    .filter(({ name, label }) => name.toLowerCase().includes(query) || label.toLowerCase().includes(query))
    .map(({ name, label }) => ({ kind: 'color', label: `${label} ${name}`, insert: name }));
  return { start, items: [...tagItemsFound, ...colorItems].slice(0, MAX_TAG_COLOR_SUGGESTIONS) };
}

export const formatClasses = ({ fg, bg }) => [fg !== null && `format-fg-${fg}`, bg !== null && `format-bg-${bg}`].filter(Boolean);

const tagFormatClasses = ({ fg, bg }) => [fg !== null && `format-tag-fg-${fg}`, bg !== null && `format-tag-bg-${bg}`].filter(Boolean);

const cssColor = value => (value.startsWith('--') ? `var(${value})` : value);

export function formatStyles(rules) {
  return (rules || []).flatMap((rule, index) => [
    rule.fg && `.data-table .format-fg-${index}, .data-table .format-fg-${index} .cell-text, .format-preview.format-fg-${index} { color: ${cssColor(rule.fg)}; }`,
    rule.bg && `.data-table .format-bg-${index}, .format-preview.format-bg-${index} { background: ${cssColor(rule.bg)}; }`,
    ...tagItems(rule.tagFg).map(({ color }, item) => `.data-table .global-card.format-tag-fg-${index}-${item}, .format-preview .global-card.format-tag-fg-${index}-${item} { color: ${cssColor(color)}; }`),
    ...tagItems(rule.tagBg).map(({ color }, item) => `.data-table .global-card.format-tag-bg-${index}-${item}, .format-preview .global-card.format-tag-bg-${index}-${item} { background: ${cssColor(color)}; }`)
  ]).filter(Boolean).join('\n');
}

export const tagFormats = {
  colors: tagColors,
  match: tagFormat,
  suggest: suggestTagColors,
  classes: tagFormatClasses,
};
