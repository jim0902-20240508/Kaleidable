import { computed } from '@preact/signals';
import { dataRows, visibleColumns } from '../document/table.js';
import { createCellSelection } from './cell-selection.js';

export const cellKey = (rowId, column) => `${rowId}:${column}`;

const rowPositions = computed(() => new Map(dataRows.value.map((row, r) => [String(row.id), r])));
const columnPositions = computed(() => new Map(visibleColumns.value.map((column, c) => [String(column), c])));

export function positionsOf(keys) {
  const positions = [];
  keys.forEach((key) => {
    const separator = key.indexOf(':');
    const r = rowPositions.value.get(key.slice(0, separator));
    const c = columnPositions.value.get(key.slice(separator + 1));
    if (r !== undefined && c !== undefined) positions.push({ r, c });
  });
  return positions;
}

function keyAt({ r, c }) {
  const row = dataRows.value[r];
  const column = visibleColumns.value[c];
  return row && column !== undefined ? cellKey(row.id, column) : null;
}

const cells = createCellSelection({ size: () => ({ rows: dataRows.value.length, columns: visibleColumns.value.length }), keyAt });

export const { selection, focus, selected } = cells;

export const clearSelection = cells.clear;

export const clickCell = cells.clickCell;

export const moveFocus = cells.moveFocus;

export function isRowSelected(row) {
  const keys = selected.value;
  const columns = visibleColumns.value;
  return columns.length > 0 && columns.every(column => keys.has(cellKey(row.id, column)));
}

export function isColumnSelected(column) {
  const keys = selected.value;
  const rows = dataRows.value;
  return rows.length > 0 && rows.every(row => keys.has(cellKey(row.id, column)));
}

export const selectedColumns = () => visibleColumns.value.filter(isColumnSelected);

export function selectedCells() {
  const rows = dataRows.value;
  const columns = visibleColumns.value;
  return positionsOf(selected.value)
    .sort((a, b) => a.r - b.r || a.c - b.c)
    .map(({ r, c }) => ({ r, c, row: rows[r], column: columns[c] }));
}

function wholeRowSelection() {
  const ids = selectedRowIds();
  if (ids.size === 0) return null;
  const rows = dataRows.value.filter(row => ids.has(row.id));
  return rows.every(isRowSelected) ? ids : null;
}

export function selectedRowIds() {
  return new Set(selectedCells().map(cell => cell.row.id));
}

export function selectRowIds(ids) {
  const keys = [];
  dataRows.value.forEach(row => {
    if (ids.has(row.id)) visibleColumns.value.forEach(column => keys.push(cellKey(row.id, column)));
  });
  cells.replace(keys);
}

export function selectColumns(indices) {
  const shown = indices.filter(index => visibleColumns.value.includes(index));
  const first = dataRows.value.length > 0 && shown.length > 0 ? { r: 0, c: visibleColumns.value.indexOf(shown[0]) } : null;
  cells.replace(dataRows.value.flatMap(row => shown.map(index => cellKey(row.id, index))), first);
  focus.value = first;
}

export const lineSelection = {
  clickRow: cells.clickRow,
  clickColumn: cells.clickColumn,
  wholeRows: wholeRowSelection,
};
