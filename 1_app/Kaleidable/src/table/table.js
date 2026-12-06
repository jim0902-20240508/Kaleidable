import { computed, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { Icon } from '@global/ui/icons.js';
import { cellTags } from '../cell-format/tag-order.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { closeContextMenu, contextMenuState } from '@global/popup/context-menu.js';
import { arrowDelta } from '@global/tabs/selection.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { dataRows, displayItems, searchText, viewState, table, view, viewFile, viewSwitches, visibleColumns } from '../document/table.js';
import { formatHeaderCell, joinCategory, splitCategory } from '../schema/parse.js';
import { MATH_LAYERS } from '../markdown/math.js';
import { AUTO_CONTENT, AUTO_HEADER } from '../filter/settings.js';
import { CellEditor, clearCells, cellEdit, editing, editingRowId, isEditingCell, toggleCheckbox } from '../edit/cell.js';
import { fillSource, inFillPreview, startFill } from '../range/fill.js';
import { rowDetail, rowDetailPanel } from '../edit/row-detail.js';
import { openCellMenu } from '../structure/cell-menu.js';
import { deleteSelectedRows, duplicateSelectedRows, insertRowBeside, isDropTarget, openRowMenu, pressRowNumber, stopRowDrag } from '../structure/row.js';
import { appendColumn, cancelRename, cannotDelete, columnDrop, deleteColumns, duplicateColumns, editHeader, editingHeader, insertNewColumn, pressColumnNumber, startRename, stopColumnDrag } from '../structure/column.js';
import { openColumnMenu } from '../structure/column-menu.js';
import { columnInsertIndex } from '../structure/boundary.js';
import { DropLine, InsertLine, boundaryAt, closestEdge, lineInside } from '../structure/insert-line.js';
import { attachContentTooltip, hideDetachedTooltip, useContentTooltip } from '../environment/tooltip.js';
import { exposeLinkAddress } from '../environment/url-link.js';
import { selectionEdges } from '../range/cell-selection.js';
import { cellKey, clearSelection, clickCell, lineSelection, focus, isColumnSelected, moveFocus, selected, selectedCells, selectedColumns } from '../range/select.js';
import { formatDisplay } from '../schema/display.js';
import { columnWidth as autoColumnWidth, isTagType, MIN_COLUMN_WIDTH, splitMulti, typeInfo } from './columns.js';
import { activeRules, pageCapacity, rangeSlice } from './rows.js';
import { clampWindow, ROW_WINDOW, nearestScroll, rowWindow, variableRows, windowSegments } from './row-window.js';
import { categoryTrails, firstRowNumber, groupTrails } from './sticky-groups.js';
import { scrollSettings } from '@global/list/scroll.js';
import { entryAt, pageAtIndex, stickyAncestors, stickyPages } from '@global/list/sticky.js';
import { clampPage, pageMemory } from '@global/paging/pages.js';
import { createWheelPaging } from '@global/paging/wheel.js';
import { formatClasses, formatStyles } from '../cell-format/cell-formats.js';
import { formatRules } from '../cell-format/formats.js';
import { SettingsMenu } from '../filter/settings-menu.js';
import { DocumentToolbar } from '../search/toolbar.js';
import { activePath } from '../tabs/active.js';
import { ViewPage } from '../views/page.js';
import { activeViewOf } from '../views/state.js';
import { formatViewOf } from '../views/registry.js';
import { ViewTabs } from '../views/tabs.js';
import { isValidValue } from '../schema/check.js';
import { HoverEditorHost, hoverEditable, hoverEditor } from './hover-editor.js';
import { cellDisplay, isMarkdownType, isRepeatedCategory, levelClass, rowCellFormat } from './cell-view.js';
import { SearchBar, openSearch, searchOpen, toggleSearch } from '../search/search-bar.js';
import { findDirection } from '../search/search-fields.js';
import { currentHit, highlightMatcher, inSearchScope } from '../search/highlight.js';
import { SourceView, findInSource, flushSourceEdits, revealSourceRow, selectInSource, sourceMatchPosition, sourceMode, toggleSourceMode } from '../source/source-view.js';
import { activeMatcher, hitPosition, stepIndex } from '../search/search.js';

const ROW_NUMBER_WIDTH = 60;
const ADD_COLUMN_WIDTH = 140;
const GROUP_INDENT = 16;

const liveWidths = signal({});
const page = signal(0);
const autoSize = signal(20);
const visibleRange = signal(ROW_WINDOW.initial);
const measuredRowHeight = signal(0);
const heightVersion = signal(0);
const insertTarget = signal(null);
const stickyGroups = signal({ top: 0, items: [] });
const jumpedRowId = signal(null);
let jumpMarkTimer = null;
let pressedSelectedKey = null;
let pageState = { entries: [], rowEntryIndex: [], count: 1, pages: [], starts: new Set() };
let trailCache = { entries: null, source: '', trails: [] };
let tableWidth = 0;
let tableLayout = null;
let rangeFrame = null;
let rowHeights = new WeakMap();
let groupHeight = 0;
let heightSignature = '';
let offsetCache = { entries: null, version: -1, base: 0, offsets: [0] };
let scrollbarCache = { zoom: 0, ratio: 0, size: 0 };

const tableEntries = computed(() => buildEntries(displayItems.value));
const hasRowHeights = computed(() => visibleColumns.value.some(isWrapped));
const isPaged = () => scrollSettings.value.paged;
const isTextField = target => Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));

const HEADER_FONT_WEIGHT = 500;
const CELL_FONT_WEIGHT = 400;
const CATEGORY_FONT_WEIGHT = 600;
const HEIGHT_TOLERANCE = 0.5;
const textWidths = new Map();
const fontsLoaded = signal(0);
let textMeasure = null;

function tableFont(weight) {
  const fontSize = getComputedStyle(document.documentElement).getPropertyValue('--table-font-size').trim();
  return fontSize ? `${weight} ${fontSize} ${getComputedStyle(document.body).fontFamily}` : '';
}

const headerFont = () => tableFont(HEADER_FONT_WEIGHT);
const cellFont = () => tableFont(CELL_FONT_WEIGHT);

function measureText(text, font) {
  const key = `${font}|${text}`;
  if (!textWidths.has(key)) {
    textMeasure ||= document.createElement('canvas').getContext('2d');
    textMeasure.font = font;
    textWidths.set(key, textMeasure.measureText(text).width);
  }
  return textWidths.get(key);
}

function measureHeaderText(text) {
  fontsLoaded.value;
  const font = headerFont();
  return font ? measureText(text, font) : 0;
}

function remeasureWhenFontsLoad() {
  document.fonts?.ready.then(() => {
    textWidths.clear();
    contentWidths = { rows: null, columns: null, font: '', byColumn: new Map() };
    fontsLoaded.value += 1;
  });
}

