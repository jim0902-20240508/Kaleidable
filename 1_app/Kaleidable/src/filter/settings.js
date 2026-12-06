import { joinRuleList, parseFilterList, parseSortList, splitRuleList, unmatchedItems } from './rule-text.js';

export const AUTO_CONTENT = 'auto-td';
export const AUTO_HEADER = 'auto-th';
export const ALL_COLUMNS = '*';
export const NO_RULES = '-';
const ORDER_SEPARATOR = '|';

export function fileTitle(path) {
  const name = String(path ?? '').split(/[\\/]/).pop();
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export const sameFileTitle = (file, title, ignoreCase) => (ignoreCase ? file.toLowerCase() === title.toLowerCase() : file === title);

function matchingRows(rules, title, ignoreCase) {
  const named = (rules || []).filter(rule => rule.file);
  const exact = named.filter(rule => rule.file === title);
  const loose = ignoreCase ? named.filter(rule => rule.file !== title && sameFileTitle(rule.file, title, true)) : [];
  return [...exact, ...loose, ...(rules || []).filter(rule => !rule.file)];
}

function firstSpecs(rows, key) {
  const specs = new Map();
  rows.forEach(row => (row[key] || []).forEach(([name, spec]) => { if (!specs.has(name)) specs.set(name, spec); }));
  return specs;
}

function resolveWidths(rows, columns) {
  const byName = firstSpecs(rows, 'widths');
  const byType = firstSpecs(rows, 'typeWidths');
  return Object.fromEntries(columns.map((column, index) => [index, byName.get(column.name) ?? byType.get(column.type) ?? AUTO_HEADER]));
}

function resolveUnfolded(names, columns) {
  const all = names.includes(ALL_COLUMNS);
  return columns.flatMap((column, index) => (all || names.includes(column.name) ? [index] : []));
}

function resolveDisplay(rows, columns) {
  const byName = firstSpecs(rows, 'display');
  const byType = firstSpecs(rows, 'typeDisplay');
  return Object.fromEntries(columns.flatMap((column, index) => {
    const pattern = byName.get(column.name) ?? byType.get(column.type);
    return pattern ? [[index, pattern]] : [];
  }));
}

function resolveTagOrders(rules, path, columns, { ignoreCase = true } = {}) {
  const byName = firstSpecs(matchingRows(rules, fileTitle(path), ignoreCase), 'tagOrder');
  return columns.map(column => byName.get(column.name) ?? []);
}

function resolveViews(rules, path, { ignoreCase = true } = {}) {
  const rows = matchingRows(rules, fileTitle(path), ignoreCase);
  return {
    open: rows.find(row => row.views)?.views ?? null,
    columns: Object.fromEntries(firstSpecs(rows, 'viewColumns')),
    names: Object.fromEntries(firstSpecs(rows, 'viewNames')),
    calendarFormat: rows.find(row => row.calendarFormat)?.calendarFormat ?? null,
  };
}

function resolveLineFilters(rules, path, { ignoreCase = true } = {}) {
  return matchingRows(rules, fileTitle(path), ignoreCase).find(row => row.lineFilters !== null && row.lineFilters !== undefined)?.lineFilters ?? null;
}

function resolveTableSettings(rules, path, columns, { ignoreCase = true } = {}) {
  const rows = matchingRows(rules, fileTitle(path), ignoreCase);
  const first = key => rows.find(row => row[key] !== null && row[key] !== undefined)?.[key] ?? null;
  const names = columns.map(column => column.name);
  const indexOf = name => names.indexOf(name);
  const hidden = [...new Set((first('hidden') || []).map(indexOf).filter(index => index >= 0))];
  const groupBy = indexOf(first('group') ?? '');
  const sorts = first('sorts');
  const filters = first('filters');
  return {
    hidden: hidden.length >= names.length ? hidden.filter(index => index !== 0) : hidden,
    groupBy: groupBy >= 0 ? groupBy : null,
    widths: resolveWidths(rows, columns),
    unfolded: resolveUnfolded(first('unfolded') || [], columns),
    display: resolveDisplay(rows, columns),
    sorts: sorts === null ? null : sorts === NO_RULES ? [] : parseSortList(sorts, names),
    filters: filters === null ? null : filters === NO_RULES ? [] : parseFilterList(filters, names),
  };
}

function unmatchedTableRules(rules, path, columns, { ignoreCase = true } = {}) {
  const rows = matchingRows(rules, fileTitle(path), ignoreCase);
  const names = columns.map(column => column.name);
  const textOf = key => rows.find(row => row[key] !== null && row[key] !== undefined)?.[key] ?? null;
  const usable = text => (text === null || text === NO_RULES ? '' : text);
  return {
    sorts: unmatchedItems.sort(usable(textOf('sorts')), names),
    filters: unmatchedItems.filter(usable(textOf('filters')), names),
  };
}

export const splitNames = splitRuleList;
export const joinNames = joinRuleList;

export const formatTagColors = items => (items || []).map(({ tag, color }) => (tag ? `${tag}:${color}` : color)).join(';');

export const formatRow = rule => [
  rule.file,
  rule.name,
  joinNames(rule.columns),
  joinNames(rule.types),
  rule.condition,
  rule.fg,
  rule.bg,
  formatTagColors(rule.tagFg),
  formatTagColors(rule.tagBg),
  rule.enabled === false ? '0' : ''
];

export const TABLE_FIELDS = ['file', 'hidden', 'group', 'widths', 'type_widths', 'unfolded', 'display', 'type_display', 'sorts', 'filters', 'tag_order', 'views', 'view_columns', 'view_names', 'line_filters', 'calendar_format'];

const EMPTY_TABLE_ROW = { file: '', hidden: null, group: null, widths: [], typeWidths: [], unfolded: null, display: [], typeDisplay: [], sorts: null, filters: null, tagOrder: [], views: null, viewColumns: [], viewNames: [], lineFilters: null, calendarFormat: null };

const formatSpecs = specs => joinNames((specs || []).map(([name, spec]) => `${name}:${spec}`));

const formatTagOrders = orders => formatSpecs((orders || []).map(([name, tags]) => [name, joinRuleList(tags, ORDER_SEPARATOR)]));

const blankIfNull = value => (value === null || value === undefined ? '' : String(value));

export const formatTableRow = row => [
  row.file,
  joinNames(row.hidden || []),
  blankIfNull(row.group),
  formatSpecs(row.widths),
  formatSpecs(row.typeWidths),
  joinNames(row.unfolded || []),
  formatSpecs(row.display),
  formatSpecs(row.typeDisplay),
  blankIfNull(row.sorts),
  blankIfNull(row.filters),
  formatTagOrders(row.tagOrder),
  joinNames(row.views || []),
  formatSpecs(row.viewColumns),
  formatSpecs(row.viewNames),
  blankIfNull(row.lineFilters),
  blankIfNull(row.calendarFormat)
];

export function fileRowIndex(rows, title, ignoreCase = true) {
  const exact = rows.findIndex(row => row.file === title);
  return exact >= 0 || !ignoreCase ? exact : rows.findIndex(row => row.file && sameFileTitle(row.file, title, true));
}

function upsertFileRow(rows, title, patch, { ignoreCase = true } = {}) {
  const index = fileRowIndex(rows, title, ignoreCase);
  if (index < 0) return [...rows, { ...EMPTY_TABLE_ROW, file: title, ...patch }];
  return rows.map((row, position) => (position === index ? { ...row, ...patch } : row));
}

function mergeDisplay(display, name, pattern, { keepEmpty = false } = {}) {
  const rest = (display || []).filter(([existing]) => existing !== name);
  return pattern || keepEmpty ? [...rest, [name, pattern]] : rest;
}

function typeDisplayPattern(rules, path, type, { ignoreCase = true } = {}) {
  return firstSpecs(matchingRows(rules, fileTitle(path), ignoreCase), 'typeDisplay').get(type) || '';
}

function mergeSize(sizes, name, size) {
  const rest = (sizes || []).filter(([existing]) => existing !== name);
  return size === null ? rest : [...rest, [name, size]];
}

export const tableSettings = {
  resolve: resolveTableSettings,
  unmatched: unmatchedTableRules,
  typeDisplay: typeDisplayPattern,
  tagOrders: resolveTagOrders,
  views: resolveViews,
  lineFilters: resolveLineFilters,
};

export const fileRow = {
  upsert: upsertFileRow,
  mergeDisplay: mergeDisplay,
  mergeSize: mergeSize,
};
