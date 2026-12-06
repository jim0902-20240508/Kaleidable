import { computed, signal } from '@preact/signals';
import { globalUndoManager } from './undo.js';
import { SORT_DIRECTIONS, arrangeRows, emptyView, sanitizeFilters } from '../table/rows.js';
import { ALL_COLUMNS, NO_RULES, fileTitle, tableSettings } from '../filter/settings.js';
import { saveColumnDisplay, saveColumnWidths, tableRules, tablesFile, updateFileRow } from '../filter/tables.js';
import { formatFilterList, formatSortList } from '../filter/rule-text.js';
import { tagValue } from '../table/columns.js';
import { planViewMoves } from '../tabs/view-paths.js';
import { pageMemory } from '@global/paging/pages.js';
import { createMatcher } from '../search/search.js';
import { pathKey, pathRuleConfirmed, pathsCaseSensitive } from '@global/workspace/path-rule.js';

const VIEW_STORAGE_PREFIX = 'kaleidable_table_view:';
const STORED_KEYS = ['sorts', 'filters', 'collapsed'];
const FILE_RULE_KEYS = ['sorts', 'filters'];
const SESSION_KEYS = Object.keys(emptyView()).filter(key => !STORED_KEYS.includes(key));

export const table = signal({ columns: [], rows: [] });
export const columnNames = () => table.value.columns.map(column => column.name);
export const view = signal(emptyView());
export const viewSwitches = signal(0);
export const searchText = signal('');
export const viewFile = signal('');

export const visibleColumns = computed(() => table.value.columns.map((_, index) => index).filter(index => !view.value.hidden.includes(index)));
export const searchRegex = signal(false);
export const searchMatcher = computed(() => createMatcher(searchText.value, { regex: searchRegex.value }));
const keptRows = signal(new Set());
export const displayItems = computed(() => arrangeRows(table.value.rows, table.value.columns, view.value, keptRows.value));
export const dataRows = computed(() => displayItems.value.filter(item => item.kind === 'row').map(item => item.row));

let lastRowId = 0;
let viewPath = '';
const sessionViews = new Map();

export const newRowId = () => ++lastRowId;

export function tableFromData({ columns, rows }) {
  return tagValue.normalizeTable({ columns, rows: rows.map(cells => ({ id: newRowId(), cells })) });
}

export function tableToData({ columns, rows }) {
  return { columns, rows: rows.map(row => row.cells) };
}

export function emptyCells() {
  return table.value.columns.map(() => '');
}

export function commitTable(changed) {
  const previous = table.value;
  if (previous === changed) return;
  const next = tagValue.normalizeTable(changed, previous);
  table.value = next;
  globalUndoManager.pushCommand({
    execute: () => { table.value = next; },
    undo: () => { table.value = previous; },
  });
}

export function commitRows(rows) {
  commitTable({ ...table.value, rows });
}

export function updateCells(changes) {
  const byRow = new Map();
  changes.forEach(({ rowId, column, value }) => {
    if (!byRow.has(rowId)) byRow.set(rowId, new Map());
    byRow.get(rowId).set(column, value);
  });
  let changed = false;
  const rows = table.value.rows.map(row => {
    const updates = byRow.get(row.id);
    if (!updates) return row;
    const cells = [...row.cells];
    updates.forEach((value, column) => {
      if (cells[column] !== value) {
        cells[column] = value;
        changed = true;
      }
    });
    return { ...row, cells };
  });
  if (changed) commitRows(rows);
  return changed;
}

const legacySorts = saved => (saved.sort ? [saved.sort] : []);
const legacyFilters = saved => Object.entries(saved.filters || {})
  .filter(([, value]) => String(value ?? '').trim() !== '')
  .map(([column, value]) => ({ column: Number(column), operator: 'contains', value }));
const pick = (source, keys) => Object.fromEntries(keys.map(key => [key, source[key]]));

function sanitizeView(saved, columnCount) {
  const inRange = index => Number.isInteger(index) && index >= 0 && index < columnCount;
  const next = {};
  next.sorts = (Array.isArray(saved.sorts) ? saved.sorts : legacySorts(saved))
    .filter(rule => inRange(rule?.column))
    .map(rule => ({ column: rule.column, direction: SORT_DIRECTIONS.includes(rule.direction) ? rule.direction : 'asc', enabled: rule.enabled !== false }));
  next.filters = sanitizeFilters(Array.isArray(saved.filters) ? saved.filters : legacyFilters(saved), columnCount);
  next.collapsed = Array.isArray(saved.collapsed) ? saved.collapsed.filter(key => typeof key === 'string') : [];
  return next;
}

function fitColumns(settings, columnCount) {
  const inRange = index => Number.isInteger(index) && index >= 0 && index < columnCount;
  return {
    ...settings,
    hidden: settings.hidden.filter(inRange),
    groupBy: inRange(settings.groupBy) ? settings.groupBy : null,
    widths: Object.fromEntries(Object.entries(settings.widths).filter(([index]) => inRange(Number(index)))),
    unfolded: (settings.unfolded || []).filter(inRange),
    display: Object.fromEntries(Object.entries(settings.display || {}).filter(([index]) => inRange(Number(index)))),
  };
}