const DEFAULT_CONTENT_MAX_WIDTH = 300;
const headerWidth = index => autoColumnWidth.header(measureHeaderText(table.value.columns[index]?.name ?? ''));
let contentWidths = { rows: null, columns: null, font: '', display: null, byColumn: new Map() };

function cellText(column, value, pattern) {
  return column.type === 'category' ? joinCategory(splitCategory(value)) : formatDisplay(column.type, value, pattern);
}

function measureContent(index, font) {
  const column = table.value.columns[index];
  const max = window.APP_STATE?.tableContentMaxWidth || DEFAULT_CONTENT_MAX_WIDTH;
  let widest = MIN_COLUMN_WIDTH;
  const pattern = view.value.display[index];
  const textFont = column.type === 'category' ? tableFont(CATEGORY_FONT_WEIGHT) : font;
  for (const row of table.value.rows) {
    const text = cellText(column, row.cells[index], pattern);
    if (text) widest = Math.max(widest, autoColumnWidth.content(measureText(text, textFont), { max }));
    if (widest >= max) break;
  }
  return widest;
}

function contentWidth(index) {
  fontsLoaded.value;
  const font = cellFont();
  const { rows, columns } = table.value;
  const { display } = view.value;
  if (!font) return headerWidth(index);
  if (contentWidths.rows !== rows || contentWidths.columns !== columns || contentWidths.font !== font || contentWidths.display !== display) contentWidths = { rows, columns, font, display, byColumn: new Map() };
  if (!contentWidths.byColumn.has(index)) contentWidths.byColumn.set(index, measureContent(index, font));
  return contentWidths.byColumn.get(index);
}

function configuredWidth(index) {
  const spec = view.value.widths[index] ?? AUTO_HEADER;
  if (spec === AUTO_CONTENT) return contentWidth(index);
  if (spec === AUTO_HEADER) return headerWidth(index);
  return Math.max(MIN_COLUMN_WIDTH, spec);
}

const columnWidth = index => liveWidths.value[index] ?? configuredWidth(index);
const tableZoom = () => parseFloat(document.getElementById('document-content')?.style.zoom) || 1;

function showPage(next) {
  if (sourceMode.value && !flushSourceEdits()) return;
  insertTarget.value = null;
  const target = clampPage(next, pageState.count);
  if (hasRowHeights.peek() && target !== page.peek()) document.getElementById('document-content').scrollTop = 0;
  page.value = target;
  pageMemory.store(viewFile.value, page.value);
}

const wheelPaging = createWheelPaging({
  current: () => clampPage(page.peek(), pageState.count),
  count: () => pageState.count,
  show: (next) => {
    if (isPaged()) showPage(next);
  },
});

const showEntryPage = index => showPage(pageAtIndex(pageState.pages, index));

function showRowPage(r) {
  const index = pageState.rowEntryIndex[r];
  if (isPaged() && index !== undefined) showEntryPage(index);
}

function rowMetrics() {
  const container = document.getElementById('document-content');
  const body = container?.querySelector('.data-table tbody:not(.sticky-body)');
  const head = container?.querySelector('.data-table thead');
  const row = body?.querySelector('tr:not(.row-gap)');
  if (!row || !head) return null;
  const { top, height } = container.getBoundingClientRect();
  const scale = height / container.offsetHeight || 1;
  return {
    container,
    scale,
    bodyTop: body.getBoundingClientRect().top,
    rowHeight: row.getBoundingClientRect().height,
    viewTop: head.getBoundingClientRect().bottom,
    viewBottom: top + container.clientHeight * scale,
  };
}

const baseRowHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--table-row-height')) || 1;
const measuredHeight = entry => (entry.kind === 'row' ? rowHeights.get(entry.item.row) : groupHeight);

function syncHeightSignature(columns) {
  const { unfolded, display } = view.value;
  const parts = columns.map(index => [index, table.value.columns[index].type, columnWidth(index), unfolded.includes(index), display[index]]);
  const signature = JSON.stringify([fontsLoaded.value, parts]);
  if (signature === heightSignature) return;
  heightSignature = signature;
  rowHeights = new WeakMap();
  groupHeight = 0;
  offsetCache.entries = null;
}

function entryOffsets(entries) {
  const version = heightVersion.peek();
  const base = baseRowHeight();
  if (offsetCache.entries !== entries || offsetCache.version !== version || offsetCache.base !== base) {
    offsetCache = { entries, version, base, offsets: variableRows.offsets(entries.map(entry => measuredHeight(entry) || base)) };
  }
  return offsetCache.offsets;
}

function measureRows({ container, scale }) {
  const base = baseRowHeight();
  let changed = false;
  container.querySelectorAll('.data-table tbody tr[data-entry]').forEach((element) => {
    const entry = pageState.entries[Number(element.dataset.entry)];
    if (!entry) return;
    const height = element.getBoundingClientRect().height / scale;
    if (Math.abs(height - (measuredHeight(entry) || base)) <= HEIGHT_TOLERANCE) return;
    if (entry.kind === 'row') rowHeights.set(entry.item.row, height);
    else groupHeight = height;
    changed = true;
  });
  if (changed) heightVersion.value += 1;
}

function entryBounds(index, { bodyTop, rowHeight, scale }) {
  if (!hasRowHeights.peek()) return { top: bodyTop + index * rowHeight, bottom: bodyTop + (index + 1) * rowHeight };
  const offsets = entryOffsets(pageState.entries);
  return { top: bodyTop + offsets[index] * scale, bottom: bodyTop + offsets[index + 1] * scale };
}

const categorySegments = new WeakMap();

function segmentsAt(row, column) {
  const known = categorySegments.get(row);
  if (known?.column === column) return known.segments;
  const segments = splitCategory(row.cells[column] ?? '');
  categorySegments.set(row, { column, segments });
  return segments;
}

function stickyTrails(entries) {
  const { columns } = table.peek();
  const { groupBy } = view.peek();
  const grouped = Boolean(columns[groupBy]);
  const column = grouped ? groupBy : visibleColumns.peek().find(index => columns[index]?.type === 'category');
  if (column === undefined) return null;
  const source = `${grouped}:${column}`;
  if (trailCache.entries !== entries || trailCache.source !== source) {
    const trails = grouped ? groupTrails(entries) : categoryTrails(entries, row => segmentsAt(row, column));
    trailCache = { entries, source, trails };
  }
  return trailCache.trails;
}

function stickySource(entries = pageState.entries) {
  const limit = scrollSettings.peek().stickyLevels;
  const trails = limit > 0 ? stickyTrails(entries) : null;
  return trails && { limit, ancestorsOf: index => (trails[index] ?? []).slice(0, limit) };
}

function tablePages(entries, size) {
  if (!isPaged()) return [{ start: 0, end: entries.length, pinned: [] }];
  const source = sourceMode.peek() ? null : stickySource(entries);
  return stickyPages(entries.length, size, index => source?.ancestorsOf(index) ?? []);
}

