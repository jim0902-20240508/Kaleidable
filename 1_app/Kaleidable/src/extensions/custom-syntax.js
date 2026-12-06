import { Decoration } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { foldableSyntaxFacet } from '@prosemark/core';
import { customElement, matchCustom } from '../markdown/custom-syntax.js';
import { replaceWithHoverExpand } from './hover-expand.js';
import { touchesSelection } from './reveal.js';

const [EQUALS, FOLD_START] = ['=', '▶'].map(mark => mark.charCodeAt(0));
const ESCAPED = /(?:^|[^\\])(?:\\\\)*\\$/;

export const hiddenMark = Decoration.mark({ class: 'cm-hidden-token' });

function parseCustom(context, next, position) {
  if (next !== EQUALS && next !== FOLD_START) return -1;
  if (next === FOLD_START && ESCAPED.test(context.slice(context.offset, position))) return -1;
  const text = context.slice(position, context.end);
  const found = matchCustom(text);
  if (!found) return -1;
  const at = offset => position + offset;
  return context.addElement(context.elt('CustomText', position, at(found.to), [
    context.elt('CustomMark', position, at(found.contentFrom)),
    ...context.parser.parseInline(text.slice(found.contentFrom, found.contentTo), at(found.contentFrom)),
    context.elt('CustomMark', at(found.contentTo), at(found.to)),
  ]));
}

export const customSyntax = {
  defineNodes: ['CustomText', { name: 'CustomMark', style: tags.processingInstruction }],
  parseInline: [{ name: 'CustomText', parse: parseCustom, before: 'Emphasis' }],
};

function decorateCustom(state, { node }) {
  const found = matchCustom(state.sliceDoc(node.from, node.to));
  if (!found) return [];
  if (found.kind === 'fold') return replaceWithHoverExpand(state, node.from, node.to);
  const { tag, attributes } = customElement(found);
  const contentFrom = node.firstChild.to;
  const contentTo = node.lastChild.from;
  const content = Decoration.mark({ tagName: tag, attributes }).range(contentFrom, contentTo);
  if (touchesSelection(state, node.from, node.to)) return [content];
  return [hiddenMark.range(node.from, contentFrom), content, hiddenMark.range(contentTo, node.to)];
}

export const customExtension = foldableSyntaxFacet.of({
  nodePath: 'CustomText',
  keepDecorationOnUnfold: true,
  buildDecorations: decorateCustom,
});
