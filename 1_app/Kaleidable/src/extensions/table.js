import { isolateHistory, redo, undo } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { Annotation, Facet, Prec, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, lineNumberWidgetMarker } from '@codemirror/view';
import { isEditableHtml, tableFormat } from '../markdown/table/html-view.js';
import { locateCell, newTable } from '../markdown/table/source.js';
import { matchesInRange, searchState } from './find.js';
import { replaceBlockText } from './block-replace.js';
import { htmlBlockEnd } from './html-blocks.js';
import { LineNumber } from './line-number.js';

const ESTIMATED_ROW_HEIGHT = 35;
const fromGrid = Annotation.define();
const hosts = new WeakMap();

export const tableMount = Facet.define({ combine: values => values[0] ?? null });

const parseTableText = text => tableFormat(text).parse(text);

function findTables(state) {
  const tables = [];
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    const htmlEnd = node.name === 'HTMLBlock' ? htmlBlockEnd(state, node) : null;
    if (node.name !== 'Table' && !htmlEnd) continue;
    const { from } = state.doc.lineAt(node.from);
    const { to } = state.doc.lineAt((htmlEnd ?? node).to);
    const text = state.sliceDoc(from, to);
    if (!htmlEnd || isEditableHtml(text)) tables.push({ from, to, text });
    node = htmlEnd ?? node;
  }
  return tables;
}

const contains = ({ from, to }, position) => from <= position && position <= to;

function findTyping(previous, tables, transaction) {
  const { head } = transaction.state.selection.main;
  if (transaction.annotation(fromGrid)) return null;
  const { changes } = transaction;
  const typing = previous.typing !== null && tables.find(table => contains(table, changes.mapPos(previous.typing)));
  if (typing && contains({ from: typing.from, to: typing.to + 1 }, head)) return typing.from;
  const current = tables.find(table => contains(table, head));
  if (!current) return null;
  const isNew = !previous.tables.some(({ from, to }) => changes.mapPos(from) <= current.to && changes.mapPos(to) >= current.from);
  return isNew && transaction.isUserEvent('input') ? current.from : null;
}

function buildValue(tables, typing) {
  const shown = tables.filter(table => table.from !== typing);
  const decorations = Decoration.set(shown.map(({ from, to, text }) => Decoration.replace({ widget: new TableWidget(text), block: true }).range(from, to)));
  return { tables, shown, typing, decorations };
}

const tableField = StateField.define({
  create: state => buildValue(findTables(state), null),
  update(value, transaction) {
    const changed = transaction.docChanged || syntaxTree(transaction.startState) !== syntaxTree(transaction.state);
    if (!changed && !(transaction.selection && value.typing !== null)) return value;
    const tables = changed ? findTables(transaction.state) : value.tables;
    return buildValue(tables, findTyping(value, tables, transaction));
  },
  provide: field => [
    EditorView.decorations.from(field, value => value.decorations),
    EditorView.atomicRanges.of(view => view.state.field(field, false)?.decorations ?? Decoration.none),
  ],
});

const shownTables = state => state.field(tableField, false)?.shown ?? [];
const tableAt = (state, position) => shownTables(state).find(table => contains(table, position));

function hostAt(view, from) {
  return [...view.contentDOM.querySelectorAll('.md-table-host')].find(host => view.posAtDOM(host) === from);
}

function cellOffset(table, r, c) {
  const row = table.rows[r];
  return row.cells[c]?.to ?? row.to;
}

function createModel(view, text, from) {
  const { matches, head } = searchState(view.state);
  const found = matches ? matchesInRange(view.state, matches, from, from + text.length) : [];
  return { table: parseTableText(text), matches: found.map(match => ({ from: match.from - from, to: match.to - from, current: match.to === head })) };
}

function createActions(view, host) {
  const start = () => view.posAtDOM(host);
  const current = () => {
    const found = tableAt(view.state, start());
    return found && { ...found, format: tableFormat(found.text), table: parseTableText(found.text) };
  };
  const dispatch = (found, change, spec) => {
    if (!change) return;
    view.dispatch({ ...spec, changes: { from: found.from + change.from, to: found.from + change.to, insert: change.insert } });
  };
  const changeLines = group => (name, ...values) => {
    const found = current();
    if (found) dispatch(found, found.format[group][name](found.table, ...values), { annotations: [fromGrid.of(true), isolateHistory.of('full')] });
  };
  return {
    editCell(r, c, text) {
      const found = current();
      if (found) dispatch(found, found.format.cellChange(found.table, r, c, text), { annotations: fromGrid.of(true), userEvent: 'input.type' });
    },
    changeCells: changeLines('cellChanges'),
    changeRows: changeLines('rowChanges'),
    changeColumns: changeLines('columnChanges'),
    replaceBlock(text) {
      const found = current();
      if (!found) return false;
      replaceBlockText(view, found.from, found.to, text);
      return true;
    },
    removeTable() {
      const found = current();
      if (!found) return;
      const to = Math.min(found.to + 1, view.state.doc.length);
      view.dispatch({ changes: { from: found.from, to }, selection: { anchor: found.from }, annotations: isolateHistory.of('full') });
      view.focus();
    },
    reveal(r, c) {
      const found = current();
      if (!found) return;
      const position = found.from + cellOffset(found.table, r, c);
      view.dispatch({ selection: { anchor: position }, effects: EditorView.scrollIntoView(position), annotations: fromGrid.of(true) });
    },
    leave(direction) {
      const found = current();
      if (found) leaveTable(view, found, direction);
    },
    undo: () => undo(view),
    redo: () => redo(view),
    measure: () => view.requestMeasure(),
  };
}