function indexBelow(covered, { bodyTop, rowHeight, viewTop, scale }) {
  const height = (viewTop - bodyTop) / scale + covered * baseRowHeight();
  if (height <= 0.5) return null;
  const index = hasRowHeights.peek() ? entryAt(entryOffsets(pageState.entries), height) : Math.floor(height / (rowHeight / scale));
  return index < pageState.entries.length ? index : null;
}

function updateStickyGroups(metrics) {
  const source = stickySource();
  const items = source ? stickyAncestors({ ...source, indexBelow: rows => indexBelow(rows, metrics) }) : [];
  const head = metrics.container.querySelector('.data-table thead');
  const next = { top: head.getBoundingClientRect().height / metrics.scale, items };
  if (JSON.stringify(next) !== JSON.stringify(stickyGroups.peek())) stickyGroups.value = next;
}

function updateVisibleRange() {
  if (isPaged() || sourceMode.value) return;
  const metrics = rowMetrics();
  if (!metrics) return;
  const { bodyTop, rowHeight, viewTop, viewBottom, scale } = metrics;
  const height = rowHeight / scale;
  const variable = hasRowHeights.peek();
  if (variable) measureRows(metrics);
  else if (Math.abs(height - measuredRowHeight.peek()) > 0.01) measuredRowHeight.value = height;
  const next = variable
    ? variableRows.window({ offsets: entryOffsets(pageState.entries), offset: (viewTop - bodyTop) / scale, viewHeight: (viewBottom - viewTop) / scale })
    : rowWindow({ count: pageState.entries.length, offset: viewTop - bodyTop, viewHeight: viewBottom - viewTop, rowHeight });
  const { start, end } = visibleRange.peek();
  if (next.start !== start || next.end !== end) visibleRange.value = next;
  updateStickyGroups(metrics);
}

function onContainerScroll() {
  insertTarget.value = null;
  rangeFrame ??= requestAnimationFrame(() => {
    rangeFrame = null;
    updateVisibleRange();
  });
}

function scrollEntryIntoView(index, { toTop = false, behavior, corrected = false } = {}) {
  const metrics = rowMetrics();
  if (!metrics || index >= pageState.entries.length) return;
  const { container, scale, viewTop, viewBottom } = metrics;
  const variable = hasRowHeights.peek();
  const { top, bottom } = entryBounds(index, metrics);
  const source = stickySource();
  const covered = source ? Math.min(source.limit, source.ancestorsOf(index).length) * baseRowHeight() * scale : 0;
  const distance = toTop ? top - viewTop - covered : nearestScroll({ top, bottom, viewTop: viewTop + covered, viewBottom });
  if (distance === 0) return;
  container.scrollBy({ top: distance / scale, behavior: variable ? 'auto' : behavior });
  updateVisibleRange();
  if (variable && !corrected) requestAnimationFrame(() => requestAnimationFrame(() => scrollEntryIntoView(index, { toTop, corrected: true })));
}

function scrollCellElement(position) {
  const cell = document.querySelector(`[data-pos="${position.r}:${position.c}"]`);
  cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const metrics = cell && isPaged() && hasRowHeights.peek() ? rowMetrics() : null;
  const hiddenHeight = metrics ? metrics.viewTop - cell.getBoundingClientRect().top : 0;
  if (hiddenHeight > 0) metrics.container.scrollBy({ top: -hiddenHeight / metrics.scale });
}

function scrollCellIntoView(position) {
  if (!position) return;
  showRowPage(position.r);
  const index = pageState.rowEntryIndex[position.r];
  if (!isPaged() && index !== undefined) scrollEntryIntoView(index);
  requestAnimationFrame(() => scrollCellElement(position));
}

function startColumnResize(event, index) {
  event.preventDefault();
  event.stopPropagation();
  const startX = event.clientX;
  const startWidth = columnWidth(index);
  const zoom = tableZoom();
  const onMove = (moveEvent) => {
    liveWidths.value = { [index]: Math.max(MIN_COLUMN_WIDTH, Math.round(startWidth + (moveEvent.clientX - startX) / zoom)) };
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.body.classList.remove('resizing');
    const width = liveWidths.value[index];
    liveWidths.value = {};
    if (width) viewState.setWidth([index], width);
  };
  document.body.classList.add('resizing');
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
}

function HeaderEditor({ index, source, nameLength }) {
  const inputRef = useRef(null);
  const cancelled = useRef(false);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(0, nameLength);
  }, []);
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelled.current = true;
      cancelRename();
    }
  };
  const onBlur = (event) => {
    if (!cancelled.current) editHeader(index, event.currentTarget.value);
  };
  return html`<input ref=${inputRef} class="column-rename" value=${source} onKeyDown=${onKeyDown} onBlur=${onBlur} onClick=${event => event.stopPropagation()} onDblClick=${event => event.stopPropagation()} />`;
}

function rowBoundary(event, scale) {
  const cell = event.target.closest('.row-num-cell');
  if (!cell || activeRules(view.peek().sorts).length > 0) return null;
  const { top, bottom, left, width } = cell.getBoundingClientRect();
  const edge = boundaryAt(event.clientY, [top, bottom], scale);
  const r = dataRows.peek().findIndex(row => row.id === Number(cell.parentElement.dataset.rowId));
  if (edge < 0 || r < 0) return null;
  const row = dataRows.peek()[r];
  const previous = pageState.entries[pageState.rowEntryIndex[r] - 1];
  const insertAbove = () => (previous?.kind === 'row' ? insertRowBeside(previous.item.row) : insertRowBeside(row, { above: true }));
  return { kind: 'row', x: left + width / 2, y: edge === 0 ? top : bottom, insert: edge === 0 ? insertAbove : () => insertRowBeside(row) };
}

function columnEdges(row) {
  const rects = [...(row?.querySelectorAll('.column-number') ?? [])].map(cell => cell.getBoundingClientRect());
  return rects.length > 0 ? { edges: [rects[0].left, ...rects.map(rect => rect.right)], y: rects[0].top + rects[0].height / 2 } : null;
}

function columnBoundary(event, scale) {
  const found = columnEdges(event.target.closest('.column-number-row'));
  const edge = found ? boundaryAt(event.clientX, found.edges, scale) : -1;
  if (edge < 0) return null;
  const index = columnInsertIndex(visibleColumns.peek(), edge);
  return { kind: 'column', x: found.edges[edge], y: found.y, insert: () => insertNewColumn(index) };
}

const lineFrom = (root, point) => lineInside(root, point, root.querySelector('.data-table'), document.getElementById('document-content'));

