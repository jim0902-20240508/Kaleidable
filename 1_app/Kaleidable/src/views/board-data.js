import { table, view, visibleColumns } from '../document/table.js';
import { formatDisplay } from '../schema/display.js';
import { arrangeRows } from '../table/rows.js';
import { activePath } from '../tabs/active.js';
import { rowDetailPanel } from '../edit/row-detail.js';
import { viewsOf } from './state.js';

const ELIGIBLE_TYPES = {
  calendar: ['date'],
  kanban: ['select', 'checkbox'],
  gallery: null,
};
const TITLE_TYPES = ['text', 'category'];
const DRAG_TYPE = 'application/x-kaleidable-row';

export function shownRows() {
  const { columns, rows } = table.value;
  return arrangeRows(rows, columns, { ...view.value, collapsed: [], groupBy: null })
    .filter(item => item.kind === 'row')
    .map(item => item.row);
}

export function eligibleColumns(viewId) {
  const types = ELIGIBLE_TYPES[viewId];
  return table.value.columns.map((column, index) => ({ column, index })).filter(({ column }) => !types || types.includes(column.type));
}

function chosenColumn(viewId) {
  const name = viewsOf(activePath.value).columns[viewId];
  return eligibleColumns(viewId).find(({ column }) => column.name === name) ?? null;
}

const firstTextColumn = () => eligibleColumns('gallery').find(({ column }) => TITLE_TYPES.includes(column.type)) ?? eligibleColumns('gallery')[0] ?? null;

export const boardColumn = viewId => chosenColumn(viewId) ?? (viewId === 'gallery' ? firstTextColumn() : eligibleColumns(viewId)[0] ?? null);

export function rowTitle(row) {
  const index = boardColumn('gallery')?.index;
  return row.cells[index] || row.cells.find(value => value) || '';
}

export function rowFields(row, excluded) {
  const { columns } = table.value;
  return visibleColumns.value
    .filter(index => !excluded.includes(index) && row.cells[index])
    .map(index => ({ index, name: columns[index].name, value: formatDisplay(columns[index].type, row.cells[index], view.value.display[index]) }));
}

export function openRow(row, columnIndex, rows) {
  rowDetailPanel.open(row.id, columnIndex, rows.map(item => item.id));
}

export const dragRow = row => (event) => {
  event.dataTransfer.setData(DRAG_TYPE, String(row.id));
  event.dataTransfer.effectAllowed = 'move';
};

export const dropTarget = onRow => ({
  onDragOver: (event) => {
    if (event.dataTransfer.types.includes(DRAG_TYPE)) event.preventDefault();
  },
  onDrop: (event) => {
    const id = Number(event.dataTransfer.getData(DRAG_TYPE));
    if (!id) return;
    event.preventDefault();
    onRow(id);
  },
});
