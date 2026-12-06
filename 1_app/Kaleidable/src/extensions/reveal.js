import { Prec, StateEffect, StateField } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { foldExtension, hideExtension } from '@prosemark/core';

const RELEASE_EVENTS = ['mouseup', 'pointercancel', 'dragend', 'drop', 'blur'];

const setPressed = StateEffect.define();

const pressedField = StateField.define({
  create: () => false,
  update: (pressed, transaction) => transaction.effects.reduce((value, effect) => (effect.is(setPressed) ? effect.value : value), pressed),
});

export const isPressed = state => state.field(pressedField, false) ?? false;

export const touchesSelection = ({ selection }, from, to) => selection.ranges.some(range => range.from <= to && from <= range.to);

function holdWhilePressed(field) {
  const update = field.updateF;
  if (typeof update !== 'function') throw new Error('StateField.updateF is not available in this version of @codemirror/state');
  field.updateF = (decorations, transaction) => (isPressed(transaction.state) ? decorations.map(transaction.changes) : update(decorations, transaction));
}

[hideExtension, foldExtension].forEach(holdWhilePressed);

const releaseListener = ViewPlugin.fromClass(class {
  constructor(view) {
    this.events = new AbortController();
    const release = () => {
      if (!this.events.signal.aborted && isPressed(view.state)) view.dispatch({ selection: view.state.selection, effects: setPressed.of(false) });
    };
    RELEASE_EVENTS.forEach(name => window.addEventListener(name, release, { signal: this.events.signal }));
    if (isPressed(view.state)) queueMicrotask(release);
  }

  destroy() {
    this.events.abort();
  }
});

const pressListener = Prec.highest(EditorView.domEventObservers({
  mousedown(event, view) {
    if (event.button === 0) view.dispatch({ effects: setPressed.of(true) });
  },
}));

export const revealOnRelease = [pressedField, releaseListener, pressListener];