function findColumnDrop(event) {
  const root = document.querySelector('.table-view');
  const found = columnEdges(root?.querySelector('.column-number-row'));
  if (!found) return null;
  const boundary = closestEdge(event.clientX, found.edges);
  return { boundary, line: lineFrom(root, { kind: 'column', x: found.edges[boundary], y: found.y }) };
}

function findInsertTarget(event) {
  if (event.buttons !== 0 || editing.peek() || editingHeader.peek() !== null || contextMenuState.peek()) return null;
  const root = event.currentTarget;
  const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
  const found = rowBoundary(event, scale) ?? columnBoundary(event, scale);
  if (!found) return null;
  if (found.kind === 'row' && found.y < root.querySelector('thead').getBoundingClientRect().bottom - 1) return null;
  return { line: lineFrom(root, found), insert: found.insert, items: displayItems.peek(), columns: visibleColumns.peek() };
}

const sameLine = (a, b) => Boolean(a && b) && a.items === b.items && a.columns === b.columns && Object.keys(a.line).every(key => a.line[key] === b.line[key]);

function onTablePointerMove(event) {
  if (event.target.closest('.insert-line-button')) return;
  const next = findInsertTarget(event);
  if (!sameLine(next, insertTarget.peek())) insertTarget.value = next;
}

function hideInsertLine() {
  insertTarget.value = null;
}

function TableInsertLine() {
  if (columnDrop.value) return html`<${DropLine} line=${columnDrop.value.line} />`;
  const target = insertTarget.value;
  if (!target || target.items !== displayItems.value || target.columns !== visibleColumns.value) return null;
  const insert = () => {
    hideInsertLine();
    target.insert();
  };
  return html`<${InsertLine} key=${target.line.kind} line=${target.line} label=${t(`${target.line.kind}.insert`)} onInsert=${insert} />`;
}

function onColumnNumberDown(event, c) {
  if (event.button !== 0) return;
  event.preventDefault();
  closeContextMenu();
  event.currentTarget.closest('.table-view')?.focus({ preventScroll: true });
  pressColumnNumber(event, c, findColumnDrop);
}

function onColumnContextMenu(event, index) {
  event.preventDefault();
  hideTooltip();
  openColumnMenu(event, index);
}

function ColumnNumberCell({ index, c }) {
  return html`
    <th
      class=${isColumnSelected(index) ? 'column-number selected' : 'column-number'}
      onPointerDown=${event => onColumnNumberDown(event, c)}
      onContextMenu=${event => onColumnContextMenu(event, index)}
    >${c + 1}</th>
  `;
}

function HeaderCell({ index }) {
  const column = table.value.columns[index];
  const sort = activeRules(view.value.sorts).find(rule => rule.column === index);
  const isEditingHeader = editingHeader.value === index;
  const ref = useContentTooltip(() => ({ label: `${column.name}:${column.type}`, text: column.description }));
  const sortMark = sort ? (sort.direction === 'desc' ? '▼' : '▲') : '';
  return html`
    <th
      ref=${ref}
      class=${isEditingHeader ? 'column-header renaming' : 'column-header'}
      onContextMenu=${isEditingHeader ? undefined : event => onColumnContextMenu(event, index)}
      onDblClick=${() => { closeContextMenu(); startRename([index]); }}
    >
      <span class="column-type"><${Icon} name=${typeInfo(column).icon} /></span>
      ${isEditingHeader ? html`<${HeaderEditor} index=${index} source=${formatHeaderCell(column)} nameLength=${column.name.length} />` : html`<span class="column-name">${column.name}</span>`}
      <span class="column-sort">${sortMark}</span>
      <div class="col-resize-handle" onPointerDown=${event => startColumnResize(event, index)} onClick=${event => event.stopPropagation()}></div>
    </th>
  `;
}

function cellAt(element) {
  const cell = element.closest?.('td.data-cell');
  if (!cell) return null;
  const [r, c] = cell.dataset.pos.split(':').map(Number);
  const row = dataRows.peek()[r];
  const columnIndex = visibleColumns.peek()[c];
  return row && columnIndex !== undefined ? { cell, row, columnIndex, position: { r, c }, key: cellKey(row.id, columnIndex) } : null;
}

function cellTooltip(target) {
  const found = cellAt(target);
  if (!found || isEditingCell(found.row, found.columnIndex)) return null;
  const { type } = table.peek().columns[found.columnIndex];
  if (hoverEditable(type)) return null;
  const value = found.row.cells[found.columnIndex] ?? '';
  const errors = errorLines(type, value);
  if (value === '' || (type === 'checkbox' && errors.length === 0)) return null;
  if (type === 'category') return target.querySelector('.category-value') ? { text: value, singleLine: true } : null;
  if (isTagType(type)) return { text: cellTags(value, found.columnIndex).join('\n') };
  return { text: value, markdown: isMarkdownType(type), errors };
}

function errorLines(type, value) {
  return isValidValue(type, value) ? [] : [t('cell_check.invalid_value', { type: t(`column.type_${type}`) })];
}

function onCellPointerOver(event) {
  const found = cellAt(event.target);
  if (!found) return;
  const options = tooltipOptions(found.columnIndex, found.cell);
  if (hoverEditable(table.peek().columns[found.columnIndex].type)) hoverEditor.enter(found, options, event);
  else attachContentTooltip(found.cell, () => cellTooltip(found.cell), options);
}

function onCellPointerOut(event) {
  const found = cellAt(event.target);
  if (found && !found.cell.contains(event.relatedTarget)) hoverEditor.leave();
}

const TRUNCATED_TAGS = '.global-card-list, .global-card-name';

function isWrapped(columnIndex) {
  return view.value.unfolded.includes(columnIndex) && table.value.columns[columnIndex]?.type !== 'checkbox';
}

function tooltipOptions(columnIndex, cell) {
  if (cell.classList.contains('cell-error')) return { onlyTruncated: false };
  if (!isWrapped(columnIndex) && cell.querySelector('.cell-markdown table')) return { onlyTruncated: true, truncatedSelector: '.cell-markdown' };
  const selectors = [isTagType(table.peek().columns[columnIndex].type) && TRUNCATED_TAGS, isWrapped(columnIndex) && '.cell-wrap'].filter(Boolean);
  return selectors.length > 0 ? { onlyTruncated: true, truncatedSelector: selectors.join(', ') } : { onlyTruncated: true };
}

const RAW_TYPES = ['text', 'longtext', 'url', 'category', 'checkbox'];

function shownPreviousRow(r) {
  const index = pageState.rowEntryIndex[r];
  if (index === undefined || pageState.starts.has(index)) return null;
  const previous = pageState.entries[index - 1];
  return previous?.kind === 'row' ? previous.item.row : null;
}

