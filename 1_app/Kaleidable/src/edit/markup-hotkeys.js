import { signal } from '@preact/signals';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { applyEdits } from '../convert/source-scan.js';
import { toggleMarkup } from './markup-toggle.js';

const HOTKEY_CATEGORY = 'markup';
const CELL_FIELDS = '.md-table-input, .cell-editor[data-type="text"], .cell-editor[data-type="longtext"]';
const MATH_FIELD = '.math-popover-field math-field';

const markups = signal([]);

export function initMarkups(definitions) {
  markups.value = definitions || [];
}

function isEditingText(target) {
  if (target?.matches?.(CELL_FIELDS) || target?.closest?.(`.rich-cell-editor .cm-content, ${MATH_FIELD}`)) return true;
  return Boolean(target?.closest?.('.markdown-editor .cm-content')) && !target.closest('.md-table');
}

export const markupList = () => markups.peek();

export function findMarkup(event) {
  if (event.isComposing || !isEditingText(event.target)) return null;
  return markups.value.find(({ action }) => matchesHotkey(event, `${HOTKEY_CATEGORY}.${action}`)) ?? null;
}

export function toggleFieldMarkup(field, markup) {
  const { changes, from, to } = toggleMarkup(field.value, field.selectionStart, field.selectionEnd, markup);
  if (changes.length === 0) return;
  const start = Math.min(...changes.map(change => change.from));
  const end = Math.max(...changes.map(change => change.to));
  const inside = changes.map(change => ({ ...change, from: change.from - start, to: change.to - start }));
  const { text } = applyEdits(field.value.slice(start, end), inside);
  field.setSelectionRange(start, end);
  if (text) document.execCommand('insertText', false, text);
  else if (start !== end) document.execCommand('delete');
  field.setSelectionRange(from, to);
}
