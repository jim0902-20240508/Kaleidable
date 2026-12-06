import { t } from '@global/config/locales.js';
import { arrangedMenu } from '../environment/menu-order.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { table, view, viewState, visibleColumns } from '../document/table.js';
import { HISTORY_COMMANDS, commandItems } from '../environment/commands.js';
import { showCopyToast } from '../environment/dom.js';
import { copyToClipboard, cutToClipboard, pasteFromClipboard } from '../range/clipboard.js';
import { isColumnSelected, lineSelection, selectedColumns } from '../range/select.js';
import { formatDisplay, hasDisplayFormat } from '../schema/display.js';
import { COLUMN_TYPES, typeInfo } from '../table/columns.js';
import { activeRules } from '../table/rows.js';
import { cannotDelete, deleteColumns, duplicateColumns, setColumnType, startRename } from './column.js';
import { widthMenuItem } from './width-menu.js';

function typeItems(index, targets) {
  const current = table.value.columns[index]?.type;
  return arrangedMenu(window.APP_STATE?.typeMenu, Object.keys(COLUMN_TYPES), type => ({
    icon: COLUMN_TYPES[type].icon,
    text: t(`column.type_${type}`),
    current: type === current,
    onSelect: () => setColumnType(targets, type),
  }));
}

const DISPLAY_SAMPLE_LIMIT = 40;

function displaySample(index) {
  const value = table.value.rows.find(row => String(row.cells[index] ?? '').trim() !== '')?.cells[index] ?? '';
  return value.length > DISPLAY_SAMPLE_LIMIT ? `${value.slice(0, DISPLAY_SAMPLE_LIMIT)}…` : value;
}

function displayItems(index, targets) {
  const type = table.value.columns[index]?.type;
  const current = view.value.display[index] || '';
  const sample = displaySample(index);
  const sameType = targets.filter(target => table.value.columns[target]?.type === type);
  const skipped = targets.length - sameType.length;
  const apply = (pattern) => {
    viewState.setDisplay(sameType, pattern);
    if (skipped > 0) showCopyToast(t('column.display_skipped', { count: skipped }));
  };
  const choice = (pattern, text) => ({ icon: pattern === current ? 'check' : undefined, text, onSelect: () => apply(pattern) });
  const presets = window.APP_STATE?.displayPresets?.[type] || [];
  const preview = pattern => (sample ? t('column.display_preview', { pattern, sample: formatDisplay(type, sample, pattern) }) : pattern);
  return [choice('', t('column.display_raw')), ...presets.map(pattern => choice(pattern, preview(pattern)))];
}

function displayMenuItem(index, targets) {
  const column = table.value.columns[index];
  if (!hasDisplayFormat(column?.type)) return null;
  return { icon: 'eye', text: t('column.display'), submenu: displayItems(index, targets) };
}

function menuTargets(index) {
  if (!isColumnSelected(index)) {
    const position = visibleColumns.value.indexOf(index);
    if (position >= 0) lineSelection.clickColumn(position);
  }
  const selectedNow = selectedColumns();
  return selectedNow.includes(index) ? selectedNow : [index];
}

function menuPoint(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: rect.left, y: rect.bottom };
}

export function openColumnMenu(event, index) {
  const point = menuPoint(event);
  const targets = menuTargets(index);
  const sortedHere = activeRules(view.value.sorts).some(rule => targets.includes(rule.column));
  const otherSorts = () => view.value.sorts.filter(rule => !targets.includes(rule.column));
  const sortBy = direction => viewState.set({ sorts: [...targets.map(column => ({ column, direction, enabled: true })), ...otherSorts()] });
  const [rename, ...edits] = editMenuItems(
    { count: targets.length, rename: true, copy: true, cut: true, paste: true, duplicate: true, delete: !cannotDelete(targets) },
    { startRename: () => startRename(targets), copy: copyToClipboard, cut: cutToClipboard, paste: pasteFromClipboard, duplicate: () => duplicateColumns(targets), delete: () => deleteColumns(targets) },
  );
  openContextMenu({
    ...point,
    items: [
      rename,
      { icon: typeInfo(table.value.columns[index]).icon, text: t('column.change_type'), submenu: typeItems(index, targets) },
      displayMenuItem(index, targets),
      widthMenuItem(index, targets),
      ...edits,
      ...commandItems(HISTORY_COMMANDS),
      { icon: 'arrowUpNarrowWide', text: t('column.sort_asc'), onSelect: () => sortBy('asc') },
      { icon: 'arrowDownWideNarrow', text: t('column.sort_desc'), onSelect: () => sortBy('desc') },
      sortedHere && { icon: 'x', text: t('column.sort_clear'), onSelect: () => viewState.set({ sorts: otherSorts() }) },
    ],
  });
}