function isHit(row, r, columnIndex, matcher) {
  const column = table.peek().columns[columnIndex];
  const { type } = column;
  if (isRepeatedCategory(column, row, shownPreviousRow(r), columnIndex) || !inSearchScope(row.id, columnIndex)) return false;
  const value = row.cells[columnIndex] ?? '';
  if (isTagType(type)) return splitMulti(value).some(tag => matcher.segments(tag).some(part => part.match));
  const shown = RAW_TYPES.includes(type) ? value : formatDisplay(type, value, view.peek().display[columnIndex]);
  return matcher.segments(shown).some(part => part.match);
}

const tableHits = (rows, columns, matcher) => rows.flatMap((row, r) => columns.flatMap((columnIndex, c) => (isHit(row, r, columnIndex, matcher) ? [{ key: cellKey(row.id, columnIndex), position: { r, c } }] : [])));

function tablePosition() {
  const matcher = activeMatcher(highlightMatcher.value);
  if (!matcher) return null;
  if (sourceMode.value) return sourceMatchPosition(matcher);
  const hits = table.value && view.value && tableHits(dataRows.value, visibleColumns.value, matcher);
  return hitPosition(hits.map(hit => hit.key), currentHit.value);
}

function goToHit(pickIndex) {
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!matcher) return;
  const hits = tableHits(dataRows.peek(), visibleColumns.peek(), matcher);
  if (hits.length === 0) return;
  const hit = hits[pickIndex(hits)];
  currentHit.value = hit.key;
  scrollCellIntoView(hit.position);
}

export function findInTable(backward = false) {
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!matcher) return;
  if (sourceMode.peek()) findInSource(matcher, backward);
  else goToHit(hits => stepIndex(hits.findIndex(hit => hit.key === currentHit.peek()), hits.length, backward));
}

function selectInTable(index) {
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!matcher) return;
  if (sourceMode.peek()) selectInSource(matcher, index);
  else goToHit(() => index);
}

const isSelectedAt = (rows, columns, keys) => ({ r, c }) => rows[r] && columns[c] !== undefined && keys.has(cellKey(rows[r].id, columns[c]));

function onCellMouseDown(event) {
  const found = event.button === 0 && cellAt(event.target);
  if (!found) return;
  const { cell, position, key } = found;
  cell.closest('.table-view')?.focus({ preventScroll: true });
  const ctrl = event.ctrlKey || event.metaKey;
  if (event.shiftKey || ctrl) {
    event.preventDefault();
    clickCell(position, { ctrl, shift: event.shiftKey });
    pressedSelectedKey = null;
    return;
  }
  pressedSelectedKey = selected.value.size === 1 && selected.value.has(key) ? key : null;
  if (!pressedSelectedKey) clickCell(position);
}

function onCellClick(event) {
  const found = cellAt(event.target);
  if (found && pressedSelectedKey === found.key && !event.target.closest('a')) cellEdit.start(found.row, found.columnIndex);
  pressedSelectedKey = null;
}

function onCellDblClick(event) {
  const found = cellAt(event.target);
  if (found && !isEditingCell(found.row, found.columnIndex)) cellEdit.start(found.row, found.columnIndex);
}

function onCellContextMenu(event) {
  const found = cellAt(event.target);
  if (found) openCellMenu(event, found);
}

function focusTableAt(position) {
  document.querySelector('.table-view')?.focus({ preventScroll: true });
  scrollCellIntoView(position);
}

function cellContent(row, columnIndex, prevRow, isEditing) {
  const content = cellDisplay(row, columnIndex, prevRow);
  if (isWrapped(columnIndex)) return html`<div key="wrap" class="cell-wrap">${content}</div>`;
  return isEditing ? html`<div key="hold" class="cell-hold">${content}</div>` : content;
}

function isFoldedHit(row, r, columnIndex) {
  const matcher = activeMatcher(highlightMatcher.value);
  return Boolean(matcher) && !isWrapped(columnIndex) && isHit(row, r, columnIndex, matcher);
}

function dataCell({ row, prevRow, r, c, columnIndex, rows, columns, keys }) {
  const column = table.value.columns[columnIndex];
  const key = cellKey(row.id, columnIndex);
  const isSelected = keys.has(key);
  const isEditing = isEditingCell(row, columnIndex);
  const classes = [
    'data-cell',
    `type-${column.type}`,
    column.type === 'url' && 'url-cell',
    column.type === 'path' && 'path-cell',
    isSelected && 'selected-cell',
    isSelected && selectionEdges({ r, c }, isSelectedAt(rows, columns, keys)),
    isEditing && 'editing-cell',
    !isValidValue(column.type, row.cells[columnIndex] ?? '') && 'cell-error',
    isFoldedHit(row, r, columnIndex) && 'search-cell',
    currentHit.value === key && inSearchScope(row.id, columnIndex) && 'search-current',
    focus.value?.r === r && focus.value?.c === c && 'focus-cell',
    inFillPreview(r, c) && 'fill-preview',
    ...formatClasses(rowCellFormat(row, columnIndex)),
  ].filter(Boolean).join(' ');
  const source = fillSource.value;
  const fillCorner = !isEditing && source && source.bottom === r && source.right === c;
  return html`
    <td key=${`${columnIndex}:${column.type}`} class=${classes} data-pos=${`${r}:${c}`}>
      ${cellContent(row, columnIndex, prevRow, isEditing)}
      ${isEditing && html`<${CellEditor} key="editor" column=${column} onDone=${() => focusTableAt({ r, c })} />`}
      ${fillCorner && html`<span class="fill-handle" onPointerDown=${startFill}></span>`}
    </td>
  `;
}

function onRowNumberDown(event, r, row) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.currentTarget.closest('.table-view')?.focus({ preventScroll: true });
  pressRowNumber(event, r, row);
}

function RowNumberCell({ row, r }) {
  return html`
    <td class=${`row-num-cell${jumpedRowId.value === row.id ? ' jump-mark' : ''}`} onPointerDown=${event => onRowNumberDown(event, r, row)} onContextMenu=${event => openRowMenu(event, r, row)}>
      <span class="row-num">${r + 1}</span>
    </td>
  `;
}

function DataRow({ index, row, prevRow, r, even, rows, columns, keys }) {
  const classes = [even && 'even-row', isDropTarget(row, true) && 'drop-before', isDropTarget(row, false) && 'drop-after'].filter(Boolean).join(' ');
  return html`
    <tr data-row-id=${row.id} data-entry=${index} class=${classes || undefined}>
      <${RowNumberCell} row=${row} r=${r} />
      ${columns.map((columnIndex, c) => dataCell({ row, prevRow, r, c, columnIndex, rows, columns, keys }))}
      <td class="column-add-filler"></td>
    </tr>
  `;
}

function toggleGroup(key) {
  const collapsed = new Set(view.value.collapsed);
  if (collapsed.has(key)) collapsed.delete(key);
  else collapsed.add(key);
  viewState.set({ collapsed: [...collapsed] });
}

