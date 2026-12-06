import { syntaxTree } from '@codemirror/language';
import { Annotation, Facet, Prec, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, lineNumberWidgetMarker } from '@codemirror/view';
import { mathMarkdownSyntaxExtension } from '@prosemark/core';
import { matchMath } from '../markdown/math-syntax.js';
import { replaceBlockText } from './block-replace.js';
import { LineNumber } from './line-number.js';
import { blockMenu } from './table-blocks.js';

const OPENING_CHARACTERS = ['$', '\\'].map(character => character.charCodeAt(0));
const FOLD_START = '▶';
const ESTIMATED_LINE_HEIGHT = 32;
const REPLACED_PARENTS = ['Table', 'HTMLBlock'];
const hosts = new WeakMap();
const fromPopover = Annotation.define();
const DRAG_SELECT = 'select.pointer';

export const mathRenderer = Facet.define({ combine: values => values[0] ?? null });
export const formulaSelected = Facet.define({ combine: values => values[0] ?? null });

function parseMath(context, next, position) {
  if (!OPENING_CHARACTERS.includes(next)) return -1;
  const found = matchMath(context.slice(context.offset, context.end), position - context.offset);
  if (!found) return -1;
  const at = offset => context.offset + offset;
  const children = [context.elt('MathFormula', at(found.contentFrom), at(found.contentTo))];
  if (found.contentFrom > found.from) children.unshift(context.elt('MathMark', position, at(found.contentFrom)));
  if (found.to > found.contentTo) children.push(context.elt('MathMark', at(found.contentTo), at(found.to)));
  return context.addElement(context.elt('Math', position, at(found.to), children));
}

export const mathSyntax = {
  ...mathMarkdownSyntaxExtension,
  parseInline: [{ name: 'Math', parse: parseMath, before: 'Escape' }],
};

function isReplacedByOther(state, node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (REPLACED_PARENTS.includes(parent.name)) return true;
    if (parent.name === 'CustomText' && state.sliceDoc(parent.from, parent.from + 1) === FOLD_START) return true;
  }
  return false;
}

function describeFormula(state, node, formula) {
  const open = state.sliceDoc(node.from, formula.from);
  const close = state.sliceDoc(formula.to, node.to);
  const block = state.doc.lineAt(node.from).from === node.from && state.doc.lineAt(node.to).to === node.to;
  return { from: node.from, to: node.to, contentFrom: formula.from, contentTo: formula.to, open, close, latex: state.sliceDoc(formula.from, formula.to), display: open !== '$', block };
}

function findFormulas(state) {
  const formulas = [];
  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name !== 'Math') return undefined;
      const { node } = ref;
      const formula = node.getChild('MathFormula');
      if (formula && !isReplacedByOther(state, node)) formulas.push(describeFormula(state, node, formula));
      return false;
    },
  });
  return formulas;
}

const touches = (formula, { from, to }) => formula.from <= to && from <= formula.to;

const touchedFormulas = (formulas, selection) => formulas.filter(formula => selection.ranges.some(range => touches(formula, range)));

function buildValue(formulas, selection) {
  const sources = touchedFormulas(formulas, selection);
  const shown = formulas.filter(formula => !sources.includes(formula));
  const ranges = shown.map(({ from, to, latex, display, block }) => Decoration.replace({ widget: new MathWidget(latex, display, block), block }).range(from, to));
  return { formulas, shown, sourceKey: sources.map(({ from }) => from).join(','), decorations: Decoration.set(ranges, true) };
}

const emptyValue = { formulas: [], shown: [], sourceKey: '', decorations: Decoration.none };

const formulaField = StateField.define({
  create: state => (state.facet(mathRenderer) ? buildValue(findFormulas(state), state.selection) : emptyValue),
  update(value, transaction) {
    const { state } = transaction;
    if (!state.facet(mathRenderer)) return emptyValue;
    const changed = transaction.docChanged || syntaxTree(transaction.startState) !== syntaxTree(state);
    if (!changed && !transaction.selection) return value;
    const formulas = changed ? findFormulas(state) : value.formulas;
    if (!changed && touchedFormulas(formulas, state.selection).map(({ from }) => from).join(',') === value.sourceKey) return value;
    return buildValue(formulas, state.selection);
  },
  provide: field => [
    EditorView.decorations.from(field, value => value.decorations),
    EditorView.atomicRanges.of(view => view.state.field(field, false)?.decorations ?? Decoration.none),
  ],
});

const shownFormulas = state => state.field(formulaField, false)?.shown ?? [];

function formulaOf(view, host) {
  if (!host.isConnected) return null;
  const from = view.posAtDOM(host);
  return shownFormulas(view.state).find(formula => formula.from === from) ?? null;
}

function showMarkup(view, host, entry) {
  const markup = view.state.facet(mathRenderer)?.markup(entry.latex, entry.display);
  if (markup === null || markup === undefined) host.textContent = entry.latex;
  else host.innerHTML = markup;
}

function selectFormula(view, host) {
  const formula = formulaOf(view, host);
  if (!formula) return false;
  view.focus();
  view.dispatch({ selection: { anchor: formula.from, head: formula.to }, scrollIntoView: true });
  return true;
}

function isOnScrollbar(host, event) {
  if (host.scrollWidth <= host.clientWidth && host.scrollHeight <= host.clientHeight) return false;
  const rect = host.getBoundingClientRect();
  return event.clientX - rect.left >= host.clientLeft + host.clientWidth || event.clientY - rect.top >= host.clientTop + host.clientHeight;
}

