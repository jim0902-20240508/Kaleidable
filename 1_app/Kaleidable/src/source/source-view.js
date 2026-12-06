import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../environment/editor-class-names.js';
import { EditorView, Decoration, ViewPlugin, keymap, lineNumbers } from '@codemirror/view';
import { Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { sourceCursorRow } from '../outline/cursor.js';
import { TAB_SIZE } from '../markdown/commands/lists.js';
import { HIERARCHY_LEVELS } from '@global/ui/hierarchy.js';
import { commitTable, table, viewSwitches } from '../document/table.js';
import { highlightMatcher } from '../search/highlight.js';
import { globalUndoManager } from '../document/undo.js';
import { clearSelection } from '../range/select.js';
import { showCopyToast } from '../environment/dom.js';
import { activeMatcher } from '../search/search.js';
import { minimalChange } from '../markdown/table/source.js';
import { jumpMark, markJump } from '../extensions/jump-mark.js';
import { applySource, headerToSource, rowsToSource } from './source-text.js';
import { fieldRanges } from './field-ranges.js';

const APPLY_DELAY_MS = 500;

export const sourceMode = signal(false);
const sourceError = signal('');
let applyPending = null;
let shownBody = null;
let shownRows = () => [];
let dirtyCheck = null;

export function flushSourceEdits() {
  if (!applyPending || applyPending()) return true;
  showCopyToast(t('source.not_applied', { error: sourceError.value }));
  return false;
}

export const isSourcePending = () => Boolean(dirtyCheck?.());

export function toggleSourceMode() {
  if (sourceMode.value && !flushSourceEdits()) return;
  if (!sourceMode.value) clearSelection();
  sourceMode.value = !sourceMode.value;
}

const columnMarks = Array.from({ length: HIERARCHY_LEVELS }, (_, index) => Decoration.mark({ class: `level-${index + 1}` }));
const searchMark = Decoration.mark({ class: 'search-match' });
const currentMark = Decoration.mark({ class: 'search-match search-match-current' });

function decorateFields(view, decorate) {
  const builder = new RangeSetBuilder();
  let nextLineStart = 0;
  view.visibleRanges.forEach(({ from, to }) => {
    for (let position = Math.max(from, nextLineStart); position <= to;) {
      const line = view.state.doc.lineAt(position);
      fieldRanges(line.text).forEach(([start, end], column) => decorate(builder, line, start, end, column, view.state.selection.main));
      position = line.to + 1;
      nextLineStart = position;
    }
  });
  return builder.finish();
}

function markColumn(builder, line, start, end, column) {
  if (end > start) builder.add(line.from + start, line.from + end, columnMarks[column % HIERARCHY_LEVELS]);
}

function fieldMatches(matcher, line, start, end) {
  const quoted = end - start >= 2 && line.text[start] === '"' && line.text[end - 1] === '"';
  let position = line.from + start + (quoted ? 1 : 0);
  return matcher.segments(quoted ? line.text.slice(start + 1, end - 1) : line.text.slice(start, end)).flatMap(({ text, match }) => {
    const from = position;
    position += text.length;
    return match ? [{ from, to: position }] : [];
  });
}

const markMatches = matcher => (builder, line, start, end, column, selection) => {
  fieldMatches(matcher, line, start, end).forEach(({ from, to }) => builder.add(from, to, from === selection.from && to === selection.to ? currentMark : searchMark));
};

function documentMatches(state, matcher) {
  return Array.from({ length: state.doc.lines }, (_, index) => state.doc.line(index + 1))
    .flatMap(line => fieldRanges(line.text).flatMap(([start, end]) => fieldMatches(matcher, line, start, end)));
}

const sourceRevision = signal(0);

const bumpSourceRevision = () => { sourceRevision.value = sourceRevision.peek() + 1; };

export function sourceMatchPosition(matcher) {
  sourceRevision.value;
  if (!shownBody) return null;
  const matches = documentMatches(shownBody.state, matcher);
  const { main } = shownBody.state.selection;
  return { current: matches.findIndex(({ from, to }) => from === main.from && to === main.to) + 1, total: matches.length };
}

function showMatch(pickMatch, matcher) {
  if (!shownBody) return;
  const matches = documentMatches(shownBody.state, matcher);
  if (matches.length === 0) return;
  const found = pickMatch(matches, shownBody.state.selection.main);
  shownBody.dispatch({ selection: { anchor: found.from, head: found.to }, effects: EditorView.scrollIntoView(found.from, { y: 'center' }) });
}

export function findInSource(matcher, backward = false) {
  showMatch((matches, main) => (backward
    ? matches.findLast(({ to }) => to <= main.from) ?? matches.at(-1)
    : matches.find(({ from }) => from >= main.to) ?? matches[0]), matcher);
}

export const selectInSource = (matcher, index) => showMatch(matches => matches[index], matcher);

export function revealSourceRow(row) {
  const index = shownRows().indexOf(row);
  if (!shownBody || index < 0 || index >= shownBody.state.doc.lines) return;
  const { from } = shownBody.state.doc.line(index + 1);
  shownBody.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'start' }) });
  markJump(shownBody, from);
}

