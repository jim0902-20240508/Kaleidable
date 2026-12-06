import { computed, signal } from '@preact/signals';
import { commitRows, dataRows, table, visibleColumns } from '../document/table.js';
import { cellValue } from '../table/columns.js';
import { clickCell, positionsOf, selected } from './select.js';
import { seriesValues } from './series.js';

export const fillTarget = signal(null);

export const fillSource = computed(() => {
  const positions = positionsOf(selected.value);
  if (positions.length === 0) return null;
  const box = positions.reduce(({ top, left, bottom, right }, { r, c }) => ({
    top: Math.min(top, r),
    left: Math.min(left, c),
    bottom: Math.max(bottom, r),
    right: Math.max(right, c),
  }), { top: Infinity, left: Infinity, bottom: -1, right: -1 });
  const area = (box.bottom - box.top + 1) * (box.right - box.left + 1);
  return area === positions.length ? box : null;
});

export const inFillPreview = (r, c) => {
  const target = fillTarget.value;
  const source = fillSource.value;
  if (!target || !source) return false;
  const inside = r >= target.top && r <= target.bottom && c >= target.left && c <= target.right;
  const inSource = r >= source.top && r <= source.bottom && c >= source.left && c <= source.right;
  return inside && !inSource;
};

function extendedBox(source, r, c) {
  if (r > source.bottom && r - source.bottom >= c - source.right) return { ...source, bottom: r };
  if (c > source.right) return { ...source, right: c };
  return null;
}

function cellPosition(event) {
  const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('td.data-cell[data-pos]');
  if (!cell) return null;
  const [r, c] = cell.dataset.pos.split(':').map(Number);
  return { r, c };
}

function lineValues(sources, types, count) {
  const sameType = types.every(type => type === types[0]);
  return seriesValues(sameType ? types[0] : 'text', sources, count);
}

function fillDown(source, target, write) {
  const columns = visibleColumns.value;
  const rows = dataRows.value;
  for (let c = source.left; c <= source.right; c++) {
    const column = columns[c];
    const type = table.value.columns[column]?.type;
    const sources = rows.slice(source.top, source.bottom + 1).map(row => row.cells[column] ?? '');
    const values = lineValues(sources, [type], target.bottom - source.bottom);
    values.forEach((value, index) => write(rows[source.bottom + 1 + index], column, value));
  }
}

function fillRight(source, target, write) {
  const columns = visibleColumns.value;
  const rows = dataRows.value;
  const sourceColumns = columns.slice(source.left, source.right + 1);
  const types = sourceColumns.map(column => table.value.columns[column]?.type);
  for (let r = source.top; r <= source.bottom; r++) {
    const row = rows[r];
    const values = lineValues(sourceColumns.map(column => row.cells[column] ?? ''), types, target.right - source.right);
    values.forEach((value, index) => write(row, columns[source.right + 1 + index], value));
  }
}

function applyFill(source, target) {
  const changed = new Map();
  const write = (row, column, value) => {
    if (!row || column === undefined) return;
    if (!changed.has(row.id)) changed.set(row.id, [...row.cells]);
    changed.get(row.id)[column] = cellValue.normalize(table.value.columns[column]?.type, value);
  };
  if (target.bottom > source.bottom) fillDown(source, target, write);
  else fillRight(source, target, write);
  if (changed.size === 0) return;
  commitRows(table.value.rows.map(row => (changed.has(row.id) ? { ...row, cells: changed.get(row.id) } : row)));
  clickCell({ r: target.top, c: target.left });
  clickCell({ r: target.bottom, c: target.right }, { shift: true });
}

export function startFill(event) {
  const source = fillSource.value;
  if (event.button !== 0 || !source) return;
  event.preventDefault();
  event.stopPropagation();
  const onMove = (moveEvent) => {
    const position = cellPosition(moveEvent);
    fillTarget.value = position ? extendedBox(source, position.r, position.c) : fillTarget.value;
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    const target = fillTarget.value;
    fillTarget.value = null;
    if (target) applyFill(source, target);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}
