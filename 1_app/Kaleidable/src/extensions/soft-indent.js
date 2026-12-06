import { ViewPlugin } from '@codemirror/view';
import { softIndentExtension } from '@prosemark/core';

function hasTextLine(view, position) {
  const { node } = view.domAtPos(position);
  const element = node instanceof HTMLElement ? node : node.parentElement;
  return Boolean(element?.closest('.cm-line'));
}

function textLineRanges(view) {
  const ranges = [];
  for (const { from, to } of view.visibleRanges) {
    for (let position = from; position <= to;) {
      const line = view.state.doc.lineAt(position);
      if (hasTextLine(view, line.from)) ranges.push({ from: line.from, to: line.from });
      position = line.to + 1;
    }
  }
  return ranges;
}

const textLinesOnly = view => ({
  state: view.state,
  visibleRanges: textLineRanges(view),
  domAtPos: view.domAtPos.bind(view),
  coordsForChar: view.coordsForChar.bind(view),
  coordsAtPos: view.coordsAtPos.bind(view),
});

const replacedLineGuard = ViewPlugin.define((view) => {
  const indent = view.plugin(softIndentExtension);
  if (!indent) return {};
  const measure = indent.measureIndents;
  indent.measureIndents = target => measure.call(indent, textLinesOnly(target));
  return {};
});

export const softIndent = [softIndentExtension, replacedLineGuard];