function sessionView(path, columns) {
  if (sessionViews.has(path)) return sessionViews.get(path);
  const settings = tableSettings.resolve(tableRules.value, path, columns, { ignoreCase: !pathsCaseSensitive() });
  if (columns.length > 0) sessionViews.set(path, settings);
  return settings;
}

function knownViewPaths() {
  return [...new Set([...sessionViews.keys(), ...storedViewPaths()])];
}

const variantsOf = path => (pathRuleConfirmed() ? knownViewPaths().filter(known => pathKey(known) === pathKey(path)) : [path]);

function adoptViewState(path) {
  const variants = variantsOf(path).filter(known => known !== path);
  if (variants.length === 0) return;
  const session = sessionViews.has(path) ? undefined : variants.map(known => sessionViews.get(known)).find(Boolean);
  const storedOf = known => localStorage.getItem(VIEW_STORAGE_PREFIX + known);
  const stored = storedOf(path) !== null ? null : variants.map(storedOf).find(value => value !== null) ?? null;
  variants.forEach(removeViewState);
  if (session) sessionViews.set(path, session);
  if (stored !== null) localStorage.setItem(VIEW_STORAGE_PREFIX + path, stored);
}

export function openView(path, columns) {
  adoptViewState(path);
  if (!viewPath || pathKey(viewPath) !== pathKey(path)) {
    searchText.value = '';
    viewSwitches.value += 1;
  }
  viewPath = path;
  viewFile.value = path;
  releaseRows();
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(VIEW_STORAGE_PREFIX + path) || '{}');
  } catch {}
  const settings = fitColumns(sessionView(path, columns), columns.length);
  const stored = sanitizeView(saved, columns.length);
  const fromFile = tableSettings.resolve(tableRules.value, path, columns, { ignoreCase: !pathsCaseSensitive() });
  unmatchedRules = tableSettings.unmatched(tableRules.value, path, columns, { ignoreCase: !pathsCaseSensitive() });
  const sorts = fromFile.sorts ?? stored.sorts;
  const filters = fromFile.filters ?? stored.filters;
  view.value = { ...emptyView(), ...settings, sorts, filters, collapsed: settings.groupBy === null ? [] : stored.collapsed };
  writtenRules = currentRuleTexts();
  migrateStoredRules(fromFile, stored, columns);
}

async function migrateStoredRules(fromFile, stored, columns) {
  if (!tablesFile.value || columns.length === 0) return;
  const path = viewPath;
  const pending = FILE_RULE_KEYS.filter(key => fromFile[key] === null && stored[key].length > 0);
  if (pending.length > 0 && !(await writeFileRules(pending))) return;
  if (path === viewPath) localStorage.setItem(VIEW_STORAGE_PREFIX + path, JSON.stringify(pick(view.value, ['collapsed'])));
}

const RULE_FORMATTERS = { sorts: formatSortList, filters: formatFilterList };
const NO_UNMATCHED_RULES = { sorts: [], filters: [] };
let writtenRules = {};
let unmatchedRules = NO_UNMATCHED_RULES;

function currentRuleTexts() {
  const names = table.value.columns.map(column => column.name);
  return Object.fromEntries(FILE_RULE_KEYS.map(key => [key, RULE_FORMATTERS[key](view.value[key], names, unmatchedRules[key])]));
}

function writeFileRules(keys) {
  const texts = currentRuleTexts();
  keys.forEach((key) => { writtenRules[key] = texts[key]; });
  const patch = Object.fromEntries(keys.map(key => [key, texts[key] || NO_RULES]));
  return updateFileRow(fileTitle(viewPath), patch, { ignoreCase: !pathsCaseSensitive() });
}

function keepRows(ids) {
  keptRows.value = new Set([...keptRows.peek(), ...ids]);
}

function releaseRows() {
  if (keptRows.peek().size > 0) keptRows.value = new Set();
}

const changesArrangement = patch => ('filters' in patch && patch.filters !== view.value.filters) || ('groupBy' in patch && patch.groupBy !== view.value.groupBy);

function setView(patch, { saveRules = true } = {}) {
  if (changesArrangement(patch)) releaseRows();
  view.value = { ...view.value, ...patch };
  if (!viewPath) return;
  if (table.value.columns.length > 0) sessionViews.set(viewPath, pick(view.value, SESSION_KEYS));
  const inFile = Boolean(tablesFile.value);
  localStorage.setItem(VIEW_STORAGE_PREFIX + viewPath, JSON.stringify(pick(view.value, inFile ? ['collapsed'] : STORED_KEYS)));
  if (!inFile || !saveRules || table.value.columns.length === 0) return;
  const texts = currentRuleTexts();
  const changed = FILE_RULE_KEYS.filter(key => key in patch && texts[key] !== writtenRules[key]);
  if (changed.length > 0) writeFileRules(changed);
}

