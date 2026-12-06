import { computed, signal } from '@preact/signals';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { SuggestInput } from '@global/controls/suggest-input.js';
import { fileTags, suggestCellValue, suggestSingleValue, toggleCellTags } from './cell-suggest.js';
import { tagLevelClass } from '../cell-format/tag-levels.js';
import { TagOrderHeader, editorText, moveTags, tagOrderOf } from '../cell-format/tag-order.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { table, updateCells, viewFile } from '../document/table.js';
import { checkboxValue, isChecked, cellValue } from '../table/columns.js';
import { nowValues } from '../schema/values.js';
import { t } from '@global/config/locales.js';
import { matchedHotkey } from '@global/config/hotkeys.js';
import { toggleMarker } from './inline-markup.js';
import { findMarkup, toggleFieldMarkup } from './markup-hotkeys.js';
import { RichCellEditor, hasCellEditor } from './rich-cell-editor.js';

export const editing = signal(null);
const editingCell = computed(() => (editing.value ? `${editing.value.rowId}:${editing.value.column}` : ''));
export const editingRowId = computed(() => editing.value?.rowId ?? null);

const columnAt = index => table.value.columns[index];

export const unifyLineBreaks = text => String(text ?? '').replace(/\r\n?/g, '\n');

export function changedValue(type, original, draft) {
  const value = cellValue.normalize(type, draft);
  return unifyLineBreaks(value) === unifyLineBreaks(original) ? original : value;
}

function startEdit(row, column, draft = editorText(columnAt(column)?.type, column, row.cells[column] ?? '')) {
  hideTooltip();
  if (editing.peek() && (editing.peek().rowId !== row.id || editing.peek().column !== column)) commitEdit();
  editing.value = { rowId: row.id, column, draft: columnAt(column)?.type === 'longtext' ? unifyLineBreaks(draft) : draft };
}

export function toggleCheckbox(row, column, cells = []) {
  const value = checkboxValue(!isChecked(row.cells[column]));
  const inSelection = cells.some(cell => cell.row === row && cell.column === column);
  const targets = inSelection ? cells.filter(cell => cell.row && columnAt(cell.column)?.type === 'checkbox') : [{ row, column }];
  updateCells(targets.map(cell => ({ rowId: cell.row.id, column: cell.column, value })));
}

function commitEdit() {
  const current = editing.value;
  if (!current) return;
  editing.value = null;
  const row = table.value.rows.find(item => item.id === current.rowId);
  if (!row) return;
  const value = changedValue(columnAt(current.column)?.type, row.cells[current.column], current.draft);
  updateCells([{ rowId: current.rowId, column: current.column, value }]);
}

function cancelEdit() {
  editing.value = null;
}

export function clearCells(cells) {
  updateCells(cells.map(({ row, column }) => ({ rowId: row.id, column, value: '' })));
}

export const isEditingCell = (row, column) => editingCell.value === `${row.id}:${column}`;

export function placeCaretAtEnd(element) {
  element.focus();
  if (typeof element.setSelectionRange === 'function') {
    const end = element.value.length;
    element.setSelectionRange(end, end);
  }
}

const MARKERS = { 'markdown.bold': '**', 'markdown.italic': '_' };

function applyMarker(input, marker) {
  const { from, to, insert, start, end } = toggleMarker(input.value, input.selectionStart, input.selectionEnd, marker);
  input.setSelectionRange(from, to);
  if (insert) document.execCommand('insertText', false, insert);
  else document.execCommand('delete');
  input.setSelectionRange(start, end);
}

const NOW_CHOICES = ['datetime', 'date', 'time'];

function suggestNow(text) {
  if (text.trim() !== '') return { start: 0, items: [] };
  const values = nowValues();
  return { start: 0, items: NOW_CHOICES.map(kind => ({ kind, label: t(`cell.now_${kind}`), note: values[kind], insert: values[kind] })) };
}

