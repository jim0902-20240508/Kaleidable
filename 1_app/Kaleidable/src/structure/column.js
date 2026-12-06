import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { pressSelection } from '@global/list/selection.js';
import { columnNames, viewState, table, view, visibleColumns } from '../document/table.js';
import { globalUndoManager } from '../document/undo.js';
import { clearSelection, lineSelection, isColumnSelected, selectColumns, selectedColumns } from '../range/select.js';
import { showCopyToast } from '../environment/dom.js';
import { columnInsertIndex, movedOrder } from './boundary.js';
import { insertColumn, insertedIndexMap, movedIndexMap, removeColumn, removedIndexMap, reorderColumns, shiftView, uniqueName } from './column-shift.js';
import { formatHeaderCell, parseHeaderCell } from '../schema/parse.js';

const DEFAULT_TYPE = 'text';

export const editingHeader = signal(null);
let renameQueue = [];

export function startRename([first = null, ...rest]) {
  renameQueue = rest;
  editingHeader.value = first;
}

export function cancelRename() {
  renameQueue = [];
  editingHeader.value = null;
}
export const columnDrop = signal(null);

function applyStructure(tableValue, viewValue) {
  table.value = tableValue;
  viewState.set(viewValue, { saveRules: false });
  clearSelection();
}

function commitStructure(nextTable, nextView) {
  const previousTable = table.value;
  const previousView = view.value;
  applyStructure(nextTable, nextView);
  globalUndoManager.pushCommand({
    execute: () => applyStructure(nextTable, nextView),
    undo: () => applyStructure(previousTable, previousView),
  });
}

function updateColumns(indices, patch) {
  const columns = table.value.columns.map((column, position) => (indices.includes(position) ? { ...column, ...patch } : column));
  commitStructure({ ...table.value, columns }, view.value);
}

const updateColumn = (index, patch) => updateColumns([index], patch);


function addColumnAt(index, column, cellOf) {
  commitStructure(insertColumn(table.value, index, column, cellOf), shiftView(view.value, insertedIndexMap(index)));
}

export function editHeader(index, text) {
  const column = table.value.columns[index];
  const parsed = column ? parseHeaderCell(text) : null;
  if (parsed?.name && formatHeaderCell(parsed) !== formatHeaderCell(column)) updateColumn(index, parsed);
  editingHeader.value = renameQueue.shift() ?? null;
}

export function setColumnType(indices, type) {
  const changing = indices.filter(index => table.value.columns[index] && table.value.columns[index].type !== type);
  if (changing.length > 0) updateColumns(changing, { type });
}

export function insertNewColumn(index) {
  addColumnAt(index, { name: uniqueName(columnNames(), t('column.new_name')), type: DEFAULT_TYPE, options: [], description: '' });
  startRename([index]);
}

export const appendColumn = () => insertNewColumn(table.value.columns.length);

const descending = indices => [...new Set(indices)].sort((a, b) => b - a);

export function duplicateColumns(indices) {
  const sources = [...new Set(indices)].sort((a, b) => a - b);
  if (sources.length === 0) return;
  let nextTable = table.value;
  let nextView = view.value;
  sources.forEach((index, offset) => {
    const at = sources[sources.length - 1] + 1 + offset;
    const source = nextTable.columns[index];
    const names = nextTable.columns.map(column => column.name);
    const copy = { ...source, name: uniqueName(names, t('column.copy_name', { name: source.name })) };
    nextTable = insertColumn(nextTable, at, copy, row => row.cells[index] ?? '');
    nextView = shiftView(nextView, insertedIndexMap(at));
  });
  commitStructure(nextTable, nextView);
}

export function appendColumns(sources, cellOf) {
  let nextTable = table.value;
  sources.forEach((source, index) => {
    const names = nextTable.columns.map(column => column.name);
    nextTable = insertColumn(nextTable, nextTable.columns.length, { ...source, name: uniqueName(names, source.name) }, row => cellOf(row, index));
  });
  commitStructure(nextTable, view.value);
}

export const cannotDelete = (indices) => {
  const removing = new Set(indices);
  return table.value.columns.length - removing.size < 1 || visibleColumns.value.every(index => removing.has(index));
};

export function deleteColumns(indices) {
  if (indices.length === 0 || cannotDelete(indices)) return;
  let nextTable = table.value;
  let nextView = view.value;
  for (const index of descending(indices)) {
    nextView = shiftView(nextView, removedIndexMap(index), nextTable.columns[index].name);
    nextTable = removeColumn(nextTable, index);
  }
  commitStructure(nextTable, nextView);
}

function applyOrder(order) {
  commitStructure(reorderColumns(table.value, order), shiftView(view.value, movedIndexMap(order)));
}

export function setColumnOrder(order) {
  if (order.some((index, position) => index !== position)) applyOrder(order);
}

export function moveColumns(indices, boundary) {
  const order = movedOrder(table.value.columns.length, indices, boundary);
  if (!order) return;
  applyOrder(order);
  selectColumns(indices.map(movedIndexMap(order)));
  showCopyToast(t('column.moved', { count: indices.length }));
}

let stopColumnPress = null;

export const stopColumnDrag = () => stopColumnPress?.();

export function pressColumnNumber(event, c, findDrop) {
  stopColumnPress?.();
  const index = visibleColumns.value[c];
  let indices = [];
  const stop = pressSelection(event, {
    isSelected: () => isColumnSelected(index),
    click: modifiers => lineSelection.clickColumn(c, modifiers),
    onTap: (wasSelected) => {
      if (wasSelected) lineSelection.clickColumn(c);
    },
    onDragStart: () => {
      const selectedNow = selectedColumns();
      indices = selectedNow.includes(index) ? selectedNow : [index];
      document.body.classList.add('row-dragging');
    },
    onDragMove: (moveEvent) => { columnDrop.value = findDrop(moveEvent); },
    onDrop: () => {
      if (columnDrop.value) moveColumns(indices, columnInsertIndex(visibleColumns.value, columnDrop.value.boundary));
    },
    onEnd: () => {
      document.body.classList.remove('row-dragging');
      columnDrop.value = null;
      if (stopColumnPress === stop) stopColumnPress = null;
    },
  });
  stopColumnPress = stop;
}
