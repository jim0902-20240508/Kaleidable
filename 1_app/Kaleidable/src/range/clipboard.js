import { t } from '@global/config/locales.js';
import { hotkeyText } from '@global/config/hotkeys.js';
import { commitRows, dataRows, emptyCells, newRowId, table, viewState, visibleColumns } from '../document/table.js';
import { cellValue } from '../table/columns.js';
import { focus, selectedCells, selectedColumns } from './select.js';
import { appendColumns } from '../structure/column.js';
import { clearCells } from '../edit/cell.js';
import { rowDetail } from '../edit/row-detail.js';
import { showCopyToast } from '../environment/dom.js';
import { clipboardMatrix, readClipboard, selectionData, writeClipboard } from './clipboard-data.js';
import { formatCsv } from '@global/config/csv.js';

const isTextTarget = element => !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
const tableIsActive = () => !rowDetail.value && !!document.querySelector('.data-table') && !isTextTarget(document.activeElement);
let copiedColumns = null;

function rememberColumns(cells, matrix, left) {
  const columns = selectedColumns();
  const whole = columns.length > 0 && cells.every(cell => columns.includes(cell.column));
  copiedColumns = whole ? {
    plain: formatCsv(matrix),
    sources: columns.map(column => ({ column: table.value.columns[column], offset: visibleColumns.value.indexOf(column) - left })),
    rows: new Map(dataRows.value.map((row, r) => [row.id, matrix[r]])),
  } : null;
}

export function copySelection() {
  const cells = selectedCells();
  const copied = selectionData(cells, ({ row, column }) => row.cells[column] ?? '');
  if (copied) rememberColumns(cells, copied.matrix, copied.left);
  return copied;
}

function writeValue(cells, column, value) {
  cells[column] = cellValue.normalize(table.value.columns[column]?.type, value);
}

function fillSelection(value, cells) {
  const byId = new Map();
  cells.forEach(({ row, column }) => {
    if (!byId.has(row.id)) byId.set(row.id, [...row.cells]);
    writeValue(byId.get(row.id), column, value);
  });
  commitRows(table.value.rows.map(row => (byId.has(row.id) ? { ...row, cells: byId.get(row.id) } : row)));
  return byId.size;
}

function pasteMatrix(matrix, start) {
  const columns = visibleColumns.value;
  const shown = dataRows.value;
  const replaced = new Map();
  const appended = [];
  matrix.forEach((values, offset) => {
    const target = start ? shown[start.r + offset] : null;
    const cells = target ? [...target.cells] : emptyCells();
    values.forEach((value, index) => {
      const column = columns[(start ? start.c : 0) + index];
      if (column !== undefined) writeValue(cells, column, value);
    });
    if (target) replaced.set(target.id, cells);
    else appended.push({ id: newRowId(), cells });
  });
  const rows = table.value.rows.map(row => (replaced.has(row.id) ? { ...row, cells: replaced.get(row.id) } : row));
  viewState.keepRows(appended.map(row => row.id));
  commitRows([...rows, ...appended]);
  return { written: replaced.size, appended: appended.length };
}

function pasteCopiedColumns(keys) {
  const { sources, rows } = copiedColumns;
  appendColumns(sources.map(source => source.column), (row, index) => cellValue.normalize(sources[index].column.type, rows.get(row.id)?.[sources[index].offset] ?? ''));
  showCopyToast(t('clipboard.appended_columns', { count: sources.length, keys }));
}

export function pasteValues(matrix) {
  if (matrix.length === 0) return;
  const cells = selectedCells();
  const keys = hotkeyText('edit.undo');
  if (cells.length === 0 && copiedColumns?.plain === formatCsv(matrix)) {
    pasteCopiedColumns(keys);
    return;
  }
  if (matrix.length === 1 && matrix[0].length === 1 && cells.length > 1) {
    showCopyToast(t('clipboard.wrote_rows', { count: fillSelection(matrix[0][0], cells), keys }));
    return;
  }
  const start = focus.value || (cells[0] ? { r: cells[0].r, c: cells[0].c } : null);
  const { written, appended } = pasteMatrix(matrix, start);
  if (appended > 0 && written === 0) showCopyToast(t('clipboard.appended', { count: appended, keys }));
  else showCopyToast(t('clipboard.wrote_rows', { count: written + appended, keys }));
}

const reportClipboardError = error => showCopyToast(t('clipboard.access_failed', { error: error?.message || String(error) }));

async function writeSelection(toast) {
  const copied = copySelection();
  if (!copied) return null;
  try {
    await writeClipboard(copied);
  } catch (error) {
    reportClipboardError(error);
    return null;
  }
  showCopyToast(t(toast, { count: copied.rows }));
  return copied;
}

export function copyToClipboard() {
  return writeSelection('clipboard.copied_rows');
}

export async function cutToClipboard() {
  const cells = selectedCells();
  if (await writeSelection('clipboard.cut_rows')) clearCells(cells);
}

export async function pasteFromClipboard() {
  try {
    pasteValues(await readClipboard());
  } catch (error) {
    reportClipboardError(error);
  }
}

function copyEvent(event, toast) {
  if (!tableIsActive()) return null;
  const copied = copySelection();
  if (!copied) return null;
  event.preventDefault();
  event.clipboardData?.setData('text/plain', copied.plain);
  event.clipboardData?.setData('text/html', copied.html);
  showCopyToast(t(toast, { count: copied.rows }));
  return copied;
}

export function init() {
  document.addEventListener('copy', event => copyEvent(event, 'clipboard.copied_rows'));
  document.addEventListener('cut', (event) => {
    const cells = selectedCells();
    if (copyEvent(event, 'clipboard.cut_rows')) clearCells(cells);
  });
  document.addEventListener('paste', (event) => {
    if (!tableIsActive()) return;
    const matrix = clipboardMatrix(event.clipboardData?.getData('text/html'), event.clipboardData?.getData('text/plain'));
    if (matrix.length === 0) return;
    event.preventDefault();
    pasteValues(matrix);
  });
}