const fieldDecorations = decorate => ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = decorateFields(view, decorate);
  }

  update(update) {
    if (update.docChanged || update.viewportChanged || update.selectionSet) this.decorations = decorateFields(update.view, decorate);
  }
}, { decorations: plugin => plugin.decorations });

const columnColors = fieldDecorations(markColumn);

const searchHighlight = (matcher) => {
  const active = activeMatcher(matcher);
  return active ? fieldDecorations(markMatches(active)) : [];
};

const lineWrapping = paged => (paged ? [] : EditorView.lineWrapping);

const numberAt = (numbers, line) => numbers[line - 1] ?? (numbers.at(-1) ?? 0) + line - numbers.length;

function numberGutters(numbers) {
  if (window.APP_STATE?.markdown?.lineNumbers === false) return { header: [], body: [] };
  const widest = String(Math.max(1, ...numbers));
  return {
    header: lineNumbers({ formatNumber: () => widest }),
    body: lineNumbers({ formatNumber: line => String(numberAt(numbers, line)) }),
  };
}

const singleLine = EditorState.transactionFilter.of((transaction) => {
  const { newDoc } = transaction;
  if (newDoc.lines === 1) return transaction;
  const changes = Array.from({ length: newDoc.lines - 1 }, (_, index) => {
    const { to } = newDoc.line(index + 1);
    return { from: to, to: to + 1 };
  });
  return [transaction, { changes, sequential: true }];
});

function insertTab(view) {
  view.dispatch(view.state.replaceSelection('\t'), { scrollIntoView: true, userEvent: 'input' });
  return true;
}

function replaceText(view, text) {
  const change = minimalChange(0, view.state.doc.toString(), text);
  if (change) view.dispatch({ changes: change, userEvent: 'sync' });
}

