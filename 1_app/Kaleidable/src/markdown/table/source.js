import { movedOrder } from '../../structure/boundary.js';

const PADDING = /^[ \t]+|[ \t]+$/g;
const LINE_BREAK = /<br\s*\/?>/gi;
const NEW_DELIMITER = '---';
const DELIMITERS = { '': '---', left: ':---', center: ':---:', right: '---:' };

const trim = text => text.replace(PADDING, '');
const isBlank = text => trim(text) === '';

function findPipes(line) {
  const pipes = [];
  let escaped = false;
  for (let index = 0; index < line.length; index++) {
    if (line[index] === '|' && !escaped) pipes.push(index);
    escaped = !escaped && line[index] === '\\';
  }
  return pipes;
}

function segmentsOf(line) {
  const pipes = findPipes(line);
  const leading = pipes.length > 0 && isBlank(line.slice(0, pipes[0]));
  const trailing = pipes.length > (leading ? 1 : 0) && isBlank(line.slice(pipes.at(-1) + 1));
  const starts = [...(leading ? [] : [0]), ...pipes.map(pipe => pipe + 1)];
  const ends = [...(leading ? pipes.slice(1) : pipes), line.length];
  const segments = starts.map((from, index) => ({ from, to: ends[index] }));
  return { leading, trailing, segments: trailing || isBlank(line.slice(starts.at(-1))) ? segments.slice(0, -1) : segments };
}

function parseLine(line, offset) {
  const { leading, trailing, segments } = segmentsOf(line);
  const cells = segments.map(({ from, to }) => {
    const raw = trim(line.slice(from, to));
    const start = raw === '' ? from : from + line.slice(from, to).indexOf(raw);
    return { from: offset + start, to: offset + (raw === '' ? to : start + raw.length), raw, text: decodeCell(raw) };
  });
  return { from: offset, to: offset + line.length, line, leading, trailing, cells };
}

function alignOf(raw) {
  const left = raw.startsWith(':');
  const right = raw.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return left ? 'left' : '';
}

export function encodeCell(text) {
  let escaped = false;
  let result = '';
  for (const character of trim(text.replace(/\r\n?/g, '\n'))) {
    if (character === '|' && !escaped) result += '\\';
    result += character === '\n' ? '<br>' : character;
    escaped = !escaped && character === '\\';
  }
  return result;
}

export function decodeCell(raw) {
  let escaped = false;
  let result = '';
  for (const character of raw) {
    if (character === '|' && escaped) result = result.slice(0, -1);
    result += character;
    escaped = !escaped && character === '\\';
  }
  return result.replace(LINE_BREAK, '\n');
}

export function parseTable(text) {
  let offset = 0;
  const lines = text.split('\n').map((line) => {
    const parsed = parseLine(line, offset);
    offset += line.length + 1;
    return parsed;
  });
  const [header, delimiter, ...body] = lines;
  const columns = header.cells.length;
  return { text, delimiter, columns, rows: [header, ...body], aligns: Array.from({ length: columns }, (_, index) => alignOf(delimiter.cells[index]?.raw ?? '')) };
}

const formatLine = raws => `|${raws.map(raw => (raw === '' ? '  ' : ` ${raw} `)).join('|')}|`;

export function minimalChange(from, before, after) {
  if (before === after) return null;
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  return { from: from + start, to: from + before.length - end, insert: after.slice(start, after.length - end) };
}

const rewriteRow = (row, raws) => minimalChange(row.from, row.line, formatLine(raws));

function paddedRaws(row, length) {
  const raws = row.cells.map(cell => cell.raw);
  return [...raws, ...Array(Math.max(0, length - raws.length)).fill('')];
}

function rowCellChange(row, c, text) {
  const cell = row.cells[c];
  const raw = encodeCell(text);
  if (raw === (cell?.raw ?? '')) return null;
  if (!cell || (raw === '' && !(row.leading && row.trailing))) return rewriteRow(row, paddedRaws(row, c + 1).with(c, raw));
  if (cell.raw === '') return { from: cell.from, to: cell.to, insert: ` ${raw} ` };
  const needsSpace = /\\$/.test(raw) && row.line[cell.to - row.from] === '|';
  return minimalChange(cell.from, cell.raw, needsSpace ? `${raw} ` : raw);
}

