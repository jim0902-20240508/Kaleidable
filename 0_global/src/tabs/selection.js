import { getTooltipConfig, hideTooltip as hideGlobalTooltip, showTooltip } from '../overlay/tooltip.js';
import { wheelNotches } from '../paging/wheel.js';
import { isOpen, sameTab, select, selectedIndex, settings, tabs } from './state.js';

const HOVER_RESUME_DISTANCE = 8;
const ARROW_MOVES = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1]
};

let hoverSuspended = false;
let pendingHover = null;
let wheelDistance = 0;
let lastPointer = { x: -1, y: -1 };
let suspendAnchor = null;
let tooltipTimer = null;

const clamp = (value, size) => Math.min(size - 1, Math.max(0, value));

export function arrowDelta(key, columns) {
  if (!ARROW_MOVES[key]) return null;
  const isHorizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  if (isHorizontal && columns === 1) return [key === 'ArrowLeft' ? -1 : 1, 0];
  return ARROW_MOVES[key];
}

export function columnOrder(total, { columns, isZFlow }) {
  if (!isZFlow) return Array.from({ length: total }, (_, index) => index);
  const rows = Math.ceil(total / columns);
  const order = [];
  for (let col = 0; col < columns; col++) {
    for (let row = 0; row < rows; row++) {
      const index = row * columns + col;
      if (index < total) order.push(index);
    }
  }
  return order;
}

export function stepInColumnOrder(current, total, delta, layout) {
  const order = columnOrder(total, layout);
  return order[clamp(order.indexOf(current) + delta, order.length)];
}

export function stepInGrid(current, total, [deltaRow, deltaCol], { columns, isZFlow }) {
  const rows = Math.ceil(total / columns);
  let row = isZFlow ? Math.floor(current / columns) : current % rows;
  let col = isZFlow ? current % columns : Math.floor(current / rows);
  row = clamp(row + deltaRow, rows);
  col = clamp(col + deltaCol, columns);
  const next = isZFlow ? row * columns + col : col * rows + row;
  return Math.min(next, total - 1);
}

export function move(deltaRow, deltaCol) {
  const total = tabs.value.length;
  if (total === 0) return;
  select(stepInGrid(selectedIndex.value, total, [deltaRow, deltaCol], settings.value), true);
}

export function resetWheel() {
  wheelDistance = 0;
}

export function wheel(deltaY, deltaMode) {
  const { wheelStep } = settings.value;
  if (!isOpen.value || wheelStep === 0 || deltaY === 0) return false;

  const { notches, distance } = wheelNotches(wheelDistance, deltaY, deltaMode);
  wheelDistance = distance;
  const total = tabs.value.length;
  if (notches !== 0 && total > 0) {
    suspendHover();
    select(stepInColumnOrder(selectedIndex.value, total, notches * wheelStep, settings.value), true);
  }
  return true;
}

export function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltipTimer = null;
  hideGlobalTooltip();
}

export function hoverItem(index, element, tab) {
  if (hoverSuspended) {
    pendingHover = { element, tab };
    return;
  }
  pendingHover = null;
  select(index, false);
  hideTooltip();
  tooltipTimer = setTimeout(() => {
    tooltipTimer = null;
    showTooltip(element, [tab.title, tab.path].filter(Boolean).join('\n'));
  }, getTooltipConfig().showDelay);
}

export function suspendHover() {
  hoverSuspended = true;
  suspendAnchor = lastPointer.x < 0 ? null : { ...lastPointer };
  pendingHover = null;
  hideTooltip();
}

export function pointerMoved(x, y) {
  if (lastPointer.x === x && lastPointer.y === y) return;
  lastPointer = { x, y };
  if (hoverSuspended) {
    if (!suspendAnchor) {
      suspendAnchor = { x, y };
      return;
    }
    if (Math.hypot(x - suspendAnchor.x, y - suspendAnchor.y) < HOVER_RESUME_DISTANCE) return;
    hoverSuspended = false;
  }
  if (!pendingHover) return;
  const { element, tab } = pendingHover;
  const index = tabs.value.findIndex(entry => sameTab(entry, tab));
  if (index === -1) pendingHover = null;
  else hoverItem(index, element, tab);
}

export function pointerLeft() {
  hideTooltip();
  pendingHover = null;
}
