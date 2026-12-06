import { Prec } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { foldableSyntaxFacet } from '@prosemark/core';
import { headingLine } from '../markdown/headings-find.js';
import { hiddenMark } from './custom-syntax.js';
import { imageDecoration, isImageTarget, resources } from './images.js';
import { touchesSelection } from './reveal.js';

const [EXCLAMATION, OPEN] = ['!', '['].map(mark => mark.charCodeAt(0));
const WIKI = /^(!?\[\[)([^[\]\n]+)\]\]/;
const DRAG_DISTANCE = 5;

function parseWiki(context, next, position) {
  if (next !== EXCLAMATION && next !== OPEN) return -1;
  const found = WIKI.exec(context.slice(position, context.end));
  if (!found) return -1;
  const end = position + found[0].length;
  return context.addElement(context.elt('WikiLink', position, end, [
    context.elt('WikiMark', position, position + found[1].length),
    context.elt('WikiMark', end - 2, end),
  ]));
}

export const wikiSyntax = {
  defineNodes: ['WikiLink', { name: 'WikiMark', style: tags.processingInstruction }],
  parseInline: [{ name: 'WikiLink', parse: parseWiki, before: 'Link' }],
};

function splitLink(body) {
  const bar = body.indexOf('|');
  const address = bar < 0 ? body : body.slice(0, bar);
  const hash = address.indexOf('#');
  return {
    target: (hash < 0 ? address : address.slice(0, hash)).trim(),
    heading: hash < 0 ? '' : address.slice(hash + 1).trim(),
    label: bar < 0 ? '' : body.slice(bar + 1),
    labelOffset: bar < 0 ? 0 : bar + 1,
  };
}

function decorateWiki(state, { node }) {
  const [, opening, body] = WIKI.exec(state.sliceDoc(node.from, node.to)) ?? [];
  if (!body) return [];
  const link = splitLink(body);
  const touched = touchesSelection(state, node.from, node.to);
  if (opening.startsWith('!') && isImageTarget(link.target)) return touched ? [] : [imageDecoration(node.from, node.to, link.target, link.label)];
  const contentFrom = node.from + opening.length + (link.label ? link.labelOffset : 0);
  const contentTo = node.to - 2;
  if (touched || contentFrom >= contentTo) return [];
  const attributes = { 'data-wiki': body };
  return [
    hiddenMark.range(node.from, contentFrom),
    Decoration.mark({ class: 'md-wikilink', attributes }).range(contentFrom, contentTo),
    hiddenMark.range(contentTo, node.to),
  ];
}

const wikiDecorations = foldableSyntaxFacet.of({
  nodePath: 'WikiLink',
  keepDecorationOnUnfold: true,
  buildDecorations: decorateWiki,
});

function follow(view, body) {
  const { target, heading } = splitLink(body);
  if (target) {
    view.state.facet(resources)?.openLinked(target, heading);
    return;
  }
  const line = headingLine(view.state.doc.toString(), heading);
  if (!line) return;
  const { from } = view.state.doc.line(line);
  view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'start' }) });
}

function wikiClicks() {
  let start = null;
  return Prec.highest(EditorView.domEventObservers({
    mousedown(event) {
      const body = event.target.closest?.('[data-wiki]')?.dataset.wiki;
      start = body && event.button === 0 ? { body, x: event.clientX, y: event.clientY } : null;
    },
    mouseup(event, view) {
      const pressed = start;
      start = null;
      if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_DISTANCE) follow(view, pressed.body);
    },
  }));
}

export const wikiExtension = [wikiDecorations, wikiClicks()];
