import { effect, signal } from '@preact/signals';

const STORAGE_KEY = 'kaleidable_markdown_width';
const WIDTH_VARIABLE = '--markdown-content-width';
const EDGE_CLASS = 'width-edge';
const CONTENT_SELECTOR = ':scope > .cm-editor > .cm-scroller > .cm-content';
const MIN_WIDTH = 400;
const EDGE_INSIDE = 4;
const EDGE_OUTSIDE = 6;

function readWidth() {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function storeWidth(width) {
  try {
    if (width > 0) localStorage.setItem(STORAGE_KEY, String(width));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

const contentWidth = signal(readWidth());

function edgeAt(host, event) {
  const content = host.querySelector(CONTENT_SELECTOR);
  if (!content) return null;
  const rect = content.getBoundingClientRect();
  const scale = rect.width / content.offsetWidth || 1;
  const offset = (event.clientX - rect.right) / scale;
  const beside = event.clientY >= rect.top && event.clientY <= rect.bottom;
  return beside && offset >= -EDGE_INSIDE && offset <= EDGE_OUTSIDE ? { content, scale } : null;
}

export function attachContentWidth(host) {
  let drag = null;
  const claim = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onDown = (event) => {
    const edge = event.button === 0 && edgeAt(host, event);
    if (!edge) return;
    claim(event);
    const gutters = edge.content.parentElement.querySelector(':scope > .cm-gutters');
    const available = edge.content.parentElement.clientWidth - (gutters?.offsetWidth ?? 0);
    drag = { x: event.clientX, width: edge.content.offsetWidth, scale: edge.scale, max: Math.max(MIN_WIDTH, available), moved: false };
    host.setPointerCapture(event.pointerId);
  };
  const onMove = (event) => {
    if (!drag) {
      host.classList.toggle(EDGE_CLASS, event.buttons === 0 && Boolean(edgeAt(host, event)));
      return;
    }
    if (!drag.moved && event.clientX === drag.x) return;
    drag.moved = true;
    const width = Math.round(drag.width + (event.clientX - drag.x) * 2 / drag.scale);
    contentWidth.value = Math.min(drag.max, Math.max(MIN_WIDTH, width));
  };
  const onEnd = () => {
    if (!drag) return;
    if (drag.moved) storeWidth(contentWidth.peek());
    drag = null;
    host.classList.remove(EDGE_CLASS);
  };
  const onLeave = (event) => {
    if (!drag && event.target === host) host.classList.remove(EDGE_CLASS);
  };
  const onReset = (event) => {
    if (!edgeAt(host, event)) return;
    claim(event);
    contentWidth.value = 0;
    storeWidth(0);
  };
  const listeners = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onEnd], ['pointercancel', onEnd], ['pointerleave', onLeave], ['dblclick', onReset]];
  listeners.forEach(([type, listener]) => host.addEventListener(type, listener, true));
  const stop = effect(() => {
    if (contentWidth.value > 0) host.style.setProperty(WIDTH_VARIABLE, `${contentWidth.value}px`);
    else host.style.removeProperty(WIDTH_VARIABLE);
  });
  return () => {
    stop();
    listeners.forEach(([type, listener]) => host.removeEventListener(type, listener, true));
  };
}
