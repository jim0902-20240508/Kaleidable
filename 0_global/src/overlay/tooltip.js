import { useEffect, useRef } from 'preact/hooks';
import { hideFromTop, moveFloating, placeFloating, showOnTop } from './floating.js';
import tooltipCss from './tooltip.css';

const STYLE_ID = 'global-tooltip-styles';

let styleEl = null;
let tooltipEl = null;
let hideTimer = null;
let showTimer = null;
let activeTarget = null;
let activeOptions = null;
let tooltipCssVars = {};
let mountRoot = null;

export const TOOLTIP_DEFAULTS = {
  showDelay: 50,
  hideDelay: 0,
  onlyTruncated: false,
  disableOnCtrl: false,
};

let tooltipOptions = { ...TOOLTIP_DEFAULTS };

export function setTooltipOptions({ showDelay, hideDelay, onlyTruncated, disableOnCtrl } = {}) {
  tooltipOptions = {
    showDelay: Number.isFinite(showDelay) ? showDelay : TOOLTIP_DEFAULTS.showDelay,
    hideDelay: Number.isFinite(hideDelay) ? hideDelay : TOOLTIP_DEFAULTS.hideDelay,
    onlyTruncated: Boolean(onlyTruncated),
    disableOnCtrl: Boolean(disableOnCtrl),
  };
  if (tooltipOptions.disableOnCtrl) watchCtrl();
  else unwatchCtrl();
}

const CTRL_EVENTS = ['keydown', 'keyup', 'pointerover'];
let watchingCtrl = false;
let ctrlHeld = false;

function trackCtrl(event) {
  ctrlHeld = event.ctrlKey || event.metaKey;
  if (!ctrlHeld) return;
  clearTimers();
  hideTooltip();
}

function releaseCtrlOnWindowBlur(event) {
  if (event.target === window) ctrlHeld = false;
}

function watchCtrl() {
  if (watchingCtrl || typeof window === 'undefined') return;
  watchingCtrl = true;
  CTRL_EVENTS.forEach(name => window.addEventListener(name, trackCtrl, true));
  window.addEventListener('blur', releaseCtrlOnWindowBlur, true);
}

function unwatchCtrl() {
  ctrlHeld = false;
  if (!watchingCtrl) return;
  watchingCtrl = false;
  CTRL_EVENTS.forEach(name => window.removeEventListener(name, trackCtrl, true));
  window.removeEventListener('blur', releaseCtrlOnWindowBlur, true);
}

export function setTooltipCssVars(vars) {
  tooltipCssVars = vars || {};
}

export function setTooltipRoot(root) {
  hideTooltip();
  mountRoot = root || null;
  if (styleEl) (mountRoot || document.head).appendChild(styleEl);
  if (tooltipEl) (mountRoot || document.body).appendChild(tooltipEl);
}

export function destroyTooltip() {
  unwatchCtrl();
  clearTimers();
  if (tooltipEl) tooltipEl.remove();
  if (styleEl) styleEl.remove();
  tooltipEl = null;
  styleEl = null;
  activeTarget = null;
  activeOptions = null;
  mountRoot = null;
}

function clearTimers() {
  if (showTimer != null) clearTimeout(showTimer);
  if (hideTimer != null) clearTimeout(hideTimer);
  showTimer = null;
  hideTimer = null;
}

export function getTooltipConfig() {
  return { ...tooltipOptions };
}

export function applyTooltipStyles(target) {
  const host = target || mountRoot || (typeof document !== 'undefined' ? document.head : null);
  if (!host) return;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    host.appendChild(styleEl);
  }
  styleEl.textContent = tooltipCss;
}

function resolveContent(content) {
  const resolved = typeof content === 'function' ? content() : content;
  if (resolved instanceof HTMLElement) return resolved;
  return resolved === undefined || resolved === null ? '' : String(resolved);
}

const ROUNDING_TOLERANCE = 1;
const TEXT_TOLERANCE = 0.1;

export const exceedsContentEdge = (textRight, boxRight, inset, zoom = 1) => textRight - (boxRight - inset * zoom) > TEXT_TOLERANCE;

function textRightEdge(el) {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = el.ownerDocument.createRange();
  let right = -Infinity;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0) right = Math.max(right, rect.right);
  }
  return right;
}

function textIsClipped(el) {
  if (!el.ownerDocument) return false;
  const style = getComputedStyle(el);
  if (style.overflowX === 'visible') return false;
  const inset = parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight);
  return exceedsContentEdge(textRightEdge(el), el.getBoundingClientRect().right, inset, el.currentCSSZoom || 1);
}

export function isTruncated(el) {
  if (!el) return false;
  return el.scrollWidth > el.clientWidth + ROUNDING_TOLERANCE || el.scrollHeight > el.clientHeight + ROUNDING_TOLERANCE || textIsClipped(el);
}

export function truncationTargets(target, options = {}) {
  return options.truncatedSelector ? [...target.querySelectorAll(options.truncatedSelector)] : [target];
}

