import { computed, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

export const emptySelection = () => ({ base: new Set(), range: new Set(), anchor: null });

export const selectedKeys = (state) => new Set([...state.base, ...state.range]);

export const commitRange = (state) => ({ base: selectedKeys(state), range: new Set(), anchor: state.anchor });

export function assignSet(target, source) {
  const items = [...source];
  target.clear();
  items.forEach(item => target.add(item));
  return target;
}

const keyList =(keys) => (Array.isArray(keys) ? keys : [keys]);

function toggleKeys(base, keys) {
  const next = new Set(base);
  const hasAny = keys.some(key => next.has(key));
  keys.forEach(key => (hasAny ? next.delete(key) : next.add(key)));
  return next;
}

export function selectRange(state, target, { ctrl = false, rangeBetween }) {
  return {
    base: ctrl ? state.base : new Set(),
    range: new Set(rangeBetween(state.anchor, target)),
    anchor: state.anchor
  };
}

export function clickSelection(state, keys, { ctrl = false, shift = false } = {}, options = {}) {
  const list = keyList(keys);
  const target = list[list.length - 1];
  const anchor = options.anchor ?? target;
  if (shift && state.anchor !== null && options.rangeBetween) {
    return selectRange(state, options.target ?? target, { ctrl, rangeBetween: options.rangeBetween });
  }
  if (ctrl) {
    return { base: toggleKeys(commitRange(state).base, list), range: new Set(), anchor };
  }
  const selected = selectedKeys(state);
  const keep = options.keep ?? list.some(key => selected.has(key));
  if (keep) return state;
  return { base: new Set(list), range: new Set(), anchor };
}

export function listRange(orderedKeys) {
  return (from, to) => {
    const start = orderedKeys.indexOf(from);
    const end = orderedKeys.indexOf(to);
    if (start === -1 || end === -1) return end === -1 ? [] : [to];
    return orderedKeys.slice(Math.min(start, end), Math.max(start, end) + 1);
  };
}

export const DRAG_THRESHOLD = 4;

export function pressSelection(event, { isSelected, click, onTap, canDrag, onDragStart, onDragMove, onDrop, onEnd, target = window }) {
  if (event.button !== 0) return null;
  const modifiers = { ctrl: Boolean(event.ctrlKey || event.metaKey), shift: Boolean(event.shiftKey) };
  const wasSelected = isSelected();
  if (!wasSelected || modifiers.ctrl || modifiers.shift) click(modifiers);
  if (modifiers.ctrl || modifiers.shift) return null;
  const start = { x: event.clientX, y: event.clientY };
  const draggable = Boolean(onDragStart || onDragMove || onDrop);
  let dragging = false;
  let blocked = false;
  let active = true;
  const onMove = (moveEvent) => {
    if (moveEvent.buttons === 0) {
      stop();
      return;
    }
    if (blocked || !draggable) return;
    if (!dragging) {
      if (Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < DRAG_THRESHOLD) return;
      if (canDrag && canDrag() === false) {
        blocked = true;
        return;
      }
      dragging = true;
      onDragStart?.(moveEvent);
    }
    onDragMove?.(moveEvent);
  };
  const detach = () => {
    if (!active) return false;
    active = false;
    target.removeEventListener('pointermove', onMove, true);
    target.removeEventListener('pointerup', onUp, true);
    target.removeEventListener('pointercancel', stop, true);
    target.removeEventListener('blur', stop);
    return true;
  };
  const stop = () => {
    if (detach()) onEnd?.();
  };
  const onUp = (upEvent) => {
    if (!detach()) return;
    if (dragging) onDrop?.(upEvent);
    else onTap?.(wasSelected);
    onEnd?.();
  };
  target.addEventListener('pointermove', onMove, true);
  target.addEventListener('pointerup', onUp, true);
  target.addEventListener('pointercancel', stop, true);
  target.addEventListener('blur', stop);
  return stop;
}

export function usePressSelection() {
  const stopRef = useRef(null);
  useEffect(() => () => stopRef.current?.(), []);
  return (event, actions) => {
    stopRef.current?.();
    const stop = pressSelection(event, {
      ...actions,
      onEnd: () => {
        if (stopRef.current === stop) stopRef.current = null;
        actions.onEnd?.();
      }
    });
    stopRef.current = stop;
  };
}

export function createSelection({ rangeBetween } = {}) {
  const state = signal(emptySelection());
  const selected = computed(() => selectedKeys(state.value));
  const anchor = computed(() => state.value.anchor);
  return {
    state,
    selected,
    anchor,
    isSelected: (key) => selected.value.has(key),
    click(key, modifiers = {}, options = {}) {
      state.value = clickSelection(state.value, key, modifiers, { rangeBetween, ...options });
    },
    replace(keys) {
      const list = [...keys];
      state.value = { base: new Set(list), range: new Set(), anchor: list[list.length - 1] ?? null };
    },
    clear() {
      state.value = emptySelection();
    },
    selectAll(keys) {
      state.value = { base: new Set(keys), range: new Set(), anchor: state.value.anchor };
    }
  };
}