function leaveTable(view, { from, to }, direction) {
  const atEdge = direction < 0 ? from === 0 : to === view.state.doc.length;
  const edge = direction < 0 ? from : to;
  const anchor = direction < 0 ? Math.max(0, from - 1) : to + 1;
  view.dispatch({ changes: atEdge ? { from: edge, insert: '\n' } : undefined, selection: { anchor }, scrollIntoView: true, annotations: fromGrid.of(true) });
  view.focus();
}

class TableWidget extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }

  eq(other) {
    return this.text === other.text;
  }

  get estimatedHeight() {
    return this.text.split('\n').length * ESTIMATED_ROW_HEIGHT;
  }

  toDOM(view) {
    const host = document.createElement('div');
    host.className = 'md-table-host';
    const grid = view.state.facet(tableMount)(host, { table: parseTableText(this.text), matches: [] }, createActions(view, host));
    hosts.set(host, { grid, text: this.text });
    return host;
  }

  updateDOM(host) {
    const entry = hosts.get(host);
    if (!entry) return false;
    entry.text = this.text;
    entry.grid.update({ table: parseTableText(this.text), matches: [] });
    return true;
  }

  coordsAt(host, position) {
    const table = parseTableText(this.text);
    const found = locateCell(table, position);
    const { r, c } = table.ownerOf?.(found.r, found.c) ?? found;
    const cell = host.querySelectorAll('.md-table-row')[r]?.querySelector(`.md-table-cell[data-column="${c}"]`);
    if (!cell) return null;
    const { left, top, bottom } = cell.getBoundingClientRect();
    return { left, right: left, top, bottom };
  }

  ignoreEvent() {
    return true;
  }

  destroy(host) {
    hosts.get(host)?.grid.destroy();
    hosts.delete(host);
  }
}

const tableLineNumber = lineNumberWidgetMarker.of((view, widget, block) => (widget instanceof TableWidget ? new LineNumber(view.state.doc.lineAt(block.from).number) : null));

function enterCell(view, table, { r, c, caret }) {
  const host = hostAt(view, table.from);
  if (host) hosts.get(host).grid.edit(r, c, caret);
}

function enterAtSelection(view) {
  const { main, ranges } = view.state.selection;
  if (!view.hasFocus || !main.empty || ranges.length > 1) return;
  const found = tableAt(view.state, main.head);
  if (!found) return;
  const cell = locateCell(parseTableText(found.text), main.head - found.from);
  const host = hostAt(view, found.from);
  if (host && !hosts.get(host).grid.isEditing(cell.r, cell.c)) enterCell(view, found, cell);
}

const gridUpdates = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.removed = false;
    this.schedule();
  }

  update(update) {
    if (update.docChanged || update.selectionSet || update.viewportChanged || searchState(update.startState).matches !== searchState(update.state).matches) this.schedule();
    else if (update.focusChanged) this.schedule();
  }

  schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (this.removed) return;
      this.refresh();
      enterAtSelection(this.view);
    });
  }

  refresh() {
    this.view.contentDOM.querySelectorAll('.md-table-host').forEach((host) => {
      const entry = hosts.get(host);
      if (!entry) return;
      const model = createModel(this.view, entry.text, this.view.posAtDOM(host));
      if (model.matches.length > 0 || entry.marked) entry.grid.update(model);
      entry.marked = model.matches.length > 0;
    });
  }

  destroy() {
    this.removed = true;
  }
});

const isBlankLine = line => line.text.trim() === '';
const lineBeside = ({ doc }, line, step) => (line.number + step >= 1 && line.number + step <= doc.lines ? doc.line(line.number + step) : null);

function besideTable(state, line, step) {
  const next = lineBeside(state, line, step);
  return next && tableAt(state, step < 0 ? next.to : next.from);
}

function cursorLine({ doc, selection }) {
  const { main, ranges } = selection;
  return main.empty && ranges.length === 1 ? { head: main.head, line: doc.lineAt(main.head) } : null;
}

