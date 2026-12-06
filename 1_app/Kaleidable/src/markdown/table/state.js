import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { hotkeyText, matchesHotkey } from '@global/config/hotkeys.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { arrowDelta } from '@global/tabs/selection.js';
import { showCopyToast } from '../../environment/dom.js';
import { createCellSelection } from '../../range/cell-selection.js';
import { clipboardMatrix, readClipboard, selectionData, writeClipboard } from '../../range/clipboard-data.js';
import { movedOrder } from '../../structure/boundary.js';
import { convertItems } from './convert.js';
import { selectionSource } from './html-source.js';
import { sortedRowsBy } from './sort.js';
import { copiedOrder } from './source.js';

export const HEADER = 0;

const ALIGN_ITEMS = [['left', 'alignLeft', 'align_left'], ['center', 'alignCenter', 'align_center'], ['right', 'alignRight', 'align_right'], ['', 'x', 'align_none']];
const ascending = (a, b) => a - b;
const keyOf = ({ r, c }) => `${r}:${c}`;
const positionOf = (key) => {
  const [r, c] = key.split(':').map(Number);
  return { r, c };
};
const range = length => Array.from({ length }, (_, index) => index);
const reportClipboardError = error => showCopyToast(t('clipboard.access_failed', { error: error?.message || String(error) }));

