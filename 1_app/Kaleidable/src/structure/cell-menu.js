import { t } from '@global/config/locales.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { table, view, viewState } from '../document/table.js';
import { cellEdit, clearCells } from '../edit/cell.js';
import { rowDetailPanel } from '../edit/row-detail.js';
import { copyToClipboard, cutToClipboard, pasteFromClipboard } from '../range/clipboard.js';
import { clickCell, selected, selectedCells } from '../range/select.js';
import { widthMenuItem } from './width-menu.js';
import { HISTORY_COMMANDS, LINK_COMMANDS, REPLACE_COMMANDS, commandItems } from '../environment/commands.js';
import { openSearch } from '../search/search-bar.js';

function foldItem(text, columns) {
  const folded = columns.every(index => !view.value.unfolded.includes(index));
  return { icon: folded ? 'check' : undefined, text, onSelect: () => viewState.setFold(columns, !folded) };
}

export function openCellMenu(event, { row, columnIndex, position, key }) {
  event.preventDefault();
  hideTooltip();
  cellEdit.commit();
  if (!selected.peek().has(key)) clickCell(position);
  const cells = selectedCells();
  const columns = [...new Set(cells.map(cell => cell.column))];
  openContextMenu({
    x: event.clientX,
    y: event.clientY,
    items: [
      ...editMenuItems(
        { count: cells.length, copy: true, cut: true, paste: true },
        { copy: copyToClipboard, cut: cutToClipboard, paste: pasteFromClipboard },
      ),
      { icon: 'eraser', text: t('table.clear_cells'), command: 'tree.delete', onSelect: () => clearCells(selectedCells()) },
      ...commandItems(HISTORY_COMMANDS),
      foldItem(t('table.fold_height'), columns),
      foldItem(t('table.fold_height_all'), table.value.columns.map((_, index) => index)),
      widthMenuItem(columnIndex, columns),
      widthMenuItem(columnIndex, table.value.columns.map((_, index) => index), t('table.width_menu_all')),
      { icon: 'pencil', text: t('row.detail'), command: 'row.detail', onSelect: () => rowDetailPanel.open(row.id, columnIndex, cells.map(cell => cell.row?.id)) },
      { icon: 'search', text: t('markdown.search'), command: 'markdown.search', onSelect: () => openSearch(document.querySelector('.table-view')) },
      ...commandItems([...REPLACE_COMMANDS, ...LINK_COMMANDS]),
    ],
  });
}