const firstCell = { r: 0, c: 0, caret: 'start' };
const lastRow = { r: Infinity, c: 0 };
const lastCell = { r: Infinity, c: Infinity };

function enterBeside(view, step, cell) {
  const cursor = cursorLine(view.state);
  const found = cursor && besideTable(view.state, cursor.line, step);
  if (!found) return false;
  enterCell(view, found, cell);
  return true;
}

function enterVertically(view, step) {
  const cursor = cursorLine(view.state);
  if (!cursor || !besideTable(view.state, cursor.line, step)) return false;
  const { head } = view.moveVertically(view.state.selection.main, step > 0);
  const staysInLine = head !== cursor.head && head >= cursor.line.from && head <= cursor.line.to;
  const atEdge = head === (step > 0 ? cursor.line.to : cursor.line.from);
  if (staysInLine && !atEdge) return false;
  return enterBeside(view, step, step > 0 ? firstCell : lastRow);
}

function enterHorizontally(view, step) {
  const cursor = cursorLine(view.state);
  if (!cursor || cursor.head !== (step > 0 ? cursor.line.to : cursor.line.from)) return false;
  return enterBeside(view, step, step > 0 ? firstCell : lastCell);
}

function protectTable(view, step) {
  const { state } = view;
  const cursor = cursorLine(state);
  if (!cursor || cursor.head !== (step > 0 ? cursor.line.to : cursor.line.from)) return false;
  const { line } = cursor;
  if (step < 0 || !isBlankLine(line)) {
    if (enterHorizontally(view, step)) return true;
  }
  const beside = lineBeside(state, line, step);
  if (!beside) return false;
  const [blank, text] = step < 0 ? [beside, line] : [line, beside];
  const above = isBlankLine(blank) && !isBlankLine(text) && !tableAt(state, text.from) ? besideTable(state, blank, -1) : null;
  if (!above) return false;
  enterCell(view, above, lastCell);
  return true;
}

function separateFromTable(view) {
  const cursor = cursorLine(view.state);
  if (!cursor || !isBlankLine(cursor.line) || !besideTable(view.state, cursor.line, -1)) return;
  view.dispatch({ changes: { from: cursor.line.from, insert: '\n' }, selection: { anchor: cursor.head + 1 }, userEvent: 'input' });
}

const isTyping = event => !event.ctrlKey && !event.metaKey && !event.altKey && (event.key.length === 1 || event.keyCode === 229);

const separateOnInput = EditorView.domEventHandlers({
  keydown(event, view) {
    if (isTyping(event) && !event.isComposing) separateFromTable(view);
    return false;
  },
  paste(event, view) {
    separateFromTable(view);
    return false;
  },
});

const tableKeys = Prec.highest(keymap.of([
  { key: 'ArrowUp', run: view => enterVertically(view, -1) },
  { key: 'ArrowDown', run: view => enterVertically(view, 1) },
  { key: 'ArrowLeft', run: view => enterHorizontally(view, -1) },
  { key: 'ArrowRight', run: view => enterHorizontally(view, 1) },
  ...['Backspace', 'Mod-Backspace'].map(key => ({ key, run: view => protectTable(view, -1) })),
  ...['Delete', 'Mod-Delete'].map(key => ({ key, run: view => protectTable(view, 1) })),
]));

export const tableExtension = [tableField, tableLineNumber, gridUpdates, tableKeys, separateOnInput];

export function insertTable(view, { newTable: size }) {
  const { doc, selection } = view.state;
  const line = doc.lineAt(selection.main.head);
  const next = line.number < doc.lines ? doc.line(line.number + 1) : null;
  const previous = line.number > 1 ? doc.line(line.number - 1) : null;
  const before = isBlankLine(line) ? (previous && !isBlankLine(previous) ? '\n' : '') : '\n\n';
  const after = next && isBlankLine(next) ? '' : '\n';
  const anchor = line.to + before.length;
  view.dispatch({ changes: { from: line.to, insert: `${before}${newTable(size)}${after}` }, selection: { anchor }, annotations: isolateHistory.of('full'), scrollIntoView: true });
  return true;
}

export function tableRows(view, block) {
  const found = tableAt(view.state, block.from);
  const host = found && hostAt(view, found.from);
  if (!host) return [];
  const { top } = host.getBoundingClientRect();
  const toHeight = position => block.top + (position - top) / view.scaleY;
  const { rows } = parseTableText(found.text);
  return [...host.querySelectorAll('.md-table-row')].slice(0, rows.length).map((element, index) => {
    const rect = element.getBoundingClientRect();
    return { from: found.from + rows[index].from, top: index === 0 ? block.top : toHeight(rect.top), bottom: toHeight(rect.bottom) };
  });
}
