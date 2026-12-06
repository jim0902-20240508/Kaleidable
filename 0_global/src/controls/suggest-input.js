import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { createSelection, listRange, usePressSelection } from '../list/selection.js';
import { ListRow } from './item.js';
import { moveFloating, placeFloating, showOnTop } from '../overlay/floating.js';
import { dropTargetAt } from '../list/sortable-list.js';
export { default as suggestInputCss } from './suggest-input.css';

const LIST_GAP = 2;
const NO_SELECTION = -1;

export function nextSuggestionIndex(active, count, step) {
  if (active < 0) return step > 0 ? 0 : count - 1;
  return (active + step + count) % count;
}

const insertSuggestion = (text, start, item) => text.slice(0, start) + item.insert;

function placeList(list) {
  const anchor = list.parentElement.getBoundingClientRect();
  list.style.minWidth = `${anchor.width / (list.currentCSSZoom || 1)}px`;
  moveFloating(list, (size, viewport) => placeFloating(anchor, size, viewport, { gap: LIST_GAP }));
}

function scrollItemIntoList(list, item) {
  if (!item) return;
  const top = item.offsetTop - (list.querySelector('.suggest-header')?.offsetHeight ?? 0);
  const bottom = item.offsetTop + item.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

function keepInputFocus(event) {
  event.preventDefault();
  event.stopPropagation();
}

function stopPointer(event) {
  event.stopPropagation();
}

export function toggleTargets(items, item, selected) {
  const labels = selected.has(item.label) ? items.map(({ label }) => label).filter(label => selected.has(label)) : [item.label];
  return { labels, enabled: !item.checked };
}

const optionClass = (...names) => names.filter(Boolean).join(' ');

function ToggleRow({ item, index, active, items, selection, onToggle, numberProps, dropClass }) {
  const press = usePressSelection();
  const onPointerDown = event => press(event, {
    isSelected: () => selection.isSelected(item.label),
    click: modifiers => selection.click(item.label, modifiers, { rangeBetween: listRange(items.map(({ label }) => label)) }),
    onTap: () => onToggle(item.label),
  });
  return html`
    <${ListRow}
      as="li"
      role="checkbox"
      aria-checked=${item.checked ? 'true' : 'false'}
      data-index=${index}
      className=${optionClass(active && 'active', dropClass)}
      number=${index + 1}
      numberProps=${numberProps}
      selected=${selection.isSelected(item.label)}
      disabled=${!item.checked}
      onPointerDown=${onPointerDown}
    ><span class=${`suggest-label ${item.labelClass || ''}`}>${item.label}</span></${ListRow}>
  `;
}

function SuggestItem({ item, index, active, onAccept, numberProps, selected, dropClass }) {
  const onMouseDown = (event) => {
    keepInputFocus(event);
    onAccept(item);
  };
  const content = html`
    ${item.icon && html`<span class="suggest-icon">${item.icon}</span>`}
    <span class=${`suggest-label ${item.labelClass || ''}`}>${item.label}</span>
    ${item.note && html`<span class="suggest-note">${item.note}</span>`}
  `;
  return html`<${ListRow} as="li" data-index=${index} className=${optionClass('numbered', active && 'active', dropClass)} number=${index + 1} numberProps=${numberProps} selected=${selected} onMouseDown=${onMouseDown}>${content}</${ListRow}>`;
}

function useFloatingList(listRef, suggestions, active) {
  const open = Boolean(suggestions);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return undefined;
    showOnTop(list);
    const follow = (event) => {
      if (event.target !== list) placeList(list);
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open && listRef.current) placeList(listRef.current);
  }, [suggestions]);
  useLayoutEffect(() => {
    if (open && listRef.current) scrollItemIntoList(listRef.current, listRef.current.querySelectorAll('.list-row')[active]);
  }, [suggestions, active]);
}

