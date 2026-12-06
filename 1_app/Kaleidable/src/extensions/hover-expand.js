import { Facet } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import { exposeLinkAddress } from '../environment/url-link.js';
import { touchesSelection } from './reveal.js';

export const inlineRenderer = Facet.define({ combine: values => values[0] ?? null });

class HoverExpandWidget extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }

  eq(other) {
    return this.text === other.text;
  }

  toDOM(view) {
    const host = document.createElement('span');
    host.innerHTML = view.state.facet(inlineRenderer)(this.text);
    host.addEventListener('pointerdown', exposeLinkAddress);
    host.addEventListener('toggle', () => view.requestMeasure());
    return host;
  }

  ignoreEvent() {
    return true;
  }
}

export function replaceWithHoverExpand(state, from, to) {
  if (touchesSelection(state, from, to)) return [];
  return [Decoration.replace({ widget: new HoverExpandWidget(state.sliceDoc(from, to)) }).range(from, to)];
}
