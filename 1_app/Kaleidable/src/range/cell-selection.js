import { computed, signal } from '@preact/signals';
import { clickSelection, commitRange, emptySelection, selectRange, selectedKeys } from '@global/list/selection.js';

const spanned = (length, make) => Array.from({ length }, (_, offset) => make(offset));

export function selectionEdges({ r, c, rs = 1, cs = 1 }, has) {
  const open = positions => positions.some(position => !has(position));
  return [
    open(spanned(cs, x => ({ r: r - 1, c: c + x }))) && 'sel-border-top',
    open(spanned(cs, x => ({ r: r + rs, c: c + x }))) && 'sel-border-bottom',
    open(spanned(rs, y => ({ r: r + y, c: c - 1 }))) && 'sel-border-left',
    open(spanned(rs, y => ({ r: r + y, c: c + cs }))) && 'sel-border-right',
  ].filter(Boolean).join(' ');
}

export function createCellSelection({ size, keyAt }) {
  const selection = signal(emptySelection());
  const focus = signal(null);
  const selected = computed(() => selectedKeys(selection.value));

  const clamp = ({ r, c }) => ({
    r: Math.max(0, Math.min(size().rows - 1, r)),
    c: Math.max(0, Math.min(size().columns - 1, c)),
  });

  function rectangle(from, to) {
    if (!from || !to) return [];
    const keys = [];
    for (let r = Math.min(from.r, to.r); r <= Math.max(from.r, to.r); r++) {
      for (let c = Math.min(from.c, to.c); c <= Math.max(from.c, to.c); c++) {
        const key = keyAt({ r, c });
        if (key) keys.push(key);
      }
    }
    return keys;
  }

  function clear() {
    selection.value = emptySelection();
    focus.value = null;
  }

  function clickCell(position, { ctrl = false, shift = false } = {}) {
    const state = selection.value;
    if (shift && state.anchor) selection.value = selectRange(state, position, { ctrl, rangeBetween: rectangle });
    else selection.value = clickSelection(state, keyAt(position), { ctrl }, { anchor: position, keep: false });
    focus.value = position;
  }

  function moveFocus([deltaRow, deltaCol], { shift = false, ctrl = false } = {}) {
    if (!focus.value || size().rows === 0) return null;
    const next = clamp({ r: focus.value.r + deltaRow, c: focus.value.c + deltaCol });
    if (shift) {
      const anchor = selection.value.anchor || focus.value;
      selection.value = selectRange({ ...selection.value, anchor }, next, { ctrl, rangeBetween: rectangle });
      focus.value = next;
    } else if (ctrl) {
      selection.value = { ...commitRange(selection.value), anchor: next };
      focus.value = next;
    } else {
      clickCell(next);
    }
    return next;
  }

  function clickLine(from, to, anchorOf, { ctrl = false, shift = false }) {
    const state = selection.value;
    if (shift && state.anchor) selection.value = selectRange({ ...state, anchor: anchorOf(state.anchor) }, to, { ctrl, rangeBetween: rectangle });
    else selection.value = clickSelection(state, rectangle(from, to), { ctrl }, { anchor: from, keep: false });
    focus.value = from;
  }

  function clickRow(r, modifiers = {}) {
    clickLine({ r, c: 0 }, { r, c: size().columns - 1 }, anchor => ({ r: anchor.r, c: 0 }), modifiers);
  }

  function clickColumn(c, modifiers = {}) {
    const { rows } = size();
    if (rows > 0) clickLine({ r: 0, c }, { r: rows - 1, c }, anchor => ({ r: 0, c: anchor.c }), modifiers);
  }

  function replace(keys, anchor = selection.value.anchor) {
    selection.value = { base: new Set(keys), range: new Set(), anchor };
  }

  return { selection, focus, selected, clear, clickCell, moveFocus, clickRow, clickColumn, replace, rectangle };
}
