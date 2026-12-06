import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import { GutterMarker, gutterLineClass } from '@codemirror/view';

class JumpMarker extends GutterMarker {
  elementClass = 'cm-jump-mark';
}

const marker = new JumpMarker();
const setMark = StateEffect.define();
const timers = new WeakMap();

export const jumpMark = StateField.define({
  create: () => RangeSet.empty,
  update(marks, transaction) {
    const effect = transaction.effects.findLast(item => item.is(setMark));
    if (!effect) return marks.map(transaction.changes);
    return effect.value === null ? RangeSet.empty : RangeSet.of([marker.range(effect.value)]);
  },
  provide: field => gutterLineClass.from(field),
});

export function markJump(view, position) {
  const duration = window.APP_STATE?.jumpMarkDuration ?? 0;
  clearTimeout(timers.get(view));
  if (duration <= 0) return;
  view.dispatch({ effects: setMark.of(view.state.doc.lineAt(position).from) });
  timers.set(view, setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: setMark.of(null) });
  }, duration));
}
