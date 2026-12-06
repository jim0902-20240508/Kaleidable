import { signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { t } from '../config/locales.js';
import { Icon } from '../ui/icons.js';
import { useTooltip } from '../overlay/tooltip.js';
import { createSelection, listRange, pressSelection } from '../list/selection.js';
export { default as tabBarCss } from './tab-bar.css';

const MIDDLE_BUTTON = 1;
const TOOLTIP_OPTIONS = { below: true };
const drop = signal(null);
const sameId = (a, b) => String(a) === String(b);

export function moveTabIds(tabs, draggedId, targetId, before) {
  const dragged = tabs.find(tab => sameId(tab.id, draggedId));
  const target = tabs.find(tab => sameId(tab.id, targetId));
  if (!dragged || !target || dragged === target || Boolean(dragged.pinned) !== Boolean(target.pinned)) return null;
  const remaining = tabs.filter(tab => tab !== dragged);
  remaining.splice(remaining.indexOf(target) + (before ? 0 : 1), 0, dragged);
  return remaining.map(tab => tab.id);
}

function dropTargetAt(bar, tabs, dragged, x) {
  const element = [...bar.querySelectorAll('.tab-bar-tab')].find((item) => {
    const rect = item.getBoundingClientRect();
    return x >= rect.left && x < rect.right;
  });
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const target = { id: element.dataset.tabId, before: x < rect.left + rect.width / 2 };
  return moveTabIds(tabs, dragged.id, target.id, target.before) ? target : null;
}

function IconButton({ icon, text, ...rest }) {
  const ref = useTooltip(text, TOOLTIP_OPTIONS);
  return html`<button type="button" ...${rest} ref=${ref} aria-label=${text}><${Icon} name=${icon} /></button>`;
}

export function TabContent({ tab, onClose }) {
  const close = (event) => {
    event.stopPropagation();
    onClose(tab);
  };
  return html`
    ${tab.pinned && html`<span class="tab-bar-pin" aria-label=${t('tabs.pinned')}><${Icon} name="pin" /></span>`}
    <span class="tab-bar-title">${tab.title}</span>
    <span class="tab-bar-dirty" aria-hidden="true"></span>
    ${!tab.pinned && html`<${IconButton} class="tab-bar-close" icon="x" text=${t('tabs.close_tab')} onPointerDown=${event => event.stopPropagation()} onClick=${close} />`}
  `;
}

export const tabTooltip = tab => tab.fullPath || tab.path || tab.title;

function TabButton({ tab, isActive, selected, dropSide, onPress, onClose, onContextMenu }) {
  const ref = useTooltip(tabTooltip(tab), TOOLTIP_OPTIONS);
  useEffect(() => {
    if (isActive) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [isActive]);
  const closeWithMiddleButton = (event) => {
    if (event.button !== MIDDLE_BUTTON) return;
    event.preventDefault();
    if (!tab.pinned) onClose(tab);
  };
  const openMenu = onContextMenu && ((event) => {
    event.preventDefault();
    onContextMenu(tab, event);
  });

  return html`
    <div
      ref=${ref}
      class=${`tab-bar-tab${isActive ? ' active' : ''}${selected ? ' selected' : ''}${tab.dirty ? ' dirty' : ''}${tab.pinned ? ' pinned' : ''}${dropSide ? ` drop-${dropSide}` : ''}`}
      role="tab"
      data-tab-id=${String(tab.id)}
      aria-selected=${isActive ? 'true' : 'false'}
      onPointerDown=${event => onPress(event, tab)}
      onAuxClick=${closeWithMiddleButton}
      onContextMenu=${openMenu}
    >
      <${TabContent} tab=${tab} onClose=${onClose} />
    </div>
  `;
}

export function TabBar({ tabs, activeId, onActivate, onClose, onAdd, addInput, onMove, onContextMenu }) {
  const selection = useMemo(() => createSelection(), []);
  const keys = tabs.map(tab => String(tab.id));
  useEffect(() => {
    if (activeId !== null && activeId !== undefined && !selection.isSelected(String(activeId))) selection.replace([String(activeId)]);
  }, [activeId]);
  const selectedTabs = () => tabs.filter(tab => selection.isSelected(String(tab.id)));
  const framedTabs = selectedTabs().every(tab => sameId(tab.id, activeId)) ? [] : selectedTabs();
  const pressTab = (event, tab) => {
    const bar = event.currentTarget.parentElement;
    pressSelection(event, {
      isSelected: () => selection.isSelected(String(tab.id)),
      click: (modifiers) => {
        selection.click(String(tab.id), modifiers, { rangeBetween: listRange(keys) });
        if (!modifiers.ctrl && !modifiers.shift) onActivate(tab);
      },
      onTap: () => {
        selection.replace([String(tab.id)]);
        onActivate(tab);
      },
      ...(onMove && {
        onDragMove: (moveEvent) => {
          drop.value = dropTargetAt(bar, tabs, tab, moveEvent.clientX);
        },
        onDrop: () => {
          if (drop.value) onMove(tab.id, drop.value.id, drop.value.before);
        }
      }),
      onEnd: () => {
        drop.value = null;
      }
    });
  };
  const openMenu = onContextMenu && ((tab, event) => {
    if (!selection.isSelected(String(tab.id))) selection.replace([String(tab.id)]);
    onContextMenu(tab, event, selectedTabs());
  });
  const dropSideOf = tab => (drop.value && sameId(drop.value.id, tab.id) ? (drop.value.before ? 'before' : 'after') : '');

  return html`
    <div class="tab-bar" role="tablist">
      ${tabs.map((tab) => html`
        <${TabButton}
          key=${String(tab.id)}
          tab=${tab}
          isActive=${sameId(tab.id, activeId)}
          selected=${framedTabs.includes(tab)}
          dropSide=${dropSideOf(tab)}
          onPress=${pressTab}
          onClose=${onClose}
          onContextMenu=${openMenu}
        />
      `)}
      ${addInput}
      ${onAdd && html`<${IconButton} class="tab-bar-add" icon="plus" text=${t('tabs.open_file')} onClick=${onAdd} />`}
    </div>
  `;
}
