import { hideTooltip } from '@global/overlay/tooltip.js';
import { attachContentTooltip } from '../environment/tooltip.js';
import { HOVER_EXPAND } from './custom-syntax.js';

const SELECTOR = `span.${HOVER_EXPAND}`;
const SCOPE = '.markdown-editor, .cell-markdown, .cell-tooltip-markdown';
const DEFAULT_HIDE_DELAY = 500;

function findTarget(target) {
  const found = target?.closest?.(SELECTOR);
  return found?.closest(SCOPE) ? found : null;
}

function tooltipData(target) {
  if (target.hasAttribute('open')) return null;
  return { text: target.dataset.source ?? target.innerHTML, markdown: true };
}

function attach(event) {
  const target = findTarget(event.target);
  if (!target || target.closest('.global-tooltip')) return;
  const hideDelay = window.APP_STATE?.hoverExpandHideDelay ?? DEFAULT_HIDE_DELAY;
  attachContentTooltip(target, () => tooltipData(target), { hideDelay, onlyTruncated: false });
}

function toggle(event) {
  const target = findTarget(event.target);
  if (!target || event.target.closest('a')) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.type !== 'click') return;
  if (!target.closest('.global-tooltip')) hideTooltip();
  target.toggleAttribute('open');
  target.dispatchEvent(new Event('toggle', { bubbles: true }));
}

export function init() {
  document.addEventListener('pointerover', attach, true);
  document.addEventListener('click', toggle, true);
  document.addEventListener('dblclick', toggle, true);
}
