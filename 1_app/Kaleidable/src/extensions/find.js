import { ChangeSet, Compartment, Facet } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { ruleChanges } from '../search/batch/rules.js';

const matchMark = Decoration.mark({ class: 'search-match' });
const currentMark = Decoration.mark({ class: 'search-match search-match-current' });
const highlight = new Compartment();
const activeSearch = Facet.define({ combine: values => values[0] ?? null });

const selectedRanges = state => state.selection.ranges.filter(range => !range.empty);

function searchRanges(state) {
  const selected = selectedRanges(state);
  return selected.length > 0 ? selected : [{ from: 0, to: state.doc.length }];
}

function visibleParts(view) {
  const { state } = view;
  const parts = [];
  for (const visible of view.visibleRanges) {
    const from = state.doc.lineAt(visible.from).from;
    const to = state.doc.lineAt(visible.to).to;
    for (const range of searchRanges(state)) {
      const start = Math.max(from, range.from, parts.at(-1)?.to ?? 0);
      const end = Math.min(to, range.to);
      if (start < end) parts.push({ from: start, to: end });
    }
  }
  return parts;
}

function markMatches(view, matcher) {
  const { main } = view.state.selection;
  const marks = visibleParts(view).flatMap(part => matcher.matches(view.state.sliceDoc(part.from, part.to)).map(({ from, to }) => {
    const isCurrent = main.empty && main.head === part.from + to;
    return (isCurrent ? currentMark : matchMark).range(part.from + from, part.from + to);
  }));
  return Decoration.set(marks, true);
}

const highlightMatches = matcher => ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = markMatches(view, matcher);
  }

  update(update) {
    if (update.docChanged || update.viewportChanged || update.selectionSet) this.decorations = markMatches(update.view, matcher);
  }
}, { decorations: plugin => plugin.decorations });

const preview = new Compartment();

export const findExtension = [highlight.of([]), preview.of([])];

export function previewMatches(view, matcher, inSelection, index = null) {
  if (!matcher) {
    view.dispatch({ effects: preview.reconfigure([]) });
    return null;
  }
  const { state } = view;
  const ranges = inSelection ? selectedRanges(state) : [{ from: 0, to: state.doc.length }];
  const matches = ranges.flatMap(range => matcher.matches(state.sliceDoc(range.from, range.to)).map(({ from, to }) => ({ from: range.from + from, to: range.from + to })));
  const current = index === null || matches.length === 0 ? null : ((index % matches.length) + matches.length) % matches.length;
  const marks = matches.map(({ from, to }, position) => (position === current ? currentMark : matchMark).range(from, to));
  const effects = [preview.reconfigure(EditorView.decorations.of(Decoration.set(marks, true)))];
  if (current !== null) effects.push(EditorView.scrollIntoView(matches[current].from, { y: 'center' }));
  view.dispatch({ effects });
  return current;
}

export function showMatches(view, matcher) {
  view.dispatch({ effects: highlight.reconfigure(matcher ? [activeSearch.of(matcher), highlightMatches(matcher)] : []) });
}

export function searchState(state) {
  const { main } = state.selection;
  return { matches: state.facet(activeSearch), head: main.empty ? main.head : null };
}

export function matchesInRange(state, matcher, from, to) {
  return searchRanges(state).flatMap((range) => {
    const start = Math.max(from, range.from);
    const end = Math.min(to, range.to);
    if (start >= end) return [];
    return matcher.matches(state.sliceDoc(start, end)).map(match => ({ from: start + match.from, to: start + match.to }));
  });
}

export function matchPosition(view, matcher) {
  const matches = matcher.matches(view.state.doc.toString());
  const { main } = view.state.selection;
  return { current: main.empty ? matches.findIndex(({ to }) => to === main.head) + 1 : 0, total: matches.length };
}

function moveTo(view, found) {
  view.dispatch({ selection: { anchor: found.to }, effects: EditorView.scrollIntoView(found.to, { y: 'center' }) });
}

export function selectMatch(view, matcher, index) {
  const found = matcher.matches(view.state.doc.toString())[index];
  if (found) moveTo(view, found);
}

export function findMatch(view, matcher, backward) {
  const matches = matcher.matches(view.state.doc.toString());
  if (matches.length === 0) return false;
  const { main } = view.state.selection;
  const found = backward
    ? matches.findLast(({ to }) => to < main.from || (!main.empty && to === main.from)) ?? matches.at(-1)
    : matches.find(({ from, to }) => from >= main.to && to > main.to) ?? matches[0];
  moveTo(view, found);
  return true;
}

const LINE_BREAK = /\r\n?/g;

function rangeChanges(doc, ranges, rule) {
  let shift = 0;
  const changes = [];
  const nextRanges = ranges.map(({ from, to }) => {
    const found = ruleChanges(doc.sliceString(from, to), rule).map(change => ({ ...change, insert: change.insert.replace(LINE_BREAK, '\n') }));
    changes.push(...found.map(change => ({ from: from + change.from, to: from + change.to, insert: change.insert })));
    const start = from + shift;
    shift += found.reduce((sum, change) => sum + change.insert.length - (change.to - change.from), 0);
    return { from: start, to: to + shift };
  });
  return { changes, nextRanges };
}

export function batchReplacements(state, rules, inSelection) {
  let { doc } = state;
  let ranges = inSelection ? selectedRanges(state) : [{ from: 0, to: doc.length }];
  let changes = ChangeSet.empty(doc.length);
  let count = 0;
  rules.forEach((rule) => {
    const result = rangeChanges(doc, ranges, rule);
    if (result.changes.length === 0) return;
    const step = ChangeSet.of(result.changes, doc.length);
    doc = step.apply(doc);
    ranges = result.nextRanges;
    changes = changes.compose(step);
    count += result.changes.length;
  });
  return { changes, count };
}

export function replacementsInView(view, matcher, replacement) {
  const { state } = view;
  const changes = searchRanges(state).flatMap(range => matcher.replacementChanges(state.sliceDoc(range.from, range.to), replacement)
    .map(({ from, to, insert }) => ({ from: range.from + from, to: range.from + to, insert })));
  return { changes, inSelection: selectedRanges(state).length > 0 };
}