export function SourceView({ rows, numbers, page, paged }) {
  const headerRef = useRef(null);
  const bodyRef = useRef(null);
  const editors = useRef(null);
  const state = useRef({ timer: null, dirty: false, shown: rows, page, appliedTable: null, viewSwitch: viewSwitches.peek() }).current;
  const [refreshed, setRefreshed] = useState(0);
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const latestNumbers = useRef(numbers);
  latestNumbers.current = numbers;

  const showNumbers = () => {
    const { header, body, headerNumbers, bodyNumbers } = editors.current;
    const gutters = numberGutters(latestNumbers.current);
    header.dispatch({ effects: headerNumbers.reconfigure(gutters.header) });
    body.dispatch({ effects: bodyNumbers.reconfigure(gutters.body) });
  };

  const apply = () => {
    clearTimeout(state.timer);
    state.timer = null;
    if (!editors.current || !state.dirty || state.viewSwitch !== viewSwitches.peek()) return true;
    const { header, body } = editors.current;
    try {
      const result = applySource({ header: header.state.doc.toString(), body: body.state.doc.toString(), table: table.peek(), shown: state.shown });
      sourceError.value = '';
      state.dirty = false;
      state.shown = result.shown;
      state.appliedTable = result.table;
      commitTable(result.table);
      return true;
    } catch (error) {
      sourceError.value = error.message;
      return false;
    }
  };

  const showRows = () => {
    clearTimeout(state.timer);
    state.timer = null;
    state.dirty = false;
    state.shown = latestRows.current;
    state.appliedTable = null;
    sourceError.value = '';
    replaceText(editors.current.header, headerToSource(table.peek().columns));
    replaceText(editors.current.body, rowsToSource(latestRows.current));
    showNumbers();
  };

  const undoEdit = () => {
    if (!apply()) {
      showRows();
      return true;
    }
    return globalUndoManager.undo();
  };

  const runHistory = (undo) => {
    const done = undo ? undoEdit() : apply() && globalUndoManager.redo();
    state.appliedTable = null;
    if (undo) showCopyToast(done ? t('edit.undone') : t('edit.nothing_to_undo'));
    else showCopyToast(done ? t('edit.redone') : t('edit.nothing_to_redo'));
  };

  useEffect(() => {
    const isInside = element => Boolean(element) && (headerRef.current?.contains(element) || bodyRef.current?.contains(element));
    const search = new Compartment();
    const wrapping = new Compartment();
    const headerNumbers = new Compartment();
    const bodyNumbers = new Compartment();
    const gutters = numberGutters(numbers);
    const shared = [
      columnColors,
      EditorState.tabSize.of(window.APP_STATE?.markdown?.tabSize ?? TAB_SIZE),
      keymap.of([{ key: 'Tab', run: insertTab }]),
      wrapping.of(lineWrapping(paged)),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged || update.transactions.every(transaction => transaction.isUserEvent('sync'))) return;
        state.dirty = true;
        clearTimeout(state.timer);
        state.timer = setTimeout(apply, APPLY_DELAY_MS);
      }),
      EditorView.domEventHandlers({
        blur: (event) => {
          apply();
          if (!isInside(event.relatedTarget)) setRefreshed(count => count + 1);
        },
        keydown: (event) => {
          if (matchesHotkey(event, 'edit.undo')) runHistory(true);
          else if (matchesHotkey(event, 'edit.redo')) runHistory(false);
          else return false;
          event.preventDefault();
          return true;
        },
      }),
    ];
    const header = new EditorView({ doc: headerToSource(table.peek().columns), parent: headerRef.current, extensions: [headerNumbers.of(gutters.header), singleLine, ...shared] });
    const trackCursor = ({ doc, selection }) => { sourceCursorRow.value = latestRows.current[doc.lineAt(selection.main.head).number - 1]?.id ?? null; };
    const cursorTracking = EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      trackCursor(update.state);
      bumpSourceRevision();
    });
    const body = new EditorView({ doc: rowsToSource(rows), parent: bodyRef.current, extensions: [bodyNumbers.of(gutters.body), jumpMark, cursorTracking, search.of(searchHighlight(highlightMatcher.peek())), ...shared] });
    trackCursor(body.state);
    editors.current = { header, body, search, wrapping, headerNumbers, bodyNumbers };
    applyPending = apply;
    const isDirty = () => state.dirty;
    dirtyCheck = isDirty;
    shownBody = body;
    const rowsOfBody = () => latestRows.current;
    shownRows = rowsOfBody;
    bumpSourceRevision();
    body.focus();
    return () => {
      clearTimeout(state.timer);
      sourceCursorRow.value = null;
      if (applyPending === apply) applyPending = null;
      if (dirtyCheck === isDirty) dirtyCheck = null;
      if (shownBody === body) shownBody = null;
      if (shownRows === rowsOfBody) shownRows = () => [];
      editors.current = null;
      header.destroy();
      body.destroy();
      sourceError.value = '';
    };
  }, []);

  useEffect(() => {
    const { body, search } = editors.current;
    body.dispatch({ effects: search.reconfigure(searchHighlight(highlightMatcher.value)) });
  }, [highlightMatcher.value]);

  useEffect(() => {
    const { header, body, wrapping } = editors.current;
    [header, body].forEach(view => view.dispatch({ effects: wrapping.reconfigure(lineWrapping(paged)) }));
  }, [paged]);

  useEffect(() => {
    const { header, body } = editors.current;
    const samePage = state.page === page;
    if (state.dirty) return;
    state.page = page;
    if (samePage && state.appliedTable === table.value && (header.hasFocus || body.hasFocus)) return;
    showRows();
  }, [rows, table.value, page, refreshed]);

  return html`
    <div class=${`source-view${paged ? ' paged' : ''}`}>
      <div class="source-header">
        ${sourceError.value && html`<div key="error" class="source-error">${t('source.not_applied', { error: sourceError.value })}</div>`}
        <div key="header" class="source-editor" ref=${headerRef}></div>
      </div>
      <div class="source-editor" ref=${bodyRef}></div>
    </div>
  `;
}
