import { isolateHistory } from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import { toggleMarkup } from '../../edit/markup-toggle.js';
import { shiftHeading, sortLines, toggleCallout } from './lines.js';
import { toggleBulletList, toggleNumberedList } from './lists.js';
import { traditionalChanges } from './traditional.js';

function selectedBlocks(state, ranges = state.selection.ranges) {
  const blocks = [];
  ranges.forEach((range) => {
    const first = state.doc.lineAt(range.from).number;
    const end = state.doc.lineAt(range.to);
    const last = !range.empty && end.from === range.to ? end.number - 1 : end.number;
    const previous = blocks.at(-1);
    if (previous && first <= previous.last) previous.last = Math.max(previous.last, last);
    else blocks.push({ first, last });
  });
  return blocks;
}

const blockIndexes = ({ first, last }) => Array.from({ length: last - first + 1 }, (_, offset) => first - 1 + offset);

function lineChange({ from, text: current }, text) {
  const shortest = Math.min(current.length, text.length);
  let end = 0;
  while (end < shortest && current.at(-1 - end) === text.at(-1 - end)) end += 1;
  let start = 0;
  while (start < shortest - end && current[start] === text[start]) start += 1;
  return { from: from + start, to: from + current.length - end, insert: text.slice(start, text.length - end) };
}

function dispatchChanges(view, specs) {
  if (specs.length === 0) return true;
  const changes = view.state.changes(specs);
  view.dispatch({ changes, selection: view.state.selection.map(changes, 1), annotations: isolateHistory.of('full'), scrollIntoView: true });
  return true;
}

function editLines(view, edits) {
  const { doc } = view.state;
  return dispatchChanges(view, edits.map(({ index, text }) => ({ line: doc.line(index + 1), text }))
    .filter(({ line, text }) => line.text !== text)
    .map(({ line, text }) => lineChange(line, text)));
}

function editBlocks(view, transform, blocks = selectedBlocks(view.state)) {
  const lines = view.state.doc.toJSON();
  return editLines(view, blocks.flatMap((block) => {
    const indexes = blockIndexes(block);
    return transform(indexes.map(index => lines[index])).map((text, offset) => ({ index: indexes[offset], text }));
  }));
}

const toggleList = toggle => (view, options) => editLines(view, toggle(view.state.doc.toJSON(), selectedBlocks(view.state).flatMap(blockIndexes), options));
const moveHeading = step => view => editBlocks(view, lines => lines.map(line => shiftHeading(line, step)));

function sortSelection(view, { sortLocale }) {
  const ranges = view.state.selection.ranges.filter(range => !range.empty);
  return editBlocks(view, lines => sortLines(lines, sortLocale), selectedBlocks(view.state, ranges));
}

function toggleMarkups(view, markup) {
  const { state } = view;
  const text = state.doc.toString();
  const edits = state.changeByRange((range) => {
    const { changes, from, to } = toggleMarkup(text, range.from, range.to, markup);
    return { changes, range: EditorSelection.range(from, to) };
  });
  view.dispatch(edits, { annotations: isolateHistory.of('full'), scrollIntoView: true });
  return true;
}

export const textCommands = {
  bulletList: toggleList(toggleBulletList),
  numberedList: toggleList(toggleNumberedList),
  promoteHeading: moveHeading(-1),
  demoteHeading: moveHeading(1),
  callout: (view, { calloutType }) => editBlocks(view, lines => toggleCallout(lines, calloutType)),
  sortLines: sortSelection,
  toggleMarkup: toggleMarkups,
};

export function convertToTraditional(view, map) {
  const { doc, selection } = view.state;
  const selected = selection.ranges.filter(range => !range.empty);
  const ranges = selected.length > 0 ? selected : selectedBlocks(view.state).map(({ first }) => doc.line(first));
  return dispatchChanges(view, ranges.flatMap(range => traditionalChanges(doc.sliceString(range.from, range.to), map)
    .map(({ from, to, insert }) => ({ from: range.from + from, to: range.from + to, insert }))));
}
