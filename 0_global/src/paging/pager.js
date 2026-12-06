import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { Icon } from '../ui/icons.js';
import { t } from '../config/locales.js';
import { useTooltip } from '../overlay/tooltip.js';
import { scrollSettings } from '../list/scroll.js';
import { clampPage, pageMemory, treePages } from './pages.js';
import { PositionInput } from './position-input.js';
import { createWheelPaging } from './wheel.js';
export { default as pagerCss } from './pager.css';

function useRowCapacity(treeRef, active) {
  const [capacity, setCapacity] = useState(1);
  useEffect(() => {
    const tree = treeRef.current;
    if (!active || !tree || typeof ResizeObserver !== 'function') return undefined;
    const measure = () => {
      const style = getComputedStyle(tree);
      const rowHeight = tree.querySelector('.tree-row')?.offsetHeight || parseFloat(style.getPropertyValue('--tree-row-height')) || 1;
      const height = tree.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      setCapacity(Math.max(1, Math.floor(height / rowHeight)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tree);
    return () => observer.disconnect();
  }, [active]);
  return capacity;
}

function useWheelPaging(treeRef, active, pagingRef) {
  useEffect(() => {
    const tree = treeRef.current;
    if (!active || !tree) return undefined;
    const paging = createWheelPaging({
      current: () => pagingRef.current.current(),
      count: () => pagingRef.current.count,
      show: next => pagingRef.current.show(next),
    });
    tree.addEventListener('wheel', paging.onWheel, { passive: false });
    return () => {
      tree.removeEventListener('wheel', paging.onWheel);
      paging.cancel();
    };
  }, [active]);
}

export function useTreePaging({ treeRef, active, rows, page, storageKey }) {
  useState(() => {
    if (storageKey) page.value = pageMemory.read(storageKey);
  });
  const pagingRef = useRef(null);
  const capacity = useRowCapacity(treeRef, active);
  const pages = active ? treePages.split(rows, capacity, scrollSettings.value.stickyLevels) : [];
  const current = active ? clampPage(page.value, pages.length) : 0;
  const showPage = (next) => {
    page.value = clampPage(next, pages.length);
    if (storageKey) pageMemory.store(storageKey, page.peek());
  };
  pagingRef.current = { current: () => clampPage(page.peek(), pages.length), count: pages.length, show: showPage };
  useWheelPaging(treeRef, active, pagingRef);
  return { pages, current, showPage };
}

export function Pager({ current, count, from, to, total, onPage }) {
  const prevRef = useTooltip(t('pager.page_prev'));
  const nextRef = useTooltip(t('pager.page_next'));
  return html`
    <div class="global-pager">
      <button type="button" ref=${prevRef} class="global-pager-btn" aria-label=${t('pager.page_prev')} disabled=${current === 0} onClick=${() => onPage(current - 1)}><${Icon} name="arrowLeft" /></button>
      <${PositionInput} current=${current + 1} total=${count} label=${t('pager.page_input')} onSelect=${onPage} />
      <button type="button" ref=${nextRef} class="global-pager-btn" aria-label=${t('pager.page_next')} disabled=${current >= count - 1} onClick=${() => onPage(current + 1)}><${Icon} name="arrowRight" /></button>
      ${total !== undefined && html`<span class="global-pager-range">${t('pager.page_range', { from, to, total })}</span>`}
    </div>
  `;
}