function GroupRow({ index, item, span }) {
  return html`
    <tr class=${`group-row ${levelClass(item.depth + 1)}`} data-group=${item.key} data-entry=${index}>
      <td colSpan=${span} onClick=${() => toggleGroup(item.key)}>
        <span class="group-label" style=${{ paddingLeft: `${item.depth * GROUP_INDENT}px` }}>
          <span class="group-arrow">${item.collapsed ? '▶' : '▼'}</span>
          ${item.label || t('table.blank_group')}
          <span class="group-count">${item.count}</span>
        </span>
      </td>
    </tr>
  `;
}

function showSticky(index) {
  if (isPaged()) showEntryPage(index);
  else scrollEntryIntoView(index, { toTop: true });
}

function selectSticky({ key, target, collapsed }) {
  if (collapsed === undefined) {
    showSticky(target);
    return;
  }
  toggleGroup(key);
  requestAnimationFrame(() => setTimeout(() => {
    const index = pageState.entries.findIndex(entry => entry.kind === 'group' && entry.item.key === key);
    if (index >= 0) showSticky(index);
  }));
}

function StickyItem({ item }) {
  return html`
    <div class=${`sticky-group global-sticky-row ${levelClass(item.depth + 1)}`} onClick=${() => selectSticky(item)}>
      <span class="sticky-number" style=${{ width: `${ROW_NUMBER_WIDTH}px` }}>${firstRowNumber(pageState.entries, item.target)}</span>
      <span class="group-label" style=${{ paddingLeft: `${item.depth * GROUP_INDENT}px` }}>
        ${item.collapsed !== undefined && html`<span class="group-arrow">${item.collapsed ? '▶' : '▼'}</span>`}
        ${item.label || t('table.blank_group')}
        ${item.count !== undefined && html`<span class="group-count">${item.count}</span>`}
      </span>
    </div>
  `;
}

function StickyRows({ items, span }) {
  if (items.length === 0) return null;
  return html`
    <tbody class="sticky-body">
      ${items.map(item => html`<tr key=${item.key}><td colSpan=${span}><${StickyItem} item=${item} /></td></tr>`)}
    </tbody>
  `;
}

function StickyGroups({ width }) {
  const { top, items } = stickyGroups.value;
  if (items.length === 0) return null;
  return html`
    <div class="sticky-groups">
      <div class="sticky-groups-body" style=${{ top: `${top}px`, width: `${width}px` }}>
        ${items.map(item => html`<${StickyItem} key=${item.key} item=${item} />`)}
      </div>
    </div>
  `;
}

const gapHeight = (count, rowHeight) =>(rowHeight > 0 ? `${count * rowHeight}px` : `calc(var(--table-row-height) * ${count})`);

function GapRow({ height, span }) {
  return html`<tr class="row-gap"><td colSpan=${span} style=${{ '--row-gap-height': height }}></td></tr>`;
}

function segmentRows(segments, props, variable) {
  const span = props.columns.length + 2;
  const offsets = variable ? entryOffsets(props.entries) : null;
  let position = 0;
  return segments.flatMap((segment) => {
    if (!segment.gap) {
      position = segment.end;
      return entryRows(props, segment.start, segment.end);
    }
    const start = position;
    position += segment.gap;
    const height = offsets ? `${offsets[position] - offsets[start]}px` : gapHeight(segment.gap, measuredRowHeight.value);
    return [html`<${GapRow} key=${segment.key} height=${height} span=${span} />`];
  });
}

function EntryRow({ entries, index, rows, columns, keys }) {
  const { kind, item, r } = entries[index];
  if (kind === 'group') return html`<${GroupRow} key=${item.key} index=${index} item=${item} span=${columns.length + 2} />`;
  const previous = entries[index - 1];
  return html`<${DataRow} key=${item.row.id} index=${index} row=${item.row} prevRow=${previous?.kind === 'row' ? previous.item.row : null} r=${r} even=${index % 2 === 1} rows=${rows} columns=${columns} keys=${keys} />`;
}

const entryRows = (props, start, end) => Array.from({ length: end - start }, (_, offset) => EntryRow({ ...props, index: start + offset }));

function TableBody({ entries, paged, rows, columns, keys }) {
  useEffect(hideDetachedTooltip);
  useEffect(() => {
    if (!paged && hasRowHeights.peek()) updateVisibleRange();
  });
  const props = { entries, rows, columns, keys };
  const handlers = { onMouseDown: onCellMouseDown, onClick: onCellClick, onDblClick: onCellDblClick, onPointerOver: onCellPointerOver, onPointerOut: onCellPointerOut, onPointerDown: exposeLinkAddress, onContextMenu: onCellContextMenu };
  if (paged) return html`<tbody ...${handlers}>${entryRows(props, 0, entries.length)}</tbody>`;
  const variable = hasRowHeights.value;
  if (variable) heightVersion.value;
  const editingId = editingRowId.value;
  const pinned = editingId === null ? -1 : entries.findIndex(entry => entry.kind === 'row' && entry.item.row.id === editingId);
  const segments = windowSegments({ count: entries.length, ...clampWindow(visibleRange.value, entries.length), pinned });
  return html`
    <tbody ...${handlers}>
      ${segmentRows(segments, props, variable)}
    </tbody>
  `;
}

function focusTableIfLost() {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) document.querySelector('.table-view')?.focus({ preventScroll: true });
  });
}

function Toolbar({ pager }) {
  return html`
    <${DocumentToolbar}
      start=${html`<${ViewTabs} />`}
      pager=${pager && { ...pager, onPage: showPage }}
      search=${searchOpen.value && html`<${SearchBar} onFind=${findInTable} onSelect=${selectInTable} position=${tablePosition()} />`}
      searchActive=${searchOpen.value || Boolean(searchText.value)}
      onToggleSearch=${toggleSearch}
      sourceMode=${sourceMode.value}
      onToggleSource=${toggleSourceMode}
    >
      <${SettingsMenu} onClose=${focusTableIfLost} />
    </${DocumentToolbar}>
  `;
}

function deleteWholeSelection() {
  const columns = selectedColumns();
  if (columns.length > 0 && !cannotDelete(columns)) {
    deleteColumns(columns);
    return true;
  }
  const rows = lineSelection.wholeRows();
  if (!rows || rows.size >= table.value.rows.length) return false;
  deleteSelectedRows();
  return true;
}

function handleStructureKey(event) {
  const columns = selectedColumns();
  if (matchesHotkey(event, 'tree.rename') && columns.length > 0) startRename(columns);
  else if (matchesHotkey(event, 'tree.duplicate') && selectedCells().length > 0) {
    if (columns.length > 0) duplicateColumns(columns);
    else duplicateSelectedRows();
  } else if (!(matchesHotkey(event, 'tree.delete') && deleteWholeSelection())) return false;
  event.preventDefault();
  return true;
}