function onFormulaMenu(view, host, event) {
  const open = view.state.facet(blockMenu);
  const formula = formulaOf(view, host);
  if (!formula?.block || !open) return;
  const original = view.state.sliceDoc(formula.from, formula.to);
  const replace = (insert) => {
    const current = formulaOf(view, host);
    if (!current || view.state.sliceDoc(current.from, current.to) !== original) return false;
    replaceBlockText(view, current.from, current.to, insert);
    return true;
  };
  if (open({ x: event.clientX, y: event.clientY }, { kind: 'latex', text: original, replace })) event.preventDefault();
}

const PRIMARY_BUTTON = 0;
const SECONDARY_BUTTON = 2;

const hasOwnMenu = (view, host) => Boolean(view.state.facet(blockMenu)) && Boolean(hosts.get(host)?.block);

function onFormulaMouseDown(view, host, event) {
  if (isOnScrollbar(host, event)) return;
  if (event.button !== PRIMARY_BUTTON && (event.button !== SECONDARY_BUTTON || hasOwnMenu(view, host))) return;
  event.preventDefault();
  selectFormula(view, host);
}

class MathWidget extends WidgetType {
  constructor(latex, display, block) {
    super();
    this.latex = latex;
    this.display = display;
    this.block = block;
  }

  eq(other) {
    return this.latex === other.latex && this.display === other.display && this.block === other.block;
  }

  get estimatedHeight() {
    return this.block ? this.latex.split('\n').length * ESTIMATED_LINE_HEIGHT : -1;
  }

  toDOM(view) {
    const host = document.createElement(this.block ? 'div' : 'span');
    host.className = ['md-math', this.display && 'md-math-display', this.block && !this.display && 'md-math-block'].filter(Boolean).join(' ');
    const entry = { latex: this.latex, display: this.display, block: this.block };
    hosts.set(host, entry);
    showMarkup(view, host, entry);
    host.addEventListener('mousedown', event => onFormulaMouseDown(view, host, event));
    host.addEventListener('contextmenu', event => onFormulaMenu(view, host, event));
    return host;
  }

  updateDOM(host, view) {
    const entry = hosts.get(host);
    if (!entry || entry.display !== this.display || entry.block !== this.block) return false;
    entry.latex = this.latex;
    showMarkup(view, host, entry);
    return true;
  }

  ignoreEvent(event) {
    const host = event.target.closest?.('.md-math');
    return !host || !isOnScrollbar(host, event);
  }

  destroy(host) {
    hosts.delete(host);
  }
}

const formulaLineNumber = lineNumberWidgetMarker.of((view, widget, block) => (widget instanceof MathWidget && widget.block ? new LineNumber(view.state.doc.lineAt(block.from).number) : null));

function revealVertically(view, step) {
  const { main, ranges } = view.state.selection;
  if (!main.empty || ranges.length !== 1) return false;
  const line = view.state.doc.lineAt(main.head);
  const edge = step > 0 ? line.to + 1 : line.from - 1;
  const formula = shownFormulas(view.state).find(found => found.block && (step > 0 ? found.from : found.to) === edge);
  if (!formula) return false;
  const moved = view.moveVertically(main, step > 0).head;
  if (moved !== main.head && moved >= line.from && moved <= line.to) return false;
  view.dispatch({ selection: { anchor: step > 0 ? formula.from : formula.to }, scrollIntoView: true });
  return true;
}

const formulaKeys = Prec.high(keymap.of([
  { key: 'ArrowUp', run: view => revealVertically(view, -1) },
  { key: 'ArrowDown', run: view => revealVertically(view, 1) },
]));

function exactFormula(state, { from, to }) {
  const found = matchMath(state.sliceDoc(from, to));
  return found && found.from === 0 && found.to === to - from ? { from, to, contentFrom: from + found.contentFrom, contentTo: from + found.contentTo, display: found.display } : null;
}

function trackFormula(view, formula) {
  const { from, contentFrom } = formula;
  const close = view.state.sliceDoc(formula.contentTo, formula.to);
  const open = view.state.sliceDoc(from, contentFrom);
  let latex = view.state.sliceDoc(contentFrom, formula.contentTo);
  const isCurrent = () => view.state.sliceDoc(from, formula.to) === `${open}${latex}${close}`;
  return {
    latex,
    display: formula.display,
    fontSize: getComputedStyle(view.contentDOM).fontSize,
    write(next) {
      if (!view.dom.isConnected || !isCurrent()) return false;
      if (next === latex || matchMath(`${open}${next}${close}`)?.to !== open.length + next.length + close.length) return true;
      view.dispatch({ changes: { from: contentFrom, to: contentFrom + latex.length, insert: next }, annotations: fromPopover.of(true), userEvent: 'input.type' });
      latex = next;
      formula.to = contentFrom + latex.length + close.length;
      return true;
    },
    finish() {
      if (!view.dom.isConnected) return;
      view.focus();
      if (isCurrent()) view.dispatch({ selection: { anchor: from, head: formula.to }, annotations: fromPopover.of(true), scrollIntoView: true });
    },
    release() {
      if (view.dom.isConnected) view.dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    },
  };
}

function selectedFormula(update) {
  if (!update.selectionSet || !update.view.hasFocus) return null;
  if (update.transactions.some(transaction => transaction.annotation(fromPopover) || transaction.isUserEvent(DRAG_SELECT))) return null;
  const { main, ranges } = update.state.selection;
  return main.empty || ranges.length !== 1 ? null : exactFormula(update.state, main);
}

const formulaSelection = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.removed = false;
  }

  update(update) {
    const open = update.state.facet(formulaSelected);
    const formula = open && selectedFormula(update);
    if (formula) queueMicrotask(() => {
      if (!this.removed) open(trackFormula(this.view, formula));
    });
  }

  destroy() {
    this.removed = true;
  }
});

export const mathExtension = [formulaField, formulaLineNumber, formulaKeys, formulaSelection];