export const cellChange = (table, r, c, text) => rowCellChange(table.rows[r], c, text);

function editLine(source, edits) {
  return edits.reduce((line, { c, text }) => {
    const change = rowCellChange(parseLine(line, 0), c, text);
    return change ? line.slice(0, change.from) + change.insert + line.slice(change.to) : line;
  }, source);
}

const blankLine = table => formatLine(Array(table.columns).fill(''));

function replaceRows(table, [header, ...body]) {
  return minimalChange(0, table.text, [header, table.delimiter.line, ...body].join('\n'));
}

function writeCells(table, edits) {
  const byRow = Map.groupBy(edits, edit => edit.r);
  const count = Math.max(table.rows.length, ...edits.map(edit => edit.r + 1));
  const lines = Array.from({ length: count }, (_, r) => editLine(table.rows[r]?.line ?? blankLine(table), byRow.get(r) ?? []));
  return replaceRows(table, lines);
}

export function copiedOrder(count, indices) {
  const all = Array.from({ length: count }, (_, index) => index);
  const copies = all.filter(index => indices.includes(index));
  const after = copies.at(-1) + 1;
  return [...all.slice(0, after), ...copies, ...all.slice(after)];
}

const remainingOrder = (count, indices) => Array.from({ length: count }, (_, index) => index).filter(index => !indices.includes(index));

const arrangeRows = (table, order) => order && replaceRows(table, order.map(index => table.rows[index].line));

export const cellChanges = {
  write: writeCells,
};

export const rowChanges = {
  insert(table, index) {
    const row = table.rows[index];
    return row ? { from: row.from, to: row.from, insert: `${blankLine(table)}\n` } : { from: table.text.length, to: table.text.length, insert: `\n${blankLine(table)}` };
  },
  duplicate: (table, indices) => arrangeRows(table, copiedOrder(table.rows.length, indices)),
  remove: (table, indices) => arrangeRows(table, remainingOrder(table.rows.length, indices)),
  move: (table, indices, boundary) => arrangeRows(table, movedOrder(table.rows.length, indices, boundary)),
  arrange: arrangeRows,
};

function rewriteColumns(table, transform) {
  const { rows, delimiter, columns } = table;
  const [header, ...body] = rows.map(row => formatLine(transform(paddedRaws(row, columns), '')));
  return minimalChange(0, table.text, [header, formatLine(transform(paddedRaws(delimiter, columns), NEW_DELIMITER)), ...body].join('\n'));
}

const arrangeColumns = (table, order) => order && rewriteColumns(table, raws => [...order.map(index => raws[index]), ...raws.slice(table.columns)]);

export const columnChanges = {
  insert: (table, index) => rewriteColumns(table, (raws, blank) => raws.toSpliced(index, 0, blank)),
  duplicate: (table, indices) => arrangeColumns(table, copiedOrder(table.columns, indices)),
  remove: (table, indices) => arrangeColumns(table, remainingOrder(table.columns, indices)),
  move: (table, indices, boundary) => arrangeColumns(table, movedOrder(table.columns, indices, boundary)),
  align: (table, indices, align) => rewriteColumns(table, (raws, blank) => (blank ? raws.map((raw, index) => (indices.includes(index) ? DELIMITERS[align] : raw)) : raws)),
};

export function locateCell(table, offset) {
  const found = table.rows.findLastIndex(row => row.from <= offset);
  const r = Math.max(0, found);
  const c = table.rows[r].cells.findLastIndex(cell => cell.from <= offset);
  return { r, c: Math.min(Math.max(0, c), table.columns - 1) };
}

export function formatTable(matrix, aligns = []) {
  const columns = Math.max(1, ...matrix.map(row => row.length));
  const [header = [], ...body] = matrix;
  const line = row => formatLine(Array.from({ length: columns }, (_, index) => encodeCell(row[index] ?? '')));
  return [line(header), formatLine(Array.from({ length: columns }, (_, index) => DELIMITERS[aligns[index]] ?? NEW_DELIMITER)), ...body.map(line)].join('\n');
}

export function newTable({ rows, columns }) {
  const blank = formatLine(Array(columns).fill(''));
  return [blank, formatLine(Array(columns).fill(NEW_DELIMITER)), ...Array(rows).fill(blank)].join('\n');
}
