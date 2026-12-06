import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { ButtonLabel } from '../ui/icons.js';
import { setMenuOpen, useTooltip } from '../overlay/tooltip.js';
import { commandHotkeyTexts, matchesCommand } from '../config/hotkeys.js';
import { useDismiss } from './dismiss.js';
export { default as contextMenuCss } from './context-menu.css';

const VIEWPORT_MARGIN = 4;

const menu = signal(null);
let returnFocus = null;

export const contextMenuState = menu;
menu.subscribe(value => setMenuOpen(Boolean(value)));

function resolveItem(item) {
  if (item.submenu) {
    const children = resolveItems(item.submenu);
    return { ...item, children, hotkey: '', disabled: item.disabled || children.length === 0 };
  }
  if (!item.command) return item;
  return { ...item, hotkey: commandHotkeyTexts(item.command).join(' / '), matches: event => matchesCommand(event, item.command) };
}

const SEPARATOR = { separator: true, disabled: true };

const tidySeparators = items => items.filter((item, index) => !item.separator || (index > 0 && !items[index - 1].separator && items.slice(index + 1).some(next => !next.separator)));

const resolveItems = items => tidySeparators((items || []).filter(Boolean)).map(item => (item.separator ? SEPARATOR : resolveItem(item)));

export function openContextMenu({ x, y, items }) {
  const list = resolveItems(items);
  if (list.length === 0) return;
  if (!menu.value) returnFocus = typeof document === 'undefined' ? null : document.activeElement;
  menu.value = { x, y, items: list, activeIndex: -1 };
}

export function closeContextMenu() {
  menu.value = null;
}

export function fitMenuPosition(point, size, viewport) {
  const fit = (start, length, limit) => {
    const flipped = start + length > limit - VIEWPORT_MARGIN ? start - length : start;
    return Math.max(VIEWPORT_MARGIN, Math.min(flipped, limit - length - VIEWPORT_MARGIN));
  };
  return { x: fit(point.x, size.width, viewport.width), y: fit(point.y, size.height, viewport.height) };
}

export function nextEnabledIndex(items, from, step) {
  const count = items.length;
  for (let offset = 1; offset <= count; offset++) {
    const index = (((from + step * offset) % count) + count) % count;
    if (!items[index].disabled) return index;
  }
  return -1;
}

function choose(item) {
  if (!item || item.disabled) return;
  if (item.children) {
    menu.value = { ...menu.value, items: item.children, activeIndex: -1 };
    return;
  }
  closeContextMenu();
  if (returnFocus?.isConnected && returnFocus !== document.body) returnFocus.focus({ preventScroll: true });
  item.onSelect?.();
}

function setActive(index) {
  if (menu.value) menu.value = { ...menu.value, activeIndex: index };
}

const isChooseKey = event => event.key === 'Enter' || event.key === 'Tab';

function hotkeyItem(items, event) {
  for (const item of items) {
    if (item.disabled) continue;
    if (item.matches?.(event)) return item;
    const child = item.children && hotkeyItem(item.children, event);
    if (child) return child;
  }
  return null;
}

function handleKey(event) {
  const current = menu.value;
  if (!current || event.isComposing) return;
  const moves = { ArrowDown: 1, ArrowUp: -1 };
  const active = current.items[current.activeIndex];
  const byHotkey = hotkeyItem(current.items, event);
  if (event.key in moves) {
    setActive(nextEnabledIndex(current.items, current.activeIndex < 0 && moves[event.key] < 0 ? 0 : current.activeIndex, moves[event.key]));
  } else if (byHotkey && (event.ctrlKey || event.metaKey || event.altKey)) {
    choose(byHotkey);
  } else if (event.key === 'Enter' || (isChooseKey(event) && !event.shiftKey && active)) {
    choose(active);
  } else if (event.key === 'Escape') {
    closeContextMenu();
  } else if (byHotkey) {
    choose(byHotkey);
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function useCloseTriggers(menuRef, isOpen) {
  useDismiss(isOpen, { isInside: path => path.includes(menuRef.current), onDismiss: closeContextMenu, viewport: true });
  useEffect(() => {
    if (!isOpen) return undefined;
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen]);
}

function MenuItem({ item, index, active }) {
  const itemRef = useTooltip(() => (itemRef.current?.closest('[data-menu-button-display]')?.dataset.menuButtonDisplay === 'icon' ? item.text : ''));
  return html`
    <button
      type="button"
      ref=${itemRef}
      class=${`global-context-menu-item${active ? ' active' : ''}${item.current ? ' current' : ''}`}
      disabled=${item.disabled}
      role="menuitem"
      aria-label=${item.text}
      aria-current=${item.current ? 'true' : undefined}
      onPointerEnter=${() => !item.disabled && setActive(index)}
      onClick=${() => choose(item)}
    >
      <span class="global-context-menu-label"><${ButtonLabel} icon=${item.icon} image=${item.image} text=${item.text} />${item.children && html`<span class="global-context-menu-arrow" aria-hidden="true">▸</span>`}</span>
      <span class="global-context-menu-hotkey">${item.hotkey || ''}</span>
    </button>
  `;
}

export function ContextMenuHost() {
  const menuRef = useRef(null);
  const current = menu.value;
  const [position, setPosition] = useState(null);
  useCloseTriggers(menuRef, Boolean(current));

  useLayoutEffect(() => {
    if (!current || !menuRef.current) {
      setPosition(null);
      return;
    }
    const { width, height } = menuRef.current.getBoundingClientRect();
    setPosition(fitMenuPosition(current, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
  }, [current?.x, current?.y, current?.items]);

  if (!current) return null;
  const { x, y } = position || current;
  return html`
    <div
      class=${`global-context-menu${position ? ' placed' : ''}`}
      role="menu"
      ref=${menuRef}
      style=${{ left: `${x}px`, top: `${y}px` }}
      onContextMenu=${(event) => event.preventDefault()}
    >
      ${current.items.map((item, index) => (item.separator
        ? html`<div key=${index} class="global-context-menu-separator" role="separator"></div>`
        : html`<${MenuItem} key=${index} item=${item} index=${index} active=${index === current.activeIndex} />`))}
    </div>
  `;
}
