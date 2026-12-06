import { useEffect, useMemo, useRef } from 'preact/hooks';
import { signal } from '@preact/signals';
import { html } from '../ui/preact.js';
import { ListRow } from '../controls/item.js';
import { Icon, LabeledButton } from '../ui/icons.js';
import { useTooltip } from '../overlay/tooltip.js';
import { t } from '../config/locales.js';
import { createSelection, listRange, usePressSelection } from './selection.js';
export { default as sortableListCss } from './sortable-list.css';

const INTERACTIVE = 'input, select, textarea, button';

export const isEnabled = (item) => item.enabled !== false;

export function moveIndices(items, indices, target, before) {
  const moving = items.filter((_, index) => indices.has(index));
  const remaining = items.filter((_, index) => !indices.has(index));
  const anchor = items[target];
  const anchorIndex = indices.has(target) ? -1 : remaining.indexOf(anchor);
  if (anchorIndex === -1) return { items, indices };
  const insertAt = anchorIndex + (before ? 0 : 1);
  remaining.splice(insertAt, 0, ...moving);
  return { items: remaining, indices: new Set(moving.map((_, offset) => insertAt + offset)) };
}

export const removeIndices = (items, indices) => items.filter((_, index) => !indices.has(index));

export const setEnabled = (items, indices, enabled) =>
  items.map((item, index) => (indices.has(index) ? { ...item, enabled } : item));

export function dropTargetAt(list, x, y, selector = '.sortable-list-row') {
  const element = (list.getRootNode().elementFromPoint ? list.getRootNode() : document).elementFromPoint(x, y);
  const row = element?.closest?.(selector);
  if (!row || !list.contains(row)) return null;
  const rect = row.getBoundingClientRect();
  return { index: Number(row.dataset.index), before: y < rect.top + rect.height / 2 };
}

function RemoveButton({ onClick }) {
  const ref = useTooltip(t('sortable_list.remove'));
  return html`
    <button type="button" ref=${ref} class="sortable-list-remove" aria-label=${t('sortable_list.remove')} onClick=${onClick}>
      <${Icon} name="x" />
    </button>
  `;
}

export function shiftAfterRemoval(indices, removed) {
  return [...indices].filter(index => index !== removed).map(index => (index > removed ? index - 1 : index));
}

export function SortableList({ items, keyOf = (_, index) => index, renderItem, onChange, createItem, removable = true, addText, addClass = 'sortable-list-add', emptyText, actions }) {
  const listRef = useRef(null);
  const itemsRef = useRef(items);
  const committedLength = useRef(items.length);
  const selection = useMemo(() => createSelection(), []);
  const drop = useMemo(() => signal(null), []);
  const dragging = useMemo(() => signal(false), []);
  const press = usePressSelection();
  itemsRef.current = items;

  useEffect(() => {
    if (items.length !== committedLength.current) selection.clear();
    committedLength.current = items.length;
  }, [items.length]);

  const selected = new Set([...selection.selected.value].filter(index => index < items.length));
  const rangeBetween = listRange(items.map((_, index) => index));

  const commit = (next, nextSelection) => {
    committedLength.current = next.length;
    onChange(next);
    if (nextSelection) selection.replace(nextSelection);
  };
  const targetsOf = (index) => {
    const current = selection.selected.peek();
    return current.has(index) ? current : new Set([index]);
  };
  const toggle = (index) => {
    const latest = itemsRef.current;
    if (!latest[index]) return;
    commit(setEnabled(latest, targetsOf(index), !isEnabled(latest[index])));
  };
  const remove = (index) => {
    const current = selection.selected.peek();
    if (current.has(index)) {
      commit(removeIndices(itemsRef.current, current), []);
      return;
    }
    commit(removeIndices(itemsRef.current, new Set([index])), shiftAfterRemoval(current, index));
  };
  const onNumberDown = (event, index) => {
    if (event.button === 0) {
      event.preventDefault();
      listRef.current?.focus({ preventScroll: true });
    }
    press(event, {
      isSelected: () => selection.isSelected(index),
      click: (modifiers) => selection.click(index, modifiers, { rangeBetween }),
      onTap: () => toggle(index),
      onDragStart: () => {
        dragging.value = true;
      },
      onDragMove: (moveEvent) => {
        const target = dropTargetAt(listRef.current, moveEvent.clientX, moveEvent.clientY);
        drop.value = target && !selection.isSelected(target.index) ? target : null;
      },
      onDrop: () => {
        const target = drop.value;
        if (!target) return;
        const moved = moveIndices(itemsRef.current, selection.selected.peek(), target.index, target.before);
        commit(moved.items, moved.indices);
      },
      onEnd: () => {
        dragging.value = false;
        drop.value = null;
      }
    });
  };
  const onKeyDown = (event) => {
    if (!removable || event.key !== 'Delete' || event.target.closest(INTERACTIVE) || selected.size === 0) return;
    event.preventDefault();
    event.stopPropagation();
    commit(removeIndices(itemsRef.current, selected), []);
  };
  const add = () => commit([...itemsRef.current, createItem()]);
  const dropClass = (index) => {
    const target = drop.value;
    if (target?.index !== index) return '';
    return target.before ? ' drop-before' : ' drop-after';
  };

  return html`
    <div class=${`sortable-list${dragging.value ? ' dragging' : ''}`} ref=${listRef} tabIndex="-1" onKeyDown=${onKeyDown}>
      ${items.length === 0 && emptyText && html`<div class="sortable-list-empty">${emptyText}</div>`}
      ${items.map((item, index) => html`
        <${ListRow}
          key=${keyOf(item, index)}
          data-index=${index}
          className=${`sortable-list-row${dropClass(index)}`}
          number=${index + 1}
          numberProps=${{ onPointerDown: event => onNumberDown(event, index) }}
          selected=${selected.has(index)}
          disabled=${!isEnabled(item)}
          after=${removable && html`<${RemoveButton} onClick=${() => remove(index)} />`}
        >${renderItem(item, index, () => targetsOf(index))}</${ListRow}>
      `)}
      <div class="sortable-list-actions">
        ${createItem && html`<${LabeledButton} class=${addClass} icon="plus" text=${addText} onClick=${add} />`}
        ${actions?.(items.filter((_, index) => selected.has(index)))}
      </div>
    </div>
  `;
}