function handleFindKey(event) {
  const backward = searchOpen.value ? findDirection(event, false) : null;
  if (backward === null) return false;
  event.preventDefault();
  findInTable(backward);
  return true;
}

function openDetailByKey(event) {
  if (rowDetail.peek() || event.isComposing || !matchesHotkey(event, 'row.detail')) return false;
  if (event.target.closest?.('.global-popover') || (isTextField(event.target) && !event.target.closest('.editing-cell'))) return false;
  const current = editing.peek();
  const position = focus.peek();
  const row = current ? table.peek().rows.find(item => item.id === current.rowId) : position && dataRows.peek()[position.r];
  if (!row) return false;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) rowDetailPanel.open(row.id, current ? current.column : visibleColumns.peek()[position.c], selectedCells().map(cell => cell.row?.id));
  return true;
}

function openSearchByKey(event) {
  if (rowDetail.peek() || event.isComposing || !matchesHotkey(event, 'markdown.search')) return false;
  event.preventDefault();
  openSearch(document.querySelector('.table-view'));
  return true;
}

function handleTableKey(event) {
  if (openDetailByKey(event) || openSearchByKey(event)) return;
  if (!editing.value && !rowDetail.value && !isTextField(event.target) && handleFindKey(event)) return;
  if (editing.value || rowDetail.value || isTextField(event.target) || event.target.closest?.('.global-popover')) return;
  const delta = arrowDelta(event.key, 2);
  if (delta) {
    event.preventDefault();
    scrollCellIntoView(moveFocus(delta, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey }));
    return;
  }
  if (handleStructureKey(event)) return;
  const position = focus.value;
  const row = position && dataRows.value[position.r];
  const columnIndex = position && visibleColumns.value[position.c];
  if (event.key === 'Enter' && row) {
    event.preventDefault();
    cellEdit.start(row, columnIndex);
  } else if (event.key === ' ' && row && table.value.columns[columnIndex]?.type === 'checkbox') {
    event.preventDefault();
    toggleCheckbox(row, columnIndex, selectedCells());
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    const cells = selectedCells();
    if (cells.length === 0) return;
    event.preventDefault();
    clearCells(cells);
  } else if (event.key === 'Escape') {
    clearSelection();
  } else if (row && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    cellEdit.start(row, columnIndex, event.key);
  }
}

function onTableKeyDown(event) {
  hideInsertLine();
  handleTableKey(event);
  if (event.defaultPrevented && contextMenuState.value) closeContextMenu();
}

const focusOutsideTable = event => event.target === document.body || event.target === document.documentElement || Boolean(event.target.closest?.('.global-context-menu'));

function onWindowKeyDown(event) {
  if (event.defaultPrevented || !focusOutsideTable(event) || !document.querySelector('.table-view .data-table')) return;
  onTableKeyDown(event);
}

function buildEntries(items) {
  const entries = [];
  const rowEntryIndex = [];
  let r = -1;
  items.forEach((item) => {
    if (item.kind === 'group') {
      entries.push({ kind: 'group', item });
      return;
    }
    r += 1;
    rowEntryIndex[r] = entries.length;
    entries.push({ kind: 'row', item, r });
  });
  return { entries, rowEntryIndex };
}

function recordTableLayout(root, container, zoom) {
  const head = root?.querySelector('.data-table thead');
  if (!head) return;
  const row = root.querySelector('.data-table tbody tr[data-row-id]') || head.querySelector('tr');
  tableLayout = {
    headHeight: (head.getBoundingClientRect().bottom - container.getBoundingClientRect().top) / zoom,
    rowHeight: hasRowHeights.peek() ? baseRowHeight() : row.getBoundingClientRect().height / zoom,
  };
}

function scrollbarSize(zoom) {
  const ratio = window.devicePixelRatio;
  if (scrollbarCache.zoom !== zoom || scrollbarCache.ratio !== ratio) scrollbarCache = { zoom, ratio, size: measureScrollbar(zoom) };
  return scrollbarCache.size;
}

function measureScrollbar(zoom) {
  const probe = document.createElement('div');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', overflow: 'scroll', width: '100px', height: '100px', zoom: String(zoom) });
  document.body.appendChild(probe);
  const size = probe.offsetHeight - probe.clientHeight;
  probe.remove();
  return size;
}

function measureAutoSize(root) {
  const container = document.getElementById('document-content');
  if (!container) return;
  const zoom = tableZoom();
  recordTableLayout(root, container, zoom);
  if (!tableLayout) return;
  const { width, height } = container.getBoundingClientRect();
  const size = pageCapacity({ ...tableLayout, width: width / zoom, height: height / zoom, tableWidth, scrollbar: scrollbarSize(zoom) });
  if (size !== autoSize.value) autoSize.value = size;
}

function canScrollPage(container, deltaY) {
  if (!hasRowHeights.peek()) return false;
  return deltaY < 0 ? container.scrollTop > 0 : container.scrollTop + container.clientHeight < container.scrollHeight - 1;
}

function keepsOwnWheel(event) {
  const container = document.getElementById('document-content');
  if (!sourceMode.value) return Boolean(editing.value) || isTextField(event.target) || canScrollPage(container, event.deltaY);
  return Boolean(event.target.closest?.('input')) || container.scrollHeight > container.clientHeight + 1;
}

function onTableWheel(event) {
  if (!isPaged() || event.shiftKey || event.ctrlKey || event.deltaY === 0 || event.target.closest?.('.global-popover') || keepsOwnWheel(event)) return;
  event.preventDefault();
  wheelPaging.push(event);
}

function usePagedLayout(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    root.addEventListener('wheel', onTableWheel, { passive: false });
    const container = document.getElementById('document-content');
    const observer = typeof ResizeObserver === 'function' && container ? new ResizeObserver(() => {
      if (isPaged()) measureAutoSize(rootRef.current);
      else updateVisibleRange();
    }) : null;
    observer?.observe(container);
    container?.addEventListener('scroll', onContainerScroll, { passive: true });
    return () => {
      root.removeEventListener('wheel', onTableWheel);
      wheelPaging.cancel();
      observer?.disconnect();
      container?.removeEventListener('scroll', onContainerScroll);
      cancelAnimationFrame(rangeFrame);
      rangeFrame = null;
    };
  }, []);
  useEffect(() => {
    if (isPaged()) measureAutoSize(rootRef.current);
    else updateVisibleRange();
  });
}

