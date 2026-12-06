import { syntaxTree } from '@codemirror/language';
import { RangeSet } from '@codemirror/state';
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import { isPressed, touchesSelection } from './reveal.js';

const CALLOUT = /^([ \t]*(?:>[ \t]?)+)(\[!([A-Za-z0-9_-]+)\][+-]?)[ \t]*(.*)$/;
const TYPE_GROUPS = {
  note: ['note'],
  abstract: ['abstract', 'summary', 'tldr'],
  info: ['info', 'todo'],
  tip: ['tip', 'hint', 'important'],
  success: ['success', 'check', 'done'],
  question: ['question', 'help', 'faq'],
  warning: ['warning', 'caution', 'attention'],
  danger: ['failure', 'fail', 'missing', 'danger', 'error', 'bug'],
  example: ['example'],
  quote: ['quote', 'cite'],
};

const groupOf = type => Object.keys(TYPE_GROUPS).find(group => TYPE_GROUPS[group].includes(type.toLowerCase())) ?? 'note';

class TypeName extends WidgetType {
  constructor(name) {
    super();
    this.name = name;
  }

  eq(other) {
    return this.name === other.name;
  }

  toDOM() {
    const label = document.createElement('span');
    label.className = 'md-callout-type';
    label.textContent = this.name;
    return label;
  }

  ignoreEvent() {
    return false;
  }
}

function decorateCallout(state, node, ranges) {
  const first = state.doc.lineAt(node.from);
  const found = CALLOUT.exec(first.text);
  if (!found) return;
  const [, prefix, token, type, title] = found;
  const group = groupOf(type);
  const lastNumber = state.doc.lineAt(node.to).number;
  for (let number = first.number; number <= lastNumber; number++) {
    const classes = `md-callout md-callout-${group}${number === first.number ? ' md-callout-title' : ''}`;
    ranges.push(Decoration.line({ class: classes }).range(state.doc.line(number).from));
  }
  const from = first.from + prefix.length;
  const to = from + token.length;
  if (touchesSelection(state, first.from, first.to)) return;
  const name = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
  ranges.push(Decoration.replace(title ? {} : { widget: new TypeName(name) }).range(from, to));
}

function buildCallouts(view) {
  const ranges = [];
  const seen = new Set();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'Blockquote') return true;
        if (!seen.has(node.from)) decorateCallout(view.state, node, ranges);
        seen.add(node.from);
        return false;
      },
    });
  }
  return ranges.length > 0 ? Decoration.set(ranges, true) : RangeSet.empty;
}

export const calloutExtension = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = buildCallouts(view);
  }

  update(update) {
    const changed = update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state);
    if (isPressed(update.state)) {
      if (changed) this.decorations = this.decorations.map(update.changes);
      return;
    }
    if (changed || update.selectionSet || isPressed(update.startState)) this.decorations = buildCallouts(update.view);
  }
}, { decorations: plugin => plugin.decorations });
