import { syntaxTree } from '@codemirror/language';
import { Facet } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { replaceBlockText } from './block-replace.js';

const KINDS = { csv: 'csv', tsv: 'tsv' };
const BOX_START = /^\s*[┌┏╔╭]/;
const BOX_ROW = /^\s*[│┃║]/m;

export const blockMenu = Facet.define({ combine: values => values[0] ?? null });

function fencedAt(state, position) {
  for (let node = syntaxTree(state).resolveInner(position, 1); node; node = node.parent) {
    if (node.name === 'FencedCode') return node.parent?.name === 'Document' ? node : null;
  }
  return null;
}

export function tableBlockAt(state, position) {
  const node = fencedAt(state, position);
  if (!node) return null;
  const first = state.doc.lineAt(node.from);
  const last = state.doc.lineAt(node.to);
  if (last.number - first.number < 2) return null;
  const info = first.text.trim().replace(/^[`~]+/, '').trim().toLowerCase();
  const text = state.sliceDoc(first.to + 1, last.from - 1);
  const kind = KINDS[info] ?? (BOX_START.test(text) && BOX_ROW.test(text) ? 'box' : null);
  return kind ? { kind, text, from: first.from, to: last.to } : null;
}

export function formulaBlockAt(state, position) {
  for (let node = syntaxTree(state).resolveInner(position, 1); node; node = node.parent) {
    if (node.name !== 'Math') continue;
    const isWholeLines = state.doc.lineAt(node.from).from === node.from && state.doc.lineAt(node.to).to === node.to;
    return isWholeLines ? { kind: 'latex', text: state.sliceDoc(node.from, node.to), from: node.from, to: node.to } : null;
  }
  return null;
}

export const tableBlockMenu = EditorView.domEventHandlers({
  contextmenu(event, view) {
    const open = view.state.facet(blockMenu);
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (!open || position === null || !view.state.selection.main.empty) return false;
    const found = tableBlockAt(view.state, position) ?? formulaBlockAt(view.state, position);
    if (!found) return false;
    const original = view.state.sliceDoc(found.from, found.to);
    const replace = (insert) => {
      if (view.state.sliceDoc(found.from, found.to) !== original) return false;
      replaceBlockText(view, found.from, found.to, insert);
      return true;
    };
    if (!open({ x: event.clientX, y: event.clientY }, { kind: found.kind, text: found.text, replace })) return false;
    event.preventDefault();
    return true;
  },
});
