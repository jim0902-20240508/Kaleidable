import { EditorView } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { clickLinkHandler } from '@prosemark/core';

const DRAG_DISTANCE = 5;

const isDrag = (start, event) => Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >= DRAG_DISTANCE;

function steadyPointer(view, start) {
  let style = null;
  for (const makeStyle of view.state.facet(EditorView.mouseSelectionStyle)) {
    style = makeStyle === steadyPointer ? null : makeStyle(view, start);
    if (style) break;
  }
  if (!style) return null;
  let pressed = null;
  let dragging = false;
  return {
    update(update) {
      if (pressed && update.docChanged) pressed = pressed.map(update.changes);
      return style.update(update);
    },
    get(event, extend, multiple) {
      dragging ||= isDrag(start, event);
      if (dragging) return style.get(event, extend, multiple);
      pressed ||= style.get(event, extend, multiple);
      return pressed;
    },
  };
}

export const steadyPointerExtension = Prec.highest(EditorView.mouseSelectionStyle.of(steadyPointer));

export function clickOnlyLinks(open) {
  let start = null;
  let url = null;
  return [
    clickLinkHandler.of((target) => { url = target; }),
    Prec.highest(EditorView.domEventObservers({
      mousedown: (event) => {
        start = event;
        url = null;
      },
      mouseup: (event) => {
        if (url && event.button === 0 && start && !isDrag(start, event)) open(url);
        url = null;
      },
    })),
  ];
}
