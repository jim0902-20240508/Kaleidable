const VIEWPORT_MARGIN = 4;
const MIN_ROOM = 80;

const clampStart = (start, length, limit, margin) => Math.max(margin, Math.min(start, limit - length - margin));

function roomBySide(anchor, viewport, gap, margin) {
  return {
    right: viewport.width - margin - anchor.right - gap,
    left: anchor.left - gap - margin,
    below: viewport.height - margin - anchor.bottom - gap,
    above: anchor.top - gap - margin
  };
}

const isHorizontal = side => side === 'right' || side === 'left';

export function placeFloating(anchor, size, viewport, { sides = ['below', 'above'], gap = 0, margin = VIEWPORT_MARGIN } = {}) {
  const room = roomBySide(anchor, viewport, gap, margin);
  const fullHeight = viewport.height - margin * 2;
  const fits = side => (isHorizontal(side) ? size.width <= room[side] && size.height <= fullHeight : size.height <= room[side]);
  const side = sides.find(fits) ?? (room.below >= room.above ? 'below' : 'above');
  if (isHorizontal(side)) {
    const left = side === 'right' ? anchor.right + gap : anchor.left - gap - size.width;
    return { left, top: clampStart(anchor.top, size.height, viewport.height, margin), maxHeight: fullHeight };
  }
  const maxHeight = room[side] >= Math.min(size.height, MIN_ROOM) ? Math.min(room[side], fullHeight) : fullHeight;
  const height = Math.min(size.height, maxHeight);
  const top = side === 'below' ? anchor.bottom + gap : anchor.top - gap - height;
  return {
    left: clampStart(anchor.left, size.width, viewport.width, margin),
    top: clampStart(top, height, viewport.height, margin),
    maxHeight
  };
}

const isOnTop = element => typeof element.showPopover === 'function' && element.matches(':popover-open');

export function showOnTop(element) {
  if (!element?.isConnected || typeof element.showPopover !== 'function') return;
  if (element.popover !== 'manual') element.popover = 'manual';
  if (isOnTop(element)) element.hidePopover();
  element.showPopover();
}

export function hideFromTop(element) {
  if (element && isOnTop(element)) element.hidePopover();
}

export function moveFloating(element, place) {
  const zoom = element.currentCSSZoom || 1;
  const { clientWidth, clientHeight } = document.documentElement;
  const viewport = { width: clientWidth || window.innerWidth, height: clientHeight || window.innerHeight };
  const toPx = value => `${value / zoom}px`;
  const { scrollTop } = element;
  element.style.left = '0px';
  element.style.top = '0px';
  element.style.setProperty('--floating-max-width', toPx(viewport.width - VIEWPORT_MARGIN * 2));
  element.style.setProperty('--floating-max-height', toPx(viewport.height - VIEWPORT_MARGIN * 2));
  const { width, height } = element.getBoundingClientRect();
  const { left, top, maxHeight } = place({ width, height }, viewport);
  element.style.setProperty('--floating-max-height', toPx(maxHeight));
  element.style.left = toPx(left);
  element.style.top = toPx(top);
  element.scrollTop = scrollTop;
}