function canScroll(el, deltaX, deltaY) {
  const canScrollY = deltaY < 0 ? el.scrollTop > 0 : deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight;
  const canScrollX = deltaX < 0 ? el.scrollLeft > 0 : deltaX > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth;
  return canScrollY || canScrollX;
}

function scrollableAncestor(el) {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const { overflowY, overflowX } = getComputedStyle(node);
    const scrollsY = /auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight;
    const scrollsX = /auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth;
    if (scrollsY || scrollsX) return node;
  }
  return document.scrollingElement;
}

function passWheelThrough(event) {
  if (!tooltipEl || canScroll(tooltipEl, event.deltaX, event.deltaY)) return;
  const target = activeTarget;
  event.preventDefault();
  hideTooltip();
  scrollableAncestor(target)?.scrollBy({ top: event.deltaY, left: event.deltaX });
}

function getTooltipEl() {
  if (tooltipEl) return tooltipEl;

  tooltipEl = document.createElement('div');
  tooltipEl.className = 'global-tooltip';

  tooltipEl.addEventListener('mouseenter', () => {
    if (hideTimer != null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  });

  tooltipEl.addEventListener('mouseleave', () => {
    if (hideTimer != null) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTooltip();
      hideTimer = null;
    }, getHideDelay(activeOptions));
  });

  tooltipEl.addEventListener('wheel', passWheelThrough, { passive: false });

  (mountRoot || document.body).appendChild(tooltipEl);
  return tooltipEl;
}

function getHideDelay(options) {
  const config = getTooltipConfig();
  const override = options && options.hideDelay;
  return Number.isFinite(override) ? override : config.hideDelay;
}

function getShowDelay(options) {
  const config = getTooltipConfig();
  const override = options && options.showDelay;
  return Number.isFinite(override) ? override : config.showDelay;
}

const DEFAULT_SIDES = ['right', 'below', 'above', 'left'];
const BELOW_SIDES = ['below', 'above'];

function placeTooltip(target, el, options) {
  el.style.display = 'block';
  showOnTop(el);
  el.scrollTop = 0;

  const gap = options.gap ?? 6;
  const sides = options.below ? BELOW_SIDES : DEFAULT_SIDES;
  moveFloating(el, (size, viewport) => placeFloating(target.getBoundingClientRect(), size, viewport, { sides, gap, margin: gap }));
}

let menuOpen = false;

export function setMenuOpen(open) {
  menuOpen = open;
  if (open) hideTooltip();
}

export const isTooltipBlocked = target => ctrlHeld || (menuOpen && !target?.closest?.('.global-context-menu'));

export function showTooltip(target, content, options = {}) {
  if (!target || !target.isConnected) return;
  if (typeof document === 'undefined') return;
  if (isTooltipBlocked(target)) return;

  const resolvedContent = resolveContent(content);
  if (resolvedContent === '') {
    hideTooltip();
    return;
  }
  activeTarget = target;
  activeOptions = options;

  const config = getTooltipConfig();
  const onlyTruncated = options.onlyTruncated ?? config.onlyTruncated;
  if (onlyTruncated && !truncationTargets(target, options).some(isTruncated)) {
    hideTooltip();
    return;
  }

  if (hideTimer != null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  if (showTimer != null) {
    clearTimeout(showTimer);
    showTimer = null;
  }

  applyTooltipStyles();

  const el = getTooltipEl();
  Object.entries(tooltipCssVars).forEach(([name, value]) => el.style.setProperty(name, value));
  el.innerHTML = '';

  if (resolvedContent instanceof HTMLElement) {
    el.appendChild(resolvedContent);
  } else {
    el.textContent = resolvedContent;
  }

  placeTooltip(target, el, options);
}

export function hideTooltip() {
  if (tooltipEl) {
    hideFromTop(tooltipEl);
    tooltipEl.style.display = 'none';
  }
  activeTarget = null;
}

export function attachTooltip(el, content, options = {}) {
  if (!el) return;

  const getContent = typeof content === 'function' ? content : () => content;

  el.addEventListener('mouseenter', () => {
    if (ctrlHeld) return;
    activeTarget = el;
    const delay = getShowDelay(options);
    if (delay <= 0) {
      showTooltip(el, getContent(), options);
      return;
    }
    if (showTimer != null) clearTimeout(showTimer);
    showTimer = setTimeout(() => {
      showTimer = null;
      showTooltip(el, getContent(), options);
    }, delay);
  });

  el.addEventListener('mouseleave', (e) => {
    const related = e.relatedTarget;
    if (related && el.contains(related)) return;
    if (showTimer != null) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    if (hideTimer != null) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTooltip();
      hideTimer = null;
    }, getHideDelay(options));
  });
}

export function getActiveTooltipTarget() {
  return activeTarget;
}

export function useTooltip(content, options = {}) {
  const targetRef = useRef(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  useEffect(() => {
    const target = targetRef.current;
    attachTooltip(target, () => contentRef.current, options);
    return () => {
      if (getActiveTooltipTarget() === target) hideTooltip();
    };
  }, []);
  return targetRef;
}