export function TableView() {
  const rootRef = useRef(null);
  usePagedLayout(rootRef);
  useEffect(() => () => {
    stopRowDrag();
    stopColumnDrag();
  }, []);
  const columns = visibleColumns.value;
  const rows = dataRows.value;
  const keys = selected.value;
  const { entries, rowEntryIndex } = tableEntries.value;
  if (table.value.columns.length === 0 && !sourceMode.value) return html`<div class="error-msg">${t('table.empty')}</div>`;
  const variable = hasRowHeights.value;
  if (variable) syncHeightSignature(columns);
  const paged = isPaged();
  const size = paged ? autoSize.value : Math.max(1, entries.length);
  const pages = tablePages(entries, size);
  const count = pages.length;
  const current = paged ? clampPage(page.value, count) : 0;
  const shownPage = pages[current];
  const slice = paged ? rangeSlice(entries, shownPage.start, shownPage.end) : null;
  const visible = paged ? slice.items : entries;
  pageState = { entries, rowEntryIndex, count, pages, starts: new Set(pages.map(item => item.start)) };
  const pager = paged ? { current, count, from: slice.from, to: slice.to, total: rows.length } : null;
  const width = ROW_NUMBER_WIDTH + columns.reduce((sum, index) => sum + columnWidth(index), 0) + ADD_COLUMN_WIDTH;
  tableWidth = width;
  if (sourceMode.value) {
    const shown = visible.filter(entry => entry.kind === 'row');
    const shownRows = shown.map(entry => entry.item.row);
    const rowNumbers = shown.map(entry => entry.r + 1);
    return html`
      <div class=${`table-view source-mode${paged ? ' source-paged' : ''}`} ref=${rootRef} onKeyDown=${openSearchByKey}>
        <${Toolbar} pager=${pager} />
        <${SourceView} key=${viewSwitches.value} rows=${shownRows} numbers=${rowNumbers} page=${current} paged=${paged} />
      </div>
    `;
  }
  return html`
    <div class=${`table-view${paged ? ' paged' : ''}${variable ? ' variable-rows' : ''}`} ref=${rootRef} tabIndex="-1" onKeyDownCapture=${openDetailByKey} onKeyDown=${onTableKeyDown} onPointerMove=${onTablePointerMove} onPointerDown=${hideInsertLine} onPointerLeave=${hideInsertLine}>
      <${Toolbar} pager=${pager} />
      <style>${formatStyles(formatRules.value)}</style>
      <${CurrentPositionStyle} />
      ${!paged && html`<${StickyGroups} width=${width} />`}
      <table class=${`data-table${window.APP_STATE?.tableMarks?.rowHover === false ? '' : ' row-hover'}`} style=${{ width: `${width}px` }}>
        <colgroup>
          <col style=${{ width: `${ROW_NUMBER_WIDTH}px` }} />
          ${columns.map(index => html`<col key=${index} style=${{ width: `${columnWidth(index)}px` }} />`)}
          <col style=${{ width: `${ADD_COLUMN_WIDTH}px` }} />
        </colgroup>
        <thead>
          <tr class="column-number-row">
            <th class="row-num-header"></th>
            ${columns.map((index, c) => html`<${ColumnNumberCell} key=${index} index=${index} c=${c} />`)}
            <th class="column-number-spacer"></th>
          </tr>
          <tr>
            <th class="row-num-header"></th>
            ${columns.map(index => html`<${HeaderCell} key=${index} index=${index} />`)}
            <th class="column-add" onClick=${appendColumn}>
              <span class="column-add-label"><${Icon} name="plus" /><span>${t('table.add_column')}</span></span>
            </th>
          </tr>
        </thead>
        ${paged && html`<${StickyRows} items=${shownPage.pinned ?? []} span=${columns.length + 2} />`}
        <${TableBody} entries=${visible} paged=${paged} rows=${rows} columns=${columns} keys=${keys} />
      </table>
      <${TableInsertLine} />
      <${HoverEditorHost} />
      ${rows.length === 0 && html`<div class="table-empty">${t('table.no_rows')}</div>`}
    </div>
  `;
}

const imageOf = name => `linear-gradient(var(${name}), var(${name}))`;

function CurrentPositionStyle() {
  const position = focus.value;
  const row = position && dataRows.value[position.r];
  if (!row) return null;
  const marks = window.APP_STATE?.tableMarks;
  const nth = position.c + 2;
  const rules = [
    marks?.currentRow !== false && `.data-table tbody tr[data-row-id="${row.id}"] > td { --current-row-image: ${imageOf('--table-current-row-bg')}; }`,
    marks?.currentColumn !== false && `.data-table tbody tr[data-row-id] > td:nth-child(${nth}), .data-table thead tr > th:nth-child(${nth}) { --current-column-image: ${imageOf('--table-current-column-bg')}; }`,
  ];
  return html`<style>${rules.filter(Boolean).join('\n')}</style>`;
}

function markJumpedRow(id) {
  const duration = window.APP_STATE?.jumpMarkDuration ?? 0;
  clearTimeout(jumpMarkTimer);
  if (duration <= 0) return;
  jumpedRowId.value = id;
  jumpMarkTimer = setTimeout(() => { jumpedRowId.value = null; }, duration);
}

export function scrollToRow(id, columnIndex) {
  const r = dataRows.value.findIndex(row => String(row.id) === String(id));
  if (r < 0) return;
  const row = dataRows.value[r];
  if (isPaged()) showRowPage(r);
  if (sourceMode.peek()) {
    requestAnimationFrame(() => setTimeout(() => revealSourceRow(row)));
    return;
  }
  markJumpedRow(row.id);
  if (isPaged()) {
    requestAnimationFrame(() => scrollCellElement({ r, c: columnIndex }));
    return;
  }
  const index = pageState.rowEntryIndex[r];
  if (index !== undefined) scrollEntryIntoView(index, { toTop: true, behavior: 'smooth' });
}

function focusTableAfterDetail() {
  let wasOpen = false;
  rowDetail.subscribe((session) => {
    const closed = wasOpen && !session;
    wasOpen = Boolean(session);
    if (!closed) return;
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) focusTableAt(focus.peek());
    });
  });
}

function clearSelectionOutside(event) {
  if (rowDetail.value) return;
  if (event.target.closest?.('#document-content, .global-context-menu, .global-tooltip, .global-dialog-layer, .replace-root')) return;
  if (event.target.closest?.(MATH_LAYERS)) return;
  if (editing.value) cellEdit.commit();
  clearSelection();
}

function TableDocument() {
  const path = activePath.value;
  const id = activeViewOf(path);
  return id && !formatViewOf(id) ? html`<${ViewPage} key=${`${path}:${id}`} id=${id} />` : html`<${TableView} />`;
}

export function init(ctx) {
  ctx.TableView = TableDocument;
  ctx.clearSelection = clearSelection;
  ctx.flushSourceEdits = flushSourceEdits;
  document.addEventListener('pointerdown', clearSelectionOutside, true);
  window.addEventListener('keydown', onWindowKeyDown);
  focusTableAfterDetail();
  remeasureWhenFontsLoad();
  viewFile.subscribe((path) => {
    wheelPaging.cancel();
    page.value = pageMemory.read(path);
  });
  viewSwitches.subscribe(() => {
    if (!searchText.value) searchOpen.value = false;
  });
}
