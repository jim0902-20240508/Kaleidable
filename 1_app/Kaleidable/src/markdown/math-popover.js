import { useEffect, useRef, useState } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { useDismiss } from '@global/popup/dismiss.js';
import { showCopyToast } from '../environment/dom.js';
import { findMarkup } from '../edit/markup-hotkeys.js';
import { replaceInnerDollars } from './math-source.js';
import { MATH_LAYERS, createMathField, showKeyboard, showsSameFormula, toggleFieldColor } from './math.js';

const KEEPS_OPEN = `${MATH_LAYERS}, .global-context-menu, .global-tooltip`;
const SUGGESTIONS_SHOWN = '#mathlive-suggestion-popover.is-visible';

let closeOpened = null;

const keepsOpen = path => path.some(node => node.matches?.(KEEPS_OPEN));

function keyboardEdge() {
  const rect = window.mathVirtualKeyboard?.visible ? window.mathVirtualKeyboard.boundingRect : null;
  if (!rect?.height) return { center: window.innerWidth / 2, top: window.innerHeight };
  return { center: rect.left + rect.width / 2, top: rect.top };
}

function useKeyboardEdge() {
  const [edge, setEdge] = useState(keyboardEdge);
  useEffect(() => {
    const update = () => setEdge(keyboardEdge());
    const events = new AbortController();
    window.mathVirtualKeyboard?.addEventListener('geometrychange', update, { signal: events.signal });
    window.mathVirtualKeyboard?.addEventListener('virtual-keyboard-toggle', update, { signal: events.signal });
    window.addEventListener('resize', update, { signal: events.signal });
    return () => events.abort();
  }, []);
  return edge;
}

function MathPopover({ target, onClose }) {
  const panelRef = useRef(null);
  const fieldHostRef = useRef(null);
  const fieldRef = useRef(null);
  const { center, top } = useKeyboardEdge();
  const position = { left: `${center}px`, top: `${top}px`, '--math-popover-base-size': target.fontSize };

  useDismiss(true, {
    isInside: path => path.includes(panelRef.current) || keepsOpen(path),
    onDismiss: () => onClose({ select: false }),
  });

  useEffect(() => {
    const field = createMathField(target.latex, target.display);
    fieldRef.current = field;
    field.addEventListener('input', () => {
      if (!target.write(replaceInnerDollars(field.getValue('latex-without-placeholders')))) onClose({ select: false });
    });
    field.addEventListener('mount', () => {
      if (!showsSameFormula(field.getValue('latex-expanded'), target.latex)) {
        showCopyToast(t('math.visual_unavailable'));
        onClose({ select: true });
        return;
      }
      field.focus();
      field.position = field.lastOffset;
      showKeyboard();
    }, { once: true });
    fieldHostRef.current.replaceChildren(field);
  }, []);

  const closesSuggestions = useRef(false);
  const onKeyDownCapture = (event) => {
    closesSuggestions.current = event.key === 'Escape' && Boolean(document.querySelector(SUGGESTIONS_SHOWN));
  };
  const onKeyDown = (event) => {
    if (event.isComposing || closesSuggestions.current) return;
    const markup = event.target.closest('math-field') ? findMarkup(event) : null;
    if (event.key !== 'Escape' && !markup) return;
    event.preventDefault();
    event.stopPropagation();
    if (markup) toggleFieldColor(fieldRef.current, markup);
    else onClose({ select: true });
  };

  return html`
    <div class="math-popover-anchor" style=${position} onKeyDownCapture=${onKeyDownCapture} onKeyDown=${onKeyDown}>
      <div class="global-popover math-popover" ref=${panelRef} role="dialog">
        <div class=${`math-popover-field${target.display ? ' math-popover-display' : ''}`} ref=${fieldHostRef}></div>
      </div>
    </div>
  `;
}

export function openMathPopover(target) {
  closeOpened?.({ select: false });
  const container = document.createElement('div');
  document.body.appendChild(container);
  let unmount = null;
  const close = ({ select }) => {
    if (closeOpened !== close) return;
    closeOpened = null;
    unmount();
    container.remove();
    if (select) target.finish();
    else target.release();
  };
  closeOpened = close;
  unmount = mount(MathPopover, container, { target, onClose: close });
}