function setHiddenColumns(hidden) {
  setView({ hidden });
  if (!viewPath) return Promise.resolve(false);
  const names = hidden.map(index => table.value.columns[index]?.name).filter(Boolean);
  return updateFileRow(fileTitle(viewPath), { hidden: names }, { ignoreCase: !pathsCaseSensitive() });
}

const resolveCurrent = ignoreCase => tableSettings.resolve(tableRules.value, viewPath, table.value.columns, { ignoreCase });

function setGroupColumn(groupBy) {
  setView({ groupBy, collapsed: [] });
  if (!viewPath) return Promise.resolve(false);
  const ignoreCase = !pathsCaseSensitive();
  const title = fileTitle(viewPath);
  const name = table.value.columns[groupBy]?.name ?? null;
  const saved = updateFileRow(title, { group: name }, { ignoreCase });
  return name === null && resolveCurrent(ignoreCase).groupBy !== null ? updateFileRow(title, { group: NO_RULES }, { ignoreCase }) : saved;
}

function setColumnWidth(indices, width) {
  const ignoreCase = !pathsCaseSensitive();
  const names = indices.map(index => table.value.columns[index]?.name).filter(Boolean);
  const saved = viewPath ? saveColumnWidths(fileTitle(viewPath), names, width, { ignoreCase }) : Promise.resolve(false);
  const inherited = width === null ? resolveCurrent(ignoreCase).widths : {};
  const widths = { ...view.value.widths };
  indices.forEach((index) => {
    const next = width ?? inherited[index];
    if (next === undefined) delete widths[index];
    else widths[index] = next;
  });
  setView({ widths });
  return saved;
}

function foldNames(unfolded) {
  const { columns } = table.value;
  if (unfolded.length === 0) return [NO_RULES];
  if (unfolded.length >= columns.length) return [ALL_COLUMNS];
  return unfolded.map(index => columns[index].name);
}

function setColumnFold(indices, folded) {
  const next = new Set(view.value.unfolded);
  indices.forEach((index) => {
    if (folded) next.delete(index);
    else next.add(index);
  });
  const unfolded = [...next].filter(index => table.value.columns[index]).sort((a, b) => a - b);
  setView({ unfolded });
  if (!viewPath) return Promise.resolve(false);
  return updateFileRow(fileTitle(viewPath), { unfolded: foldNames(unfolded) }, { ignoreCase: !pathsCaseSensitive() });
}

function setColumnDisplay(indices, pattern) {
  const display = { ...view.value.display };
  indices.forEach((index) => {
    if (pattern) display[index] = pattern;
    else delete display[index];
  });
  setView({ display });
  if (!viewPath) return Promise.resolve(false);
  const ignoreCase = !pathsCaseSensitive();
  const columns = indices.map(index => table.value.columns[index]).filter(Boolean);
  const keepEmpty = columns.filter(column => tableSettings.typeDisplay(tableRules.value, viewPath, column.type, { ignoreCase })).map(column => column.name);
  return saveColumnDisplay(fileTitle(viewPath), columns.map(column => column.name), pattern, { ignoreCase, keepEmpty });
}

function storedViewPaths() {
  return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter(key => key?.startsWith(VIEW_STORAGE_PREFIX))
    .map(key => key.slice(VIEW_STORAGE_PREFIX.length));
}

function removeViewState(path) {
  sessionViews.delete(path);
  localStorage.removeItem(VIEW_STORAGE_PREFIX + path);
}

export function closeView() {
  viewPath = '';
  viewFile.value = '';
  view.value = emptyView();
  unmatchedRules = NO_UNMATCHED_RULES;
  releaseRows();
}

function renameViewPaths(remap) {
  const { sources, moves } = planViewMoves(knownViewPaths(), remap, viewPath, pathKey);
  const states = moves.map(({ from, to }) => ({ to, session: sessionViews.get(from), stored: localStorage.getItem(VIEW_STORAGE_PREFIX + from) }));
  sources.forEach(removeViewState);
  moves.forEach(({ to }) => variantsOf(to).forEach(removeViewState));
  moves.forEach(({ from, to }) => pageMemory.move(from, to));
  states.forEach(({ to, session, stored }) => {
    if (session) sessionViews.set(to, session);
    if (stored !== null) localStorage.setItem(VIEW_STORAGE_PREFIX + to, stored);
  });
  viewPath = remap(viewPath);
  viewFile.value = viewPath;
}

export const viewState = {
  set: setView,
  setGroup: setGroupColumn,
  setWidth: setColumnWidth,
  setFold: setColumnFold,
  keepRows: keepRows,
  setHidden: setHiddenColumns,
  setDisplay: setColumnDisplay,
  renamePaths: renameViewPaths,
};
