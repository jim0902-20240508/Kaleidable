import { useEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { Item, itemCss } from '../controls/item.js';
import { Toast, toastCss } from '../overlay/toast.js';
import { t } from '../config/locales.js';
import { isOpen, mruRank, scrollRequest, selectedIndex, settings, tabs } from './state.js';
import { hideTooltip, hoverItem, pointerLeft, pointerMoved, wheel } from './selection.js';
import { activateItem, closeItem } from './hotkeys.js';

const LIST_PADDING = 24;

const ITEM_BORDER_TOTAL = 2;
const SUBTITLE_MARGIN = 2;

function estimateItemHeight({ showPath, titleSize, pathSize, paddingY }) {
  const textHeight = titleSize * 1.3 + (showPath ? pathSize * 1.2 + SUBTITLE_MARGIN : 0);
  return textHeight + paddingY * 2 + ITEM_BORDER_TOTAL;
}

const onPointerMove = (event) => pointerMoved(event.clientX, event.clientY);
const onWheel = (event) => {
  if (wheel(event.deltaY, event.deltaMode)) event.preventDefault();
};

function ItemIndices({ tab, index, digits }) {
  const { showIndexPath, showIndexMru } = settings.value;
  if (!showIndexPath && !showIndexMru) return null;
  return html`
    <div class="tab-indices">
      ${showIndexPath && html`<span class="tab-index-num tab-index-path">${String(index + 1).padStart(digits, ' ')}</span>`}
      ${showIndexMru && html`<span class="tab-index-num tab-index-mru">${String(mruRank.value.get(String(tab.id)) || 1).padStart(digits, ' ')}</span>`}
    </div>
  `;
}

function TabItem({ tab, index, digits }) {
  const isSelected = selectedIndex.value === index;
  const { showIcon, showPath, closeOnHoverOnly } = settings.value;

  return html`
    <${Item}
      icon=${tab.favIconUrl}
      title=${tab.title}
      subtitle=${tab.path}
      prefix=${html`<${ItemIndices} tab=${tab} index=${index} digits=${digits} />`}
      selected=${isSelected}
      showIcon=${showIcon}
      showSubtitle=${showPath}
      closeOnHoverOnly=${closeOnHoverOnly}
      closeLabel=${t('tabs.close_tab')}
      onClose=${() => closeItem(index)}
      role="option"
      aria-selected=${isSelected ? 'true' : 'false'}
      onMouseEnter=${(event) => hoverItem(index, event.currentTarget, tab)}
      onMouseLeave=${hideTooltip}
      onClick=${() => activateItem(index)}
    />
  `;
}

function TabGrid() {
  const gridRef = useRef(null);
  const { columns, isZFlow, visibleRows, gapY } = settings.value;
  const list = tabs.value;
  const requestId = scrollRequest.value;
  const digits = String(list.length).length;
  const itemHeight = estimateItemHeight(settings.value);
  const gridStyle = {
    gridTemplateRows: isZFlow ? '' : `repeat(${Math.ceil(list.length / columns)}, auto)`,
    maxHeight: `${visibleRows * itemHeight + (visibleRows - 1) * gapY + LIST_PADDING}px`
  };

  useEffect(() => {
    gridRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!requestId) return;
    gridRef.current?.children[selectedIndex.peek()]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [requestId]);

  return html`
    <main
      class=${`grid-container${isZFlow ? '' : ' flow-u'}`}
      role="listbox"
      tabindex="-1"
      style=${gridStyle}
      ref=${gridRef}
      onMouseMove=${onPointerMove}
    >
      ${list.map((tab, index) => html`<${TabItem} key=${String(tab.id)} tab=${tab} index=${index} digits=${digits} />`)}
    </main>
  `;
}

const SHARED_CSS = itemCss + toastCss;

export function SwitcherView() {
  const open = isOpen.value;

  return html`
    <style>${SHARED_CSS}</style>
    <div class=${`switcher-backdrop${open ? ' visible' : ''}`} onWheel=${onWheel}>
      <div class="switcher-modal" onMouseLeave=${pointerLeft}>
        ${open && html`<${TabGrid} />`}
      </div>
    </div>
    <${Toast} />
  `;
}
