import { t } from '@global/config/locales.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { mathColorOf, themeMathColors, themedColor } from './math-color.js';
import { normalizeLatex } from './math-source.js';

const RENDERER = 'katex';
const EDITOR = 'mathlive';
const STYLESHEET = 'katex.min.css';
const FONTS = 'fonts/';
export const MATH_LAYERS = '.math-popover-anchor, .math-keyboard-slot, .ML__keyboard, #mathlive-suggestion-popover';
const KEYBOARD_SLOT = 'math-keyboard-slot';
const KEYBOARD_AREA = '#document-content';
const MENU = '.global-context-menu';
const FIELD = 'math-field';
const DEFAULT_OPTIONS = { macros: {}, arrayDisplayStyle: false, cellDisplayStyle: false };
const DISPLAY_STYLE = '\\displaystyle ';

let katex = null;
let mathlive = null;
let loading = null;

function addStylesheet(href) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

const mathOptions = () => window.APP_STATE?.markdown?.math ?? DEFAULT_OPTIONS;

const editorMacros = macros => Object.fromEntries(Object.entries(macros).map(([name, expansion]) => [name.slice(1), expansion]));

export function mathMarkup(latex, display, { inCell = false } = {}) {
  if (!katex) return null;
  const { macros, arrayDisplayStyle, cellDisplayStyle } = mathOptions();
  const source = inCell && cellDisplayStyle && !display ? `${DISPLAY_STYLE}${latex}` : latex;
  try {
    return themeMathColors(katex.renderToString(normalizeLatex(source, { arrayDisplayStyle }), { displayMode: display, throwOnError: false, strict: 'ignore', output: 'html', macros: { ...macros } }));
  } catch {
    return null;
  }
}

function renderedText(latex) {
  const holder = document.createElement('template');
  holder.innerHTML = mathMarkup(latex, false) ?? '';
  return holder.content.textContent.replace(/\s+/g, '');
}

export const showsSameFormula = (latex, other) => Boolean(katex) && renderedText(latex) === renderedText(other);

export function canEditVisually(latex) {
  if (!mathlive || normalizeLatex(latex) !== latex) return false;
  return mathlive.validateLatex(latex, { macros: editorMacros(mathOptions().macros) }).length === 0;
}

const fieldCommand = (field, command) => () => field.executeCommand(command);

function fitKeyboardSlot(slot) {
  const area = document.querySelector(KEYBOARD_AREA)?.getBoundingClientRect();
  slot.style.left = `${area?.left ?? 0}px`;
  slot.style.width = `${area?.width ?? window.innerWidth}px`;
}

function keyboardSlot() {
  let slot = document.querySelector(`.${KEYBOARD_SLOT}`);
  if (!slot) {
    slot = document.createElement('div');
    slot.className = KEYBOARD_SLOT;
    document.body.appendChild(slot);
    const refit = () => fitKeyboardSlot(slot);
    new ResizeObserver(refit).observe(document.querySelector(KEYBOARD_AREA) ?? document.body);
    window.addEventListener('resize', refit);
  }
  fitKeyboardSlot(slot);
  return slot;
}

export function showKeyboard() {
  window.mathVirtualKeyboard.container = keyboardSlot();
  window.mathVirtualKeyboard.show();
}

function toggleKeyboard() {
  if (window.mathVirtualKeyboard.visible) window.mathVirtualKeyboard.hide();
  else showKeyboard();
}

function fieldMenuItems(field, onShowSource) {
  const keyboardVisible = window.mathVirtualKeyboard.visible;
  return [
    ...editMenuItems({ copy: true, cut: true, paste: true, selectAll: true }, { copy: fieldCommand(field, 'copyToClipboard'), cut: fieldCommand(field, 'cutToClipboard'), paste: fieldCommand(field, 'pasteFromClipboard'), selectAll: fieldCommand(field, 'selectAll') }),
    { icon: 'undo2', text: t('edit.undo'), command: 'edit.undo', onSelect: fieldCommand(field, 'undo') },
    { icon: 'redo2', text: t('edit.redo'), command: 'edit.redo', onSelect: fieldCommand(field, 'redo') },
    { icon: 'code', text: t('math.edit_source'), onSelect: onShowSource },
    { icon: 'keyboard', text: t(keyboardVisible ? 'math.hide_keyboard' : 'math.show_keyboard'), onSelect: toggleKeyboard },
  ];
}

function openFieldMenu(event, field, onShowSource) {
  event.preventDefault();
  event.stopPropagation();
  openContextMenu({ x: event.clientX, y: event.clientY, items: fieldMenuItems(field, onShowSource) });
}

export function createMathField(latex, display, { onShowSource } = {}) {
  const field = new mathlive.MathfieldElement();
  field.defaultMode = display ? 'math' : 'inline-math';
  field.value = latex;
  field.mathVirtualKeyboardPolicy = 'manual';
  field.colorMap = name => themedColor(name, 'fg');
  field.backgroundColorMap = name => themedColor(name, 'bg');
  field.addEventListener('mount', () => {
    field.menuItems = [];
    field.macros = { ...field.macros, ...editorMacros(mathOptions().macros) };
    field.value = latex;
  }, { once: true });
  field.addEventListener('contextmenu', event => openFieldMenu(event, field, onShowSource), { capture: true });
  field.addEventListener('unmount', () => window.mathVirtualKeyboard?.hide());
  return field;
}

function keepFieldFocus(event) {
  if (event.target.closest?.(MENU) && document.activeElement?.closest?.(FIELD)) event.preventDefault();
}

export function toggleFieldColor(field, markup) {
  const found = mathColorOf(markup);
  if (!found) return;
  field.executeCommand(['applyStyle', found.kind === 'fg' ? { color: found.color } : { backgroundColor: found.color }]);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

export const mathTools = { markup: mathMarkup };

const SUGGESTIONS = 'mathlive-suggestion-popover';
const KEPT_REFCOUNT = '2';

function keepSuggestionsMounted() {
  const pinned = new MutationObserver((records) => {
    records.forEach(({ target }) => {
      if (target.isConnected && target.dataset.refcount !== KEPT_REFCOUNT) target.remove();
    });
  });
  const pin = (panel) => {
    panel.dataset.refcount = KEPT_REFCOUNT;
    pinned.observe(panel, { attributes: true, attributeFilter: ['data-refcount'] });
  };
  new MutationObserver(() => {
    const panel = document.getElementById(SUGGESTIONS);
    if (panel && panel.dataset.refcount !== KEPT_REFCOUNT) pin(panel);
  }).observe(document.body, { childList: true });
}

async function loadRenderer() {
  const module = await import(RENDERER);
  addStylesheet(new URL(STYLESHEET, import.meta.resolve(RENDERER)).href);
  katex = module.default;
}

async function loadEditor() {
  const module = await import(EDITOR);
  const base = import.meta.resolve(EDITOR);
  module.MathfieldElement.fontsDirectory = new URL(FONTS, base).href;
  module.MathfieldElement.soundsDirectory = null;
  document.addEventListener('mousedown', keepFieldFocus, true);
  keepSuggestionsMounted();
  mathlive = module;
}

export function loadMath() {
  if (loading) return loading;
  loadEditor().catch(error => console.warn('MathLive 載入失敗，公式只能修改原文:', error.message));
  loading = loadRenderer().then(() => mathTools).catch((error) => {
    console.warn('KaTeX 載入失敗，公式顯示原文:', error.message);
    return null;
  });
  return loading;
}
