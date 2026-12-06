import { syntaxTree } from '@codemirror/language';
import { Facet, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, lineNumberWidgetMarker } from '@codemirror/view';
import { foldableSyntaxFacet } from '@prosemark/core';
import { exposeLinkAddress } from '../environment/url-link.js';
import { HOVER_EXPAND } from '../markdown/custom-syntax.js';
import { isHoverExpand, isInlineTag, isVoidTag, safeElement } from '../markdown/html-tags.js';
import { isEditableHtml } from '../markdown/table/html-view.js';
import { hiddenMark } from './custom-syntax.js';
import { replaceWithHoverExpand } from './hover-expand.js';
import { htmlBlockEnd, tagOf } from './html-blocks.js';
import { LineNumber } from './line-number.js';
import { isPressed, touchesSelection } from './reveal.js';

const ESTIMATED_LINE_HEIGHT = 26;
const INTERACTIVE = `summary, a[data-url], span.${HOVER_EXPAND}`;
const PARAGRAPH = 'p';

export const htmlRenderer = Facet.define({ combine: values => values[0] ?? null });

class LineBreak extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    return document.createElement('br');
  }

  ignoreEvent() {
    return false;
  }
}

const lineBreak = Decoration.replace({ widget: new LineBreak() });

function findClosing(state, opening, name) {
  let depth = 1;
  for (let node = opening.nextSibling; node; node = node.nextSibling) {
    const tag = node.name === 'HTMLTag' ? tagOf(state, node) : null;
    if (tag?.name !== name || isVoidTag(tag)) continue;
    depth += tag.closing ? -1 : 1;
    if (depth === 0) return node;
  }
  return null;
}

function decorateTag(state, { node }) {
  const tag = tagOf(state, node);
  if (!tag || tag.closing || !(isInlineTag(tag) || tag.name === PARAGRAPH)) return [];
  if (tag.name === 'br') return touchesSelection(state, node.from, node.to) ? [] : [lineBreak.range(node.from, node.to)];
  const closing = isVoidTag(tag) ? null : findClosing(state, node, tag.name);
  if (!closing) return [];
  if (isHoverExpand(tag)) return replaceWithHoverExpand(state, node.from, closing.to);
  const { tag: name, attributes } = safeElement(tag);
  const tagName = name === PARAGRAPH ? 'span' : name;
  const content = node.to < closing.from ? [Decoration.mark({ tagName, attributes }).range(node.to, closing.from)] : [];
  if (touchesSelection(state, node.from, closing.to)) return content;
  return [hiddenMark.range(node.from, node.to), ...content, hiddenMark.range(closing.from, closing.to)];
}

const inlineTags = foldableSyntaxFacet.of({
  nodePath: 'HTMLTag',
  keepDecorationOnUnfold: true,
  buildDecorations: decorateTag,
});

function findBlocks(state) {
  const blocks = [];
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    const end = node.name === 'HTMLBlock' ? htmlBlockEnd(state, node) : null;
    if (!end) continue;
    const { from } = state.doc.lineAt(node.from);
    const { to } = state.doc.lineAt(end.to);
    const text = state.sliceDoc(from, to);
    if (!isEditableHtml(text)) blocks.push({ from, to, text });
    node = end;
  }
  return blocks;
}

class HtmlWidget extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }

  eq(other) {
    return this.text === other.text;
  }

  get estimatedHeight() {
    return this.text.split('\n').length * ESTIMATED_LINE_HEIGHT;
  }

  toDOM(view) {
    const host = document.createElement('div');
    host.className = 'md-html';
    host.innerHTML = view.state.facet(htmlRenderer)(this.text);
    host.addEventListener('pointerdown', exposeLinkAddress);
    host.addEventListener('toggle', () => view.requestMeasure(), true);
    return host;
  }

  ignoreEvent(event) {
    return Boolean(event.target.closest?.(INTERACTIVE));
  }
}

function buildValue(state, blocks) {
  const shown = blocks.filter(({ from, to }) => !touchesSelection(state, from, to));
  const decorations = Decoration.set(shown.map(({ from, to, text }) => Decoration.replace({ widget: new HtmlWidget(text), block: true }).range(from, to)));
  return { blocks, shown, decorations, outdated: false };
}

function moveValue(value, changes) {
  const shown = value.shown.map(block => ({ ...block, from: changes.mapPos(block.from, 1), to: changes.mapPos(block.to, -1) }));
  return { ...value, shown, decorations: value.decorations.map(changes), outdated: true };
}

const blockField = StateField.define({
  create: state => buildValue(state, findBlocks(state)),
  update(value, transaction) {
    const changed = transaction.docChanged || syntaxTree(transaction.startState) !== syntaxTree(transaction.state);
    if (isPressed(transaction.state)) return changed ? moveValue(value, transaction.changes) : value;
    if (!changed && !transaction.selection && !value.outdated) return value;
    return buildValue(transaction.state, changed || value.outdated ? findBlocks(transaction.state) : value.blocks);
  },
  provide: field => EditorView.decorations.from(field, value => value.decorations),
});

const shownBlocks = state => state.field(blockField, false)?.shown ?? [];

export const isInsideHtml = (state, position) => shownBlocks(state).some(({ from, to }) => from <= position && position <= to);

export const htmlBlocksChanged = ({ startState, state }) => shownBlocks(startState) !== shownBlocks(state);

const blockLineNumber = lineNumberWidgetMarker.of((view, widget, block) => (widget instanceof HtmlWidget ? new LineNumber(view.state.doc.lineAt(block.from).number) : null));

export const htmlExtension = [inlineTags, blockField, blockLineNumber];
