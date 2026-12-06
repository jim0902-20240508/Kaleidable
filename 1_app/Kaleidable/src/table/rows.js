import { cellValue, isComparable } from './columns.js';
import { joinCategory, splitCategory } from '../schema/parse.js';

const COMPARISONS = {
  greater: difference => difference > 0,
  greater_equal: difference => difference >= 0,
  less: difference => difference < 0,
  less_equal: difference => difference <= 0
};

export const GROUP_PREFIX = 'g:';

export const FILTER_OPERATORS = ['contains', 'not_contains', 'equals', 'not_equals', 'greater', 'greater_equal', 'less', 'less_equal', 'empty', 'not_empty'];
export const FILTER_JOINS = ['AND', 'OR'];
export const SORT_DIRECTIONS = ['asc', 'desc'];

export function emptyView() {
  return { sorts: [], filters: [], groupBy: null, hidden: [], widths: {}, unfolded: [], display: {}, collapsed: [] };
}

export const operatorNeedsValue = operator => operator !== 'empty' && operator !== 'not_empty';
export const activeRules = rules => (rules || []).filter(rule => rule.enabled !== false && Number.isInteger(rule.column));
export const activeFilters = filters => (filters || []).filter(rule => rule.enabled !== false && rule.terms?.length > 0 && rule.terms.every(term => Number.isInteger(term.column)));

const singleTerm = rule => (rule && Object.hasOwn(rule, 'column') ? [rule] : []);
const keepsColumn = (term, inRange) => inRange(term?.column) || (term?.column === null && typeof term.missing === 'string');

function sanitizeTerm(term, index) {
  const next = {
    column: term.column,
    operator: FILTER_OPERATORS.includes(term.operator) ? term.operator : 'contains',
    value: String(term.value ?? ''),
    join: index === 0 ? '' : FILTER_JOINS.includes(term.join) ? term.join : 'AND'
  };
  return term.column === null ? { ...next, missing: term.missing } : next;
}

export function sanitizeFilters(filters, columnCount) {
  const inRange = index => Number.isInteger(index) && index >= 0 && index < columnCount;
  return (filters || [])
    .map(rule => ({ terms: Array.isArray(rule?.terms) ? rule.terms : singleTerm(rule), enabled: rule?.enabled !== false }))
    .filter(rule => rule.terms.length > 0 && rule.terms.every(term => keepsColumn(term, inRange)))
    .map(rule => ({ terms: rule.terms.map(sanitizeTerm), enabled: rule.enabled && rule.terms.every(term => inRange(term.column)) }));
}

export function isOnlyValue(row, columnIndex) {
  return row.cells.every((cell, index) => index === columnIndex || String(cell ?? '').trim() === '');
}

const normalizeText = value => String(value ?? '').trim().toLowerCase();
const NORMALIZED_NEEDLE_TYPES = new Set(['date', 'duration', 'checkbox']);
const filterNeedle = (type, value) => normalizeText(NORMALIZED_NEEDLE_TYPES.has(type) ? cellValue.normalize(type, value) : value);

export function matchesFilter(row, filter, type = 'text') {
  const cell = normalizeText(row.cells[filter.column]);
  const needle = filterNeedle(type, filter.value);
  const comparison = COMPARISONS[filter.operator];
  if (comparison) return isComparable(type, cell) && isComparable(type, needle) && comparison(cellValue.compare(type, cell, needle));
  switch (filter.operator) {
    case 'empty': return cell === '';
    case 'not_empty': return cell !== '';
    case 'equals': return cell === needle;
    case 'not_equals': return cell !== needle;
    case 'not_contains': return !needle || !cell.includes(needle);
    default: return !needle || cell.includes(needle);
  }
}

export function matchesCondition(row, terms, columns) {
  const groups = [];
  terms.forEach((term, index) => {
    if (index === 0 || term.join === 'OR') groups.push([]);
    groups[groups.length - 1].push(term);
  });
  return groups.some(group => group.every(term => matchesFilter(row, term, columns[term.column]?.type)));
}

function sortRows(rows, columns, sorts) {
  const rules = activeRules(sorts).filter(rule => columns[rule.column]);
  if (rules.length === 0) return rows;
  const compare = (a, b) => {
    for (const rule of rules) {
      const difference = cellValue.compare(columns[rule.column].type, a.cells[rule.column], b.cells[rule.column]);
      if (difference) return rule.direction === 'desc' ? -difference : difference;
    }
    return 0;
  };
  return rows
    .map((row, order) => ({ row, order }))
    .sort((a, b) => compare(a.row, b.row) || a.order - b.order)
    .map(item => item.row);
}

function newNode(segments) {
  return { segments, rows: [], children: new Map() };
}

function buildGroupTree(rows, columnIndex, isCategory, kept) {
  const root = newNode([]);
  rows.forEach(row => {
    const value = String(row.cells[columnIndex] ?? '');
    const segments = isCategory ? splitCategory(value) : [value.trim()];
    let node = root;
    segments.forEach((segment, depth) => {
      if (!node.children.has(segment)) node.children.set(segment, newNode(segments.slice(0, depth + 1)));
      node = node.children.get(segment);
    });
    if (!isCategory || kept.has(row.id) || !isOnlyValue(row, columnIndex)) node.rows.push(row);
  });
  return root;
}

function countRows(node) {
  return node.rows.length + [...node.children.values()].reduce((sum, child) => sum + countRows(child), 0);
}

function emitNode(node, depth, collapsed, items) {
  node.rows.forEach(row => items.push({ kind: 'row', row }));
  node.children.forEach(child => {
    const key = GROUP_PREFIX + joinCategory(child.segments);
    const isCollapsed = collapsed.has(key);
    items.push({ kind: 'group', key, depth, label: child.segments[child.segments.length - 1], segments: child.segments, count: countRows(child), collapsed: isCollapsed });
    if (!isCollapsed) emitNode(child, depth + 1, collapsed, items);
  });
}

export function arrangeRows(rows, columns, view, kept = new Set()) {
  const filters = activeFilters(view.filters).filter(rule => rule.terms.every(term => columns[term.column]));
  const filtered = rows.filter(row => kept.has(row.id) || filters.every(rule => matchesCondition(row, rule.terms, columns)));
  const sorted = sortRows(filtered, columns, view.sorts);
  const groupColumn = view.groupBy === null || view.groupBy === undefined ? null : columns[view.groupBy];
  if (!groupColumn) return sorted.map(row => ({ kind: 'row', row }));
  const items = [];
  emitNode(buildGroupTree(sorted, view.groupBy, groupColumn.type === 'category', kept),0, new Set(view.collapsed || []), items);
  return items;
}

export const autoPageSize = (availableHeight, rowHeight) => (rowHeight > 0 ? Math.max(1, Math.floor(availableHeight / rowHeight)) : 1);

export const pageCapacity = ({ height, width, tableWidth, scrollbar, headHeight, rowHeight }) =>
  autoPageSize(height - headHeight - (tableWidth > width ? scrollbar : 0), rowHeight);

export const pageSlice = (entries, page, size) => rangeSlice(entries, page * size, (page + 1) * size);

export function rangeSlice(entries, start, end) {
  const items = entries.slice(start, end);
  const rowNumbers = items.filter(entry => entry.kind === 'row').map(entry => entry.r + 1);
  return {
    items,
    from: rowNumbers.length > 0 ? rowNumbers[0] : 0,
    to: rowNumbers.length > 0 ? rowNumbers[rowNumbers.length - 1] : 0,
  };
}
