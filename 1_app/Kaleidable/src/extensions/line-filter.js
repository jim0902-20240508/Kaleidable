import { EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';

const setHidden = StateEffect.define();
const hidden = Decoration.replace({ block: true });

const hiddenLines = StateField.define({
  create: () => Decoration.none,
  update(value, transaction) {
    const effect = transaction.effects.find(item => item.is(setHidden));
    return effect ? effect.value : value.map(transaction.changes);
  },
  provide: field => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of(view => view.state.field(field)),
  ],
});

function removesHidden(transaction) {
  let removes = false;
  const ranges = transaction.startState.field(hiddenLines);
  transaction.changes.iterChangedRanges((from, to) => {
    if (to === from) return;
    ranges.between(from, to, (start, end) => {
      if (to > start - 1 && from < end + 1) removes = true;
    });
  });
  return removes;
}

const keepHidden = EditorState.transactionFilter.of(transaction => (
  transaction.docChanged && (transaction.isUserEvent('delete') || transaction.isUserEvent('input')) && removesHidden(transaction) ? [] : transaction
));

export const lineFilterExtension = [Prec.highest(hiddenLines), keepHidden];

export function hideLines(view, ranges) {
  const { doc } = view.state;
  const decorations = ranges
    .filter(([first]) => first <= doc.lines)
    .map(([first, last]) => hidden.range(doc.line(first).from, doc.line(Math.min(last, doc.lines)).to));
  if (decorations.length === 0 && view.state.field(hiddenLines).size === 0) return;
  view.dispatch({ effects: setHidden.of(Decoration.set(decorations)) });
}
