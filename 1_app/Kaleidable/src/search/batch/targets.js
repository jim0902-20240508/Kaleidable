import { t } from '@global/config/locales.js';
import { commitRows, dataRows, table, visibleColumns } from '../../document/table.js';
import { cellEdit } from '../../edit/cell.js';
import { rowDetail, rowDetailPanel } from '../../edit/row-detail.js';
import { showCopyToast } from '../../environment/dom.js';
import { currentMarkdown } from '../../markdown/editor.js';
import { cellKey, focus, selected, selectedCells } from '../../range/select.js';
import { flushSourceEdits, toggleSourceMode } from '../../source/source-view.js';
import { activePath } from '../../tabs/active.js';
import { activeViewOf } from '../../views/state.js';
import { showGridSource } from '../../views/switch.js';
import { formatViewOf } from '../../views/registry.js';

const isBoardView = id => Boolean(id) && !formatViewOf(id);
import { cellValue } from '../../table/columns.js';
import { findInTable } from '../../table/table.js';
import { batchPreview, currentHit, rowScope } from '../highlight.js';
import { replaceInCells } from '../search.js';
import { runRules } from './rules.js';

const LINE_BREAK = /\r\n?|\n/g;

export function convertCell(type, value) {
  return cellValue.convertStored(type, type === 'longtext' ? value : value.replace(LINE_BREAK, ' '));
}

function replaceCells(rules, keys) {
  const { columns, rows } = table.peek();
  const cells = rows.flatMap(row => columns.map((_, column) => ({ row, column })))
    .filter(({ row, column }) => !keys || keys.has(cellKey(row.id, column)));
  const matcher = { replace: value => runRules(value, rules) };
  const { cellsByRow, count } = replaceInCells(cells, matcher, '', (column, value) => convertCell(columns[column].type, value));
  if (count > 0) commitRows(rows.map(row => (cellsByRow.has(row.id) ? { ...row, cells: cellsByRow.get(row.id) } : row)));
  return count;
}

function focusedCell() {
  const position = focus.peek();
  const row = position && dataRows.peek()[position.r];
  return row ? row.cells[visibleColumns.peek()[position.c]] ?? '' : '';
}

function previewTable(matcher, keys) {
  currentHit.value = null;
  batchPreview.value = matcher ? { matcher, keys } : null;
}

const tableTarget = {
  hasSelection: () => selected.peek().size > 0,
  prepare(inSelection) {
    cellEdit.commit();
    if (!flushSourceEdits()) return null;
    const keys = inSelection ? new Set(selected.peek()) : null;
    if (keys?.size === 0) {
      showCopyToast(t('replace.no_selection'));
      return null;
    }
    return {
      run: rules => replaceCells(rules, keys),
      focus: () => document.querySelector('.table-view')?.focus({ preventScroll: true }),
      preview: matcher => previewTable(matcher, keys),
      find: findInTable,
      clear: () => previewTable(null),
    };
  },
  getText() {
    const cells = selectedCells();
    return cells.length > 0 ? cells.map(({ row, column }) => row.cells[column] ?? '').join('\n') : focusedCell();
  },
  toggleSource: () => (isBoardView(activeViewOf(activePath.peek())) ? showGridSource() : toggleSourceMode()),
};

const rowTarget = {
  hasSelection: () => false,
  prepare(inSelection) {
    if (inSelection) {
      showCopyToast(t('replace.no_selection'));
      return null;
    }
    if (!rowDetailPanel.flush()) return null;
    const keys = new Set(rowScope.peek());
    return {
      run: rules => replaceCells(rules, keys),
      focus: rowDetailPanel.focus,
      preview: matcher => previewTable(matcher, keys),
      find: rowDetailPanel.find,
      clear: () => previewTable(null),
    };
  },
  getText: rowDetailPanel.text,
  toggleSource: rowDetailPanel.toggleSource,
};

function markdownPreview(editor, inSelection) {
  let matcher = null;
  let current = null;
  return {
    preview(next) {
      matcher = next;
      current = null;
      editor.previewMatches(matcher, inSelection, current);
    },
    find(backward) {
      if (current === null) current = backward ? -1 : 0;
      else current += backward ? -1 : 1;
      current = editor.previewMatches(matcher, inSelection, current);
    },
    clear: () => editor.previewMatches(null),
  };
}

const markdownTarget = ({ editor, toggleSource }) => ({
  hasSelection: editor.hasSelection,
  prepare(inSelection) {
    if (inSelection && !editor.hasSelection()) {
      showCopyToast(t('replace.no_selection'));
      return null;
    }
    return { run: rules => editor.runRules(rules, inSelection), focus: editor.focus, ...markdownPreview(editor, inSelection) };
  },
  getText: editor.getSelectedText,
  toggleSource,
});

export function currentTarget() {
  const markdown = currentMarkdown.peek();
  if (markdown) return markdownTarget(markdown);
  if (rowDetail.peek()) return rowTarget;
  return document.querySelector('.table-view') ? tableTarget : null;
}
