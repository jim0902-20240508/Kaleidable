import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { pressSelection } from '@global/list/selection.js';
import { commitRows, emptyCells, newRowId, table, view, viewState } from '../document/table.js';
import { lineSelection, isRowSelected, selectRowIds, selectedRowIds } from '../range/select.js';
import { showCopyToast } from '../environment/dom.js';
import { copyToClipboard, cutToClipboard, pasteFromClipboard } from '../range/clipboard.js';
import { activeRules } from '../table/rows.js';
import { rowDetailPanel } from '../edit/row-detail.js';
import { HISTORY_COMMANDS, commandItems } from '../environment/commands.js';

export const drop = signal(null);

function insertRow(index, groupSource) {
  const cells = emptyCells();
  const groupBy = view.value.groupBy;
  if (groupSource && groupBy !== null) cells[groupBy] = groupSource.cells[groupBy];
  const rows = [...table.value.rows];
  const created = { id: newRowId(), cells };
  rows.splice(index, 0, created);
  viewState.keepRows([created.id]);
  commitRows(rows);
  selectRowIds(new Set([created.id]));
}

export function insertRowBeside(row, { above = false } = {}) {
  const index = table.value.rows.findIndex(item => item.id === row.id);
  if (index < 0) return;
  insertRow(above ? index : index + 1, row);
}

export function deleteSelectedRows() {
  const ids = selectedRowIds();
  if (ids.size === 0) {
    showCopyToast(t('row.nothing_selected'));
    return;
  }
  commitRows(table.value.rows.filter(row => !ids.has(row.id)));
  selectRowIds(new Set());
  showCopyToast(t('row.deleted', { count: ids.size }));
}

export function duplicateSelectedRows() {
  const ids = selectedRowIds();
  if (ids.size === 0) return;
  const rows = table.value.rows;
  const copies = rows.filter(row => ids.has(row.id)).map(row => ({ id: newRowId(), cells: [...row.cells] }));
  const after = rows.findLastIndex(row => ids.has(row.id)) + 1;
  viewState.keepRows(copies.map(copy => copy.id));
  commitRows([...rows.slice(0, after), ...copies, ...rows.slice(after)]);
  selectRowIds(new Set(copies.map(copy => copy.id)));
}

export function openRowMenu(event, r, row) {
  event.preventDefault();
  hideTooltip();
  if (!isRowSelected(row)) lineSelection.clickRow(r);
  openContextMenu({
    x: event.clientX,
    y: event.clientY,
    items: [
      ...editMenuItems(
        { count: selectedRowIds().size, copy: true, cut: true, paste: true, duplicate: true, delete: true },
        { copy: copyToClipboard, cut: cutToClipboard, paste: pasteFromClipboard, duplicate: duplicateSelectedRows, delete: deleteSelectedRows },
      ),
      ...commandItems(HISTORY_COMMANDS),
      { icon: 'pencil', text: t('row.detail'), command: 'row.detail', onSelect: () => rowDetailPanel.open(row.id, null, [...selectedRowIds()]) },
    ],
  });
}

export function moveRows(ids, targetId, before) {
  if (ids.has(targetId)) return;
  const rows = table.value.rows;
  const target = rows.find(row => row.id === targetId);
  const groupBy = view.value.groupBy;
  const moving = rows.filter(row => ids.has(row.id)).map(row => {
    if (groupBy === null || !target || row.cells[groupBy] === target.cells[groupBy]) return row;
    const cells = [...row.cells];
    cells[groupBy] = target.cells[groupBy];
    return { ...row, cells };
  });
  const remaining = rows.filter(row => !ids.has(row.id));
  const targetIndex = remaining.findIndex(row => row.id === targetId);
  remaining.splice(targetIndex + (before ? 0 : 1), 0, ...moving);
  commitRows(remaining);
  selectRowIds(ids);
  showCopyToast(t('row.moved', { count: ids.size }));
}

function dropTargetAt(x, y) {
  const element = document.elementFromPoint(x, y)?.closest('.data-table tbody tr[data-row-id]');
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return { rowId: Number(element.dataset.rowId), before: y < rect.top + rect.height / 2 };
}

let stopRowPress = null;

export const stopRowDrag = () => stopRowPress?.();

export function pressRowNumber(event, r, row) {
  stopRowPress?.();
  let ids = new Set();
  const stop = pressSelection(event, {
    isSelected: () => isRowSelected(row),
    click: (modifiers) => lineSelection.clickRow(r, modifiers),
    onTap: (wasSelected) => {
      if (wasSelected) lineSelection.clickRow(r);
    },
    canDrag: () => {
      if (activeRules(view.value.sorts).length === 0) return selectedRowIds().size > 0;
      showCopyToast(t('row.sorted_no_drag'));
      return false;
    },
    onDragStart: () => {
      ids = selectedRowIds();
      document.body.classList.add('row-dragging');
    },
    onDragMove: (moveEvent) => {
      drop.value = dropTargetAt(moveEvent.clientX, moveEvent.clientY);
    },
    onDrop: () => {
      const target = drop.value;
      if (target) moveRows(ids, target.rowId, target.before);
    },
    onEnd: () => {
      document.body.classList.remove('row-dragging');
      drop.value = null;
      if (stopRowPress === stop) stopRowPress = null;
    }
  });
  stopRowPress = stop;
}

export const isDropTarget = (row, before) => drop.value?.rowId === row.id && drop.value.before === before;
