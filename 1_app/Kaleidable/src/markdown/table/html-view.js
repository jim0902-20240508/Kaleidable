import { formatStyle, safeElement } from '../html-tags.js';
import { movedOrder } from '../../structure/boundary.js';
import { arrangeHtmlLines, columnAligns, decodeHtmlCell, encodeHtmlCell, formatHtmlSource, insertHtmlLine, keepsMerged, lineCount, mergeCells, ownerAt, parseHtmlSource, removeHtmlLines, replaceCells, setAlign, splitCells } from './html-source.js';
import { effectiveStyle } from './html-scope.js';
import { cellChange, cellChanges, columnChanges, copiedOrder, encodeCell, minimalChange, parseTable, rowChanges } from './source.js';

const HTML_START = /^\s*<table\b/i;

const range = length => Array.from({ length }, (_, index) => index);

function safeStyle(model, cell) {
  const style = formatStyle([...effectiveStyle(model, cell)]);
  return safeElement({ name: cell.tag, closing: false, attributes: [['style', style]] })?.attributes.style ?? '';
}

function viewCell(model, r, c) {
  const owner = ownerAt(model, r, c);
  const rowEnd = model.rows[r].to;
  const end = owner.from === undefined ? rowEnd : owner.from + owner.source.length;
  if (owner.r !== r || owner.c !== c) return { raw: '', text: '', markdown: '', from: Infinity, to: end };
  const text = decodeHtmlCell(owner.content);
  return { raw: owner.source ?? '', from: owner.from ?? Infinity, to: end, text, markdown: encodeCell(text), tag: owner.tag, style: safeStyle(model, owner) };
}

function readHtmlTable(text) {
  const model = parseHtmlSource(text);
  return {
    kind: 'html',
    text,
    model,
    columns: model.columns,
    rows: model.rows.map(({ from, to }, r) => ({ from, to, cells: range(model.columns).map(c => viewCell(model, r, c)) })),
    aligns: columnAligns(model),
    ownerOf: (r, c) => ownerAt(model, r, c),
    allows: (axis, order) => keepsMerged(model, axis, order),
  };
}

const changeTo = (table, next) => (next === table.model ? null : minimalChange(0, table.text, formatHtmlSource(next)));

function writtenModel(model, edits) {
  let next = model;
  const rows = Math.max(next.rows.length, ...edits.map(({ r }) => r + 1));
  while (next.rows.length < rows) next = insertHtmlLine(next, 'row', next.rows.length);
  const changed = new Map();
  edits.forEach(({ r, c, text }) => {
    const owner = ownerAt(next, r, c);
    const content = encodeHtmlCell(text);
    if (owner && owner.r === r && owner.c === c && owner.content !== content) changed.set(owner, { ...owner, content });
  });
  return changed.size > 0 ? replaceCells(next, changed) : next;
}

const ownersOf = (model, positions) => [...new Set(positions.map(({ r, c }) => ownerAt(model, r, c)).filter(Boolean))];

const htmlCellChanges = {
  write: (table, edits) => changeTo(table, writtenModel(table.model, edits)),
  replace: changeTo,
  merge: (table, positions) => changeTo(table, mergeCells(table.model, ownersOf(table.model, positions))),
  split: (table, positions) => changeTo(table, splitCells(table.model, ownersOf(table.model, positions))),
};

function lineChanges(axis) {
  const count = model => lineCount(model, axis);
  const arranged = (table, order) => order && changeTo(table, arrangeHtmlLines(table.model, axis, order));
  return {
    insert: (table, index) => changeTo(table, insertHtmlLine(table.model, axis, index)),
    duplicate: (table, indices) => arranged(table, copiedOrder(count(table.model), indices)),
    remove: (table, indices) => changeTo(table, removeHtmlLines(table.model, axis, indices)),
    move: (table, indices, boundary) => arranged(table, movedOrder(count(table.model), indices, boundary)),
    arrange: arranged,
  };
}

const MARKDOWN = { parse: parseTable, cellChange, cellChanges, rowChanges, columnChanges };

const HTML = {
  parse: readHtmlTable,
  cellChange: (table, r, c, text) => htmlCellChanges.write(table, [{ r, c, text }]),
  cellChanges: htmlCellChanges,
  rowChanges: lineChanges('row'),
  columnChanges: { ...lineChanges('column'), align: (table, indices, align) => changeTo(table, setAlign(table.model, indices, align)) },
};

export const tableFormat = text => (HTML_START.test(text) ? HTML : MARKDOWN);

export const isEditableHtml = text => HTML_START.test(text) && parseHtmlSource(text) !== null;