export function SuggestInput({ value, onChange, suggest, onAccept, onToggle, passTab, header, onReorder, closeOnAccept = false, keepOpen = false, inputRef, className = '', inputClass = '', onKeyDown, onFocus, onBlur, onClick, ...rest }) {
  const ownRef = useRef(null);
  const ref = inputRef ?? ownRef;
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [active, setActive] = useState(0);
  const sequence = useRef(0);
  const listRef = useRef(null);
  const lastToggled = useRef(NO_SELECTION);
  const selection = useMemo(() => createSelection(), []);
  const press = usePressSelection();
  const [drop, setDrop] = useState(null);
  const latest = useRef(null);
  latest.current = { value, suggestions };
  useFloatingList(listRef, focused && suggestions, active);

  const show = (result, selection) => {
    lastToggled.current = NO_SELECTION;
    setSuggestions(result?.items?.length > 0 ? result : null);
    setActive(selection ?? result?.active ?? 0);
  };
  const refresh = (text, selection) => {
    const current = ++sequence.current;
    const result = suggest(text);
    if (typeof result?.then !== 'function') show(result, selection);
    else result.then(resolved => current === sequence.current && show(resolved, selection), () => {});
  };
  const hide = () => {
    sequence.current++;
    setSuggestions(null);
  };
  const change = (text) => {
    onChange(text, false);
    selection.clear();
    refresh(text);
  };
  const toggle = (label) => {
    const { items } = latest.current.suggestions ?? { items: [] };
    const item = items.find(candidate => candidate.label === label);
    if (!item) return;
    const { labels, enabled } = toggleTargets(items, item, selection.selected.peek());
    const text = onToggle(latest.current.value, labels, enabled);
    const result = suggest(text);
    onChange(text, false);
    sequence.current++;
    show(result, NO_SELECTION);
    lastToggled.current = result.items.findIndex(candidate => candidate.label === label);
    ref.current?.focus();
  };
  const accept = (item) => {
    const text = insertSuggestion(value, suggestions.start, item);
    onChange(text, false);
    onAccept?.(item);
    if (closeOnAccept) hide();
    else refresh(text, keepOpen ? NO_SELECTION : undefined);
    ref.current?.focus();
  };
  const pressNumber = (event, item, tap) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const labels = suggestions.items.map(({ label }) => label);
    let target = null;
    press(event, {
      isSelected: () => selection.isSelected(item.label),
      click: modifiers => selection.click(item.label, modifiers, { rangeBetween: listRange(labels) }),
      onTap: () => tap(item),
      onDragMove: (moveEvent) => {
        const found = dropTargetAt(listRef.current, moveEvent.clientX, moveEvent.clientY, '.list-row');
        target = found && !selection.isSelected(labels[found.index]) ? found : null;
        setDrop(target);
      },
      onDrop: () => {
        if (!target) return;
        onReorder(labels.filter(label => selection.isSelected(label)), labels[target.index], target.before);
        refresh(latest.current.value, NO_SELECTION);
      },
      onEnd: () => setDrop(null),
    });
  };
  const numberPropsOf = (item, tap) => onReorder && { onPointerDown: event => pressNumber(event, item, tap), onMouseDown: keepInputFocus };
  const tapToggle = item => toggle(item.label);
  const tapAccept = (item) => {
    selection.clear();
    accept(item);
  };
  const dropClassOf = (index) => {
    if (drop?.index !== index) return '';
    return drop.before ? 'drop-before' : 'drop-after';
  };
  const moveActive = (step) => {
    setActive(nextSuggestionIndex(active < 0 ? lastToggled.current : active, suggestions.items.length, step));
  };
  const handleToggleKey = (event) => {
    const item = suggestions.items[active];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return true;
    }
    const accepts = event.key === 'Enter' ? !event.ctrlKey && !event.metaKey : event.key === 'Tab' && !event.shiftKey && !item?.checked;
    if (!item || !accepts) return false;
    toggle(item.label);
    return true;
  };
  const handleListKey = (event) => {
    if (onToggle) return handleToggleKey(event);
    const item = suggestions.items[active];
    const changesText = Boolean(item) && insertSuggestion(value, suggestions.start, item) !== value;
    if (event.key === 'Tab' && !event.shiftKey) {
      if (!item || passTab?.(value, suggestions.start, item)) return false;
      accept(item);
    } else if (event.key === 'Enter' && changesText && !event.ctrlKey && !event.metaKey) {
      accept(item);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Escape' && !keepOpen) {
      hide();
    } else {
      if (event.key === 'Enter') hide();
      return false;
    }
    return true;
  };
  const keyDown = (event) => {
    if (!event.isComposing && suggestions && handleListKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!event.isComposing && !suggestions && event.key === 'ArrowDown' && closeOnAccept) {
      event.preventDefault();
      event.stopPropagation();
      refresh(value);
      return;
    }
    onKeyDown?.(event);
  };

  return html`
    <div class=${`suggest-input ${className}`.trim()}>
      <input
        ...${rest}
        ref=${ref}
        class=${inputClass}
        value=${value}
        spellcheck=${false}
        autocomplete="off"
        onInput=${event => (event.isComposing ? onChange(event.currentTarget.value, true) : change(event.currentTarget.value))}
        onCompositionEnd=${event => change(event.currentTarget.value)}
        onKeyDown=${keyDown}
        onClick=${(event) => { if (closeOnAccept && !suggestions) refresh(value); onClick?.(event); }}
        onFocus=${(event) => { setFocused(true); refresh(value); onFocus?.(event); }}
        onBlur=${(event) => { setFocused(false); hide(); onBlur?.(event); }}
      />
      ${focused && suggestions && html`
        <ul class=${optionClass('suggest-list', onReorder && 'reorderable')} ref=${listRef} onMouseDown=${keepInputFocus}>
          ${header && html`<li class="suggest-header" onPointerDown=${stopPointer} onClick=${stopPointer}>${header(() => refresh(latest.current.value, NO_SELECTION))}</li>`}
          ${suggestions.items.map((item, index) => (onToggle ? html`
            <${ToggleRow} key=${item.label} item=${item} index=${index} active=${index === active} items=${suggestions.items} selection=${selection} onToggle=${toggle} numberProps=${numberPropsOf(item, tapToggle)} dropClass=${dropClassOf(index)} />
          ` : html`
            <${SuggestItem} key=${`${item.kind ?? ''}:${item.label}`} item=${item} index=${index} active=${index === active} onAccept=${accept} numberProps=${numberPropsOf(item, tapAccept)} selected=${Boolean(onReorder) && selection.isSelected(item.label)} dropClass=${dropClassOf(index)} />
          `))}
        </ul>
      `}
    </div>
  `;
}