export function applyTextHotkey(event, type) {
  const markup = findMarkup(event);
  const marker = (type === 'text' || type === 'longtext') && !event.isComposing && matchedHotkey(event, Object.keys(MARKERS));
  if (!markup && !marker) return false;
  event.preventDefault();
  if (markup) toggleFieldMarkup(event.currentTarget, markup);
  else applyMarker(event.currentTarget, MARKERS[marker]);
  return true;
}

const withTagLevels = (suggestion, columnIndex) => ({ ...suggestion, items: suggestion.items.map(item => ({ ...item, labelClass: tagLevelClass(columnIndex, item.label) })) });

const isRichType = type => type === 'text' || type === 'longtext';

export function CellInput({ column, columnIndex, value, onChange, inputRef, inputProps, rich }) {
  const type = column.type;
  const [richReady] = useState(hasCellEditor);
  if (richReady && isRichType(type)) return html`<${RichCellEditor} type=${type} value=${value} onChange=${onChange} getPath=${() => viewFile.peek()} ...${rich} />`;
  const common = { ...inputProps, 'data-type': type, value };
  if (type === 'select' || type === 'multiselect' || type === 'date') {
    const shared = { ...common, className: 'cell-suggest', inputClass: 'cell-editor', inputRef, onChange };
    if (type === 'date') return html`<${SuggestInput} ...${shared} closeOnAccept=${true} suggest=${suggestNow} />`;
    const ordering = {
      header: refresh => html`<${TagOrderHeader} columnIndex=${columnIndex} onReset=${refresh} />`,
      onReorder: (moved, target, before) => moveTags(columnIndex, moved, target, before),
    };
    const suggestWith = suggestion => text => withTagLevels(suggestion(text, column, table.value.rows, columnIndex, tagOrderOf(columnIndex)), columnIndex);
    if (type === 'select') return html`<${SuggestInput} ...${shared} ...${ordering} closeOnAccept=${true} suggest=${suggestWith(suggestSingleValue)} />`;
    const toggle = (text, tags, enabled) => toggleCellTags(text, tags, enabled, fileTags(column, table.value.rows, columnIndex), tagOrderOf(columnIndex));
    return html`<${SuggestInput} ...${shared} ...${ordering} keepOpen=${true} suggest=${suggestWith(suggestCellValue)} onToggle=${toggle} />`;
  }
  const typed = { ...common, ref: inputRef, class: 'cell-editor', onInput: event => onChange(event.currentTarget.value) };
  if (type === 'longtext') return html`<textarea ...${typed}></textarea>`;
  return html`<input ...${typed} type="text" inputmode=${type === 'number' ? 'decimal' : undefined} />`;
}

export function CellEditor({ column, onDone }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (ref.current) placeCaretAtEnd(ref.current);
  }, []);

  const setDraft = value => (editing.value = { ...editing.value, draft: value });
  const finish = (commit) => {
    if (commit) commitEdit();
    else cancelEdit();
    onDone?.();
  };
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.isComposing || applyTextHotkey(event, column.type)) return;
    if (event.key === 'Enter' && !(column.type === 'longtext' && event.shiftKey)) {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  };
  const commitIfCurrent = () => editing.value && commitEdit();
  const onRichKey = (event) => {
    const breaksLine = column.type === 'longtext' && event.shiftKey;
    const commits = event.key === 'Tab' || (event.key === 'Enter' && !breaksLine && !event.ctrlKey && !event.metaKey);
    if (!commits && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(commits);
  };
  const rich = { onKey: onRichKey, onBlur: commitIfCurrent, autoFocus: true };
  const inputProps = {
    onKeyDown,
    onBlur: commitIfCurrent,
    onMouseDown: event => event.stopPropagation(),
    onContextMenu: event => event.stopPropagation(),
  };
  return html`<${CellInput} column=${column} columnIndex=${editing.value?.column} value=${editing.value?.draft ?? ''} onChange=${setDraft} inputRef=${ref} inputProps=${inputProps} rich=${rich} />`;
}

export const cellEdit = {
  start: startEdit,
  commit: commitEdit,
  cancel: cancelEdit,
};
