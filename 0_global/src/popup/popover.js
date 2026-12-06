import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { useDismiss } from './dismiss.js';
export { default as popoverCss } from './popover.css';

const FLOATING_LAYERS = '.global-context-menu, .global-tooltip';
const VIEWPORT_MARGIN = 8;

const isFloatingLayer = node => Boolean(node?.matches?.(FLOATING_LAYERS));

export function Popover({ open, anchorRef, onClose, className = '', children }) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useDismiss(open, {
    isInside: path => path.includes(panelRef.current) || path.includes(anchorRef.current) || path.some(isFloatingLayer),
    onDismiss: () => closeRef.current()
  });
  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) closeRef.current();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const fitToViewport = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const available = window.innerHeight - panel.getBoundingClientRect().top - VIEWPORT_MARGIN;
      panel.style.setProperty('--popover-max-height', `${Math.max(available, 0)}px`);
    };
    fitToViewport();
    window.addEventListener('resize', fitToViewport);
    return () => window.removeEventListener('resize', fitToViewport);
  }, [open]);
  if (!open) return null;
  return html`<div ref=${panelRef} class=${`global-popover ${className}`.trim()} role="dialog">${children}</div>`;
}