export function createGridState(model, actions) {
  let entry = 0;
  const table = () => grid.model.peek().table;
  const size = () => ({ rows: table().rows.length, columns: table().columns });
  const exists = ({ r, c }) => r >= 0 && c >= 0 && r < size().rows && c < size().columns;
  const ownerOf = ({ r, c }) => table().ownerOf?.(r, c) ?? { r, c, rs: 1, cs: 1 };
  const ownerKey = position => (exists(position) ? keyOf(ownerOf(position)) : null);
  const cells = createCellSelection({ size, keyAt: ownerKey });
  const has = position => exists(position) && cells.selected.value.has(ownerKey(position));
  const textAt = ({ r, c }) => table().rows[r].cells[c]?.text ?? '';
  const selectedCells = () => [...cells.selected.value].map(positionOf).filter(exists).sort((a, b) => a.r - b.r || a.c - b.c);
  const spannedLines = (positions, start, span) => [...new Set(positions.map(ownerOf).flatMap(owner => range(owner[span]).map(offset => owner[start] + offset)))].sort(ascending);
  const touchedRows = () => spannedLines(selectedCells(), 'r', 'rs');
  const bodyRows = () => touchedRows().filter(r => r !== HEADER);
  const allPositions = () => range(size().rows).flatMap(r => range(size().columns).map(c => ({ r, c })));

  const isRowSelected = r => range(size().columns).every(c => has({ r, c }));
  const isColumnSelected = c => range(size().rows).every(r => has({ r, c }));
  const isAllSelected = () => allPositions().every(has);
  const selectedColumns = () => range(size().columns).filter(isColumnSelected);

  function selectedSource() {
    const { rows } = grid.model.value.table;
    const positions = selectedCells().filter(({ r, c }) => r < rows.length && c < grid.model.value.table.columns);
    if (positions.length === 0) return null;
    const columns = spannedLines(positions, 'c', 'cs');
    const body = spannedLines(positions, 'r', 'rs').filter(r => r !== HEADER);
    const keys = new Set(positions.map(keyOf));
    const cellText = cell => cell?.markdown ?? cell?.raw ?? '';
    const line = (r, isIncluded) => `| ${columns.map(c => (isIncluded({ r, c }) ? cellText(rows[r].cells[c]) : '')).join(' | ')} |`;
    const text = [
      line(HEADER, () => true),
      `| ${columns.map(() => '---').join(' | ')} |`,
      ...body.map(r => line(r, position => keys.has(keyOf(position)))),
    ].join('\n');
    return { text, rows: body.length, columns: columns.length };
  }

  function selectPositions(positions, first) {
    cells.replace(positions.map(ownerKey).filter(Boolean), first);
    cells.focus.value = first;
  }

  const selectRows = rows => selectPositions(rows.flatMap(r => range(size().columns).map(c => ({ r, c }))), { r: Math.min(...rows), c: 0 });
  const selectColumns = columns => selectPositions(columns.flatMap(c => range(size().rows).map(r => ({ r, c }))), { r: HEADER, c: Math.min(...columns) });

  const focusRoot = () => grid.root?.focus({ preventScroll: true });

  function startEditing(r, c, caret = 'end') {
    const { rows, columns } = size();
    const owner = ownerOf({ r: Math.min(Math.max(r, 0), rows - 1), c: Math.min(Math.max(c, 0), columns - 1) });
    grid.active.value = { r: owner.r, c: owner.c, caret, entry: ++entry };
    return grid.active.peek();
  }

  function isEditing(r, c) {
    const active = grid.active.peek();
    if (!active || !exists({ r, c })) return false;
    const owner = ownerOf({ r, c });
    return active.r === owner.r && active.c === owner.c;
  }

  function edit(r, c, caret) {
    if (grid.root?.contains(document.activeElement)) focusRoot();
    const cell = startEditing(r, c, caret);
    cells.clickCell({ r: cell.r, c: cell.c });
    actions.reveal(cell.r, cell.c);
  }

  let renameQueue = [];

  function startRename(columns) {
    renameQueue = columns.slice(1);
    edit(HEADER, columns[0]);
  }

  function enterFrom(cell) {
    if (cell.r === HEADER && renameQueue.length > 0) {
      edit(HEADER, renameQueue.shift());
      return;
    }
    renameQueue = [];
    go(cell.r + 1, cell.c);
  }

  function stopEditing(cell) {
    if (grid.active.peek()?.entry === cell.entry) grid.active.value = null;
  }

  function leave(direction) {
    cells.clear();
    actions.leave(direction);
  }

  function beyond(from, { r, c }) {
    const owner = ownerOf(from);
    const pass = (target, start, span) => {
      if (target === from[start]) return target;
      return target > from[start] ? Math.max(target, owner[start] + owner[span]) : Math.min(target, owner[start] - 1);
    };
    return { r: pass(r, 'r', 'rs'), c: pass(c, 'c', 'cs') };
  }

  function go(r, c, caret) {
    const active = grid.active.peek();
    const target = active ? beyond(active, { r, c }) : { r, c };
    if (target.r < 0) leave(-1);
    else if (target.r >= size().rows) leave(1);
    else edit(target.r, target.c, caret);
  }

  function step(direction, { append = false } = {}) {
    const { rows, columns } = size();
    const from = ownerOf(grid.active.value ?? cells.focus.value);
    const positionAt = index => ({ r: Math.floor(index / columns), c: ((index % columns) + columns) % columns });
    const startsCell = position => keyOf(ownerOf(position)) === keyOf(position);
    let index = from.r * columns + from.c + direction;
    while (index >= 0 && index < rows * columns && !startsCell(positionAt(index))) index += direction;
    if (index < 0) return leave(-1);
    if (index >= rows * columns) {
      if (!append) return leave(1);
      actions.changeRows('insert', rows);
    }
    const next = positionAt(index);
    return edit(next.r, next.c, append || direction < 0 ? 'end' : 'start');
  }

  function moveFocus(delta, modifiers) {
    const focus = cells.focus.value;
    const target = beyond(focus, { r: focus.r + delta[0], c: focus.c + delta[1] });
    if (!modifiers.shift && !modifiers.ctrl && (target.r < 0 || target.r >= size().rows)) {
      leave(target.r < 0 ? -1 : 1);
      return;
    }
    const position = cells.moveFocus([target.r - focus.r, target.c - focus.c], modifiers);
    if (position) actions.reveal(position.r, position.c);
  }

  const write = edits => actions.changeCells('write', edits);
  const clearCells = positions => write(positions.map(position => ({ ...position, text: '' })));

  const change = {
    row: { run: actions.changeRows, selected: () => bodyRows().filter(isRowSelected), select: selectRows, count: () => size().rows },
    column: { run: actions.changeColumns, selected: selectedColumns, select: selectColumns, count: () => size().columns },
  };

  function allows(kind, order) {
    if (table().allows?.(kind, order) !== false) return true;
    showCopyToast(t('markdown.merge_blocks'));
    return false;
  }

  function moveLines(kind, indices, boundary) {
    const { run, select, count } = change[kind];
    const order = movedOrder(count(), indices, boundary);
    if (!order || !allows(kind, order)) return;
    run('move', indices, boundary);
    select(indices.map(index => order.indexOf(index)).sort(ascending));
    showCopyToast(t(`${kind}.moved`, { count: indices.length }));
  }

  function duplicateLines(kind, indices) {
    if (indices.length === 0 || !allows(kind, copiedOrder(change[kind].count(), indices))) return;
    change[kind].run('duplicate', indices);
    const start = Math.max(...indices) + 1;
    change[kind].select(range(indices.length).map(offset => start + offset));
  }

  function removeLines(kind, indices) {
    if (indices.length === 0) return;
    cells.clear();
    change[kind].run('remove', indices);
  }

  function insertLine(kind, boundary) {
    change[kind].run('insert', boundary);
    if (kind === 'column') edit(HEADER, boundary);
    else {
      selectRows([boundary]);
      focusRoot();
    }
  }

  function deleteWholeLines() {
    const columns = selectedColumns();
    if (columns.length > 0 && columns.length < size().columns) {
      removeLines('column', columns);
      return true;
    }
    const rows = touchedRows().filter(isRowSelected);
    const isCovered = cell => spannedLines([cell], 'r', 'rs').some(r => rows.includes(r));
    if (rows.length === 0 || rows.includes(HEADER) || !selectedCells().every(isCovered)) return false;
    removeLines('row', rows);
    return true;
  }

  function deleteSelection() {
    if (isAllSelected()) actions.removeTable();
    else if (!deleteWholeLines()) clearCells(selectedCells());
  }

  function duplicateSelection() {
    const columns = selectedColumns();
    if (columns.length > 0) duplicateLines('column', columns);
    else duplicateLines('row', bodyRows().filter(isRowSelected));
  }

  function copied() {
    const positions = selectedCells();
    const data = selectionData(positions, textAt);
    if (!data) return null;
    if (positions.length === 1) return { ...data, plain: textAt(positions[0]) };
    if (table().kind !== 'html') return { ...data, plain: selectedSource().text };
    const source = selectionSource(table().model, positions);
    return { ...data, plain: source, html: source };
  }

  async function copyToClipboard(cut) {
    const positions = selectedCells();
    const data = copied();
    if (!data) return;
    try {
      await writeClipboard(data);
    } catch (error) {
      reportClipboardError(error);
      return;
    }
    if (cut) clearCells(positions);
    showCopyToast(t(cut ? 'clipboard.cut_rows' : 'clipboard.copied_rows', { count: data.rows }));
  }

  function paste(matrix) {
    const positions = selectedCells();
    const start = cells.focus.value ?? positions[0];
    if (matrix.length === 0 || !start) return;
    const fills = matrix.length === 1 && matrix[0].length === 1 && positions.length > 1;
    const { columns } = size();
    const edits = fills
      ? positions.map(position => ({ ...position, text: matrix[0][0] }))
      : matrix.flatMap((values, offset) => values.map((text, index) => ({ r: start.r + offset, c: start.c + index, text }))).filter(({ c }) => c < columns);
    write(edits);
    showCopyToast(t('clipboard.wrote_rows', { count: new Set(edits.map(({ r }) => r)).size, keys: hotkeyText('edit.undo') }));
  }

  async function pasteFromClipboard() {
    try {
      paste(await readClipboard());
    } catch (error) {
      reportClipboardError(error);
    }
  }

  function onClipboard(event) {
    if (!grid.root || document.activeElement !== grid.root) return;
    event.stopPropagation();
    if (event.type === 'paste') {
      event.preventDefault();
      paste(clipboardMatrix(event.clipboardData?.getData('text/html'), event.clipboardData?.getData('text/plain')));
      return;
    }
    const positions = selectedCells();
    const data = copied();
    if (!data) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', data.plain);
    event.clipboardData?.setData('text/html', data.html);
    if (event.type === 'cut') clearCells(positions);
    showCopyToast(t(event.type === 'cut' ? 'clipboard.cut_rows' : 'clipboard.copied_rows', { count: data.rows }));
  }

  const clipboardActions = { copy: () => copyToClipboard(false), cut: () => copyToClipboard(true), paste: pasteFromClipboard };

  function changeSpans(name) {
    const positions = selectedCells();
    const first = positions[0];
    actions.changeCells(name, positions);
    cells.clickCell({ r: first.r, c: first.c });
    focusRoot();
  }

  function spanItems() {
    if (table().kind !== 'html') return [];
    const positions = selectedCells();
    const spanned = positions.map(ownerOf).some(owner => owner.rs > 1 || owner.cs > 1);
    return [
      { icon: 'layoutGrid', text: t('markdown.merge_cells'), disabled: positions.length < 2, onSelect: () => changeSpans('merge') },
      { icon: 'table', text: t('markdown.split_cells'), disabled: !spanned, onSelect: () => changeSpans('split') },
    ];
  }

  const historyItems = () => [
    { icon: 'undo2', text: t('edit.undo'), command: 'edit.undo', onSelect: actions.undo },
    { icon: 'redo2', text: t('edit.redo'), command: 'edit.redo', onSelect: actions.redo },
  ];

  function selectionItems() {
    return [
      ...editMenuItems(
        { count: selectedCells().length, copy: true, cut: true, paste: true, delete: true },
        { ...clipboardActions, delete: deleteSelection },
      ),
      ...spanItems(),
      ...historyItems(),
      ...convertItems({ kind: table().kind ?? 'md', text: table().text, replace: actions.replaceBlock }),
    ];
  }

  function cellItems(position) {
    if (!has(position)) cells.clickCell(position);
    return selectionItems();
  }

  function rowItems(index) {
    if (index === HEADER) {
      selectAll();
      return selectionItems();
    }
    if (!isRowSelected(index)) cells.clickRow(index);
    const rows = bodyRows().filter(isRowSelected);
    return [
      ...editMenuItems(
        { count: rows.length, copy: true, cut: true, paste: true, duplicate: true, delete: true },
        { ...clipboardActions, duplicate: () => duplicateLines('row', rows), delete: deleteSelection },
      ),
      ...spanItems(),
      ...historyItems(),
    ];
  }

  function sortBy(columns, direction) {
    const values = columns.map(column => table().rows.slice(1).map(row => row.cells[column]?.text ?? ''));
    const order = sortedRowsBy(values, direction);
    if (allows('row', order)) actions.changeRows('arrange', order);
  }

  function headerItems(position) {
    const chosen = isColumnSelected(position.c);
    const owner = ownerOf(position);
    const picked = owner.rs > 1 || owner.cs > 1 || (has(position) && selectedCells().length > 1);
    if (table().kind === 'html' && !chosen && picked) return cellItems(position);
    return columnItems(position.c, { spans: chosen });
  }

  function columnItems(index, { spans = true } = {}) {
    if (!isColumnSelected(index)) cells.clickColumn(index);
    const columns = selectedColumns();
    const { aligns } = table();
    const aligning = ALIGN_ITEMS.filter(([align]) => columns.some(column => aligns[column] !== align))
      .map(([align, icon, text]) => ({ icon, text: t(`markdown.${text}`), onSelect: () => actions.changeColumns('align', columns, align) }));
    return [
      ...editMenuItems(
        { count: columns.length, rename: true, copy: true, cut: true, paste: true, duplicate: true, delete: true },
        { ...clipboardActions, startRename: () => startRename(columns), duplicate: () => duplicateLines('column', columns), delete: deleteSelection },
      ),
      ...(spans ? spanItems() : []),
      ...historyItems(),
      { icon: 'arrowUpNarrowWide', text: t('column.sort_asc'), onSelect: () => sortBy(columns, 'asc') },
      { icon: 'arrowDownWideNarrow', text: t('column.sort_desc'), onSelect: () => sortBy(columns, 'desc') },
      ...aligning,
    ];
  }

  const selectAll = () => selectPositions(allPositions(), { r: HEADER, c: 0 });

  function replaceText(position, text) {
    actions.editCell(position.r, position.c, text);
    edit(position.r, position.c);
  }

  function structureCommand(event) {
    const columns = selectedColumns();
    if (matchesHotkey(event, 'tree.rename') && columns.length > 0) return () => startRename(columns);
    if (matchesHotkey(event, 'tree.duplicate')) return duplicateSelection;
    if (matchesHotkey(event, 'tree.delete') && selectedCells().length > 0) return deleteSelection;
    return null;
  }

  function commandOf(event) {
    if (event.key === 'Escape') return () => leave(1);
    const focus = cells.focus.value;
    const ctrl = event.ctrlKey || event.metaKey;
    const delta = event.altKey ? null : arrowDelta(event.key, 2);
    if (delta && focus) return () => moveFocus(delta, { shift: event.shiftKey, ctrl });
    const command = structureCommand(event);
    if (command) return command;
    if (!focus || ctrl || event.altKey) return null;
    if (event.key === 'Tab') return () => step(event.shiftKey ? -1 : 1, { append: true });
    if (event.key === 'Enter') return () => edit(focus.r, focus.c);
    if (event.key === 'Backspace') return () => clearCells(selectedCells());
    if (event.key === ' ') return () => edit(focus.r, focus.c);
    return event.key.length === 1 ? () => replaceText(focus, event.key) : null;
  }

  function update(next) {
    grid.model.value = next;
    const active = grid.active.peek();
    if (active && !exists(active)) startEditing(active.r, active.c);
    const keys = [...cells.selected.peek()];
    const focus = cells.focus.peek();
    const isCell = key => ownerKey(positionOf(key)) === key;
    if (keys.every(isCell) && (!focus || exists(focus))) return;
    cells.replace(keys.filter(isCell), null);
    cells.focus.value = focus && exists(focus) ? focus : null;
  }

  const grid = {
    root: null,
    model: signal(model),
    active: signal(null),
    hover: signal(null),
    drop: signal(null),
    pressed: null,
    actions,
    cells,
    hasCell: has,
    selectedPositions: selectedCells,
    ownerOf,
    isOnlyCell: position => cells.selected.peek().size === 1 && cells.selected.peek().has(keyOf(position)),
    lines: {
      row: { isSelected: isRowSelected, click: cells.clickRow, items: rowItems },
      column: { isSelected: isColumnSelected, click: cells.clickColumn, items: columnItems },
    },
    selectedSource,
    selectAll,
    selectionItems,
    cellItems,
    headerItems,
    applyModel: next => actions.changeCells('replace', next),
    selectedLines: kind => change[kind].selected(),
    moveLines,
    insertLine,
    focusRoot,
    edit,
    isEditing,
    stopEditing,
    finishEditing: focusRoot,
    go,
    enterFrom,
    step,
    commandOf,
    onClipboard,
    update,
  };
  return grid;
}
