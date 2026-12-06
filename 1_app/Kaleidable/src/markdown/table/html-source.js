import { findTags, formatStyle, parseStyle } from '../html-tags.js';

const STRUCTURE = ['table', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'];
const SECTIONS = ['thead', 'tbody', 'tfoot'];
const CELL_TAGS = ['th', 'td'];
const SPAN_NAMES = ['colspan', 'rowspan'];
const STRUCTURE_AHEAD = `(?=\\/?(?:${STRUCTURE.join('|')})\\b)`;
const RAW_STRUCTURE = new RegExp(`<${STRUCTURE_AHEAD}`, 'gi');
const ESCAPED_STRUCTURE = new RegExp(`&lt;${STRUCTURE_AHEAD}`, 'gi');
const LINE_BREAK = /<br\s*\/?>/gi;
const SOURCE_BREAK = /\s*\r?\n\s*/g;
const ALIGN_NAME = 'text-align';

export const SIDES = ['top', 'right', 'bottom', 'left'];
const OPPOSITE = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };

const range = length => Array.from({ length }, (_, index) => index);

export const encodeHtmlCell = text => text.replace(/\r\n?/g, '\n').trim().replace(RAW_STRUCTURE, '&lt;').replaceAll('\n', '<br>');
export const decodeHtmlCell = content => content.replace(LINE_BREAK, '\n').replace(ESCAPED_STRUCTURE, '<');

const spanOf = (attributes, name) => Math.max(1, Math.floor(Number(attributes.find(([key]) => key === name)?.[1])) || 1);

function readRows(text) {
  const tags = findTags(text);
  const rows = [];
  const cols = [];
  let table = null;
  let section = null;
  let row = null;
  let cell = null;
  let last = 0;
  let closed = false;
  for (const tag of tags) {
    if (!STRUCTURE.includes(tag.name)) {
      if (cell) continue;
      return null;
    }
    if (closed) return null;
    if (cell) {
      const inner = text.slice(last, tag.from);
      cell.from = last + inner.length - inner.trimStart().length;
      cell.source = inner.trim();
      cell.content = cell.source.replace(SOURCE_BREAK, ' ');
      row.to = tag.to;
      cell = null;
    } else if (text.slice(last, tag.from).trim()) return null;
    last = tag.to;
    if (tag.name === 'table') {
      if (!tag.closing) {
        if (table !== null) return null;
        table = tag.raw;
      } else closed = true;
    } else if (table === null) return null;
    else if (tag.name === 'colgroup') {
      if (!tag.closing && tag.attributes.length > 0) return null;
    } else if (tag.name === 'col') {
      if (rows.length > 0) return null;
      const attributes = tag.attributes.filter(([key]) => key !== 'span');
      if (!tag.closing) cols.push(...range(spanOf(tag.attributes, 'span')).map(() => attributes));
    } else if (SECTIONS.includes(tag.name)) {
      section = tag.closing ? null : { name: tag.name, raw: tag.raw };
      row = null;
    } else if (tag.name === 'tr') {
      if (tag.closing && row) row.to = tag.to;
      row = tag.closing ? null : { raw: tag.raw, section, cells: [], from: tag.from, to: tag.to };
      if (row) rows.push(row);
    } else if (!tag.closing) {
      if (!row) return null;
      cell = { tag: tag.name, attributes: tag.attributes, content: '' };
      row.cells.push(cell);
    }
  }
  return closed && !text.slice(last).trim() ? { table, rows, cols } : null;
}

function placeCells(rows) {
  const taken = new Set();
  const cells = [];
  let columns = 0;
  for (const [r, row] of rows.entries()) {
    let c = 0;
    for (const found of row.cells) {
      while (taken.has(`${r}:${c}`)) c += 1;
      const rs = Math.min(spanOf(found.attributes, 'rowspan'), rows.length - r);
      const cs = spanOf(found.attributes, 'colspan');
      for (let y = r; y < r + rs; y++) {
        for (let x = c; x < c + cs; x++) {
          if (taken.has(`${y}:${x}`)) return null;
          taken.add(`${y}:${x}`);
        }
      }
      cells.push({ r, c, rs, cs, tag: found.tag, attributes: found.attributes.filter(([key]) => !SPAN_NAMES.includes(key)), content: found.content, source: found.source, from: found.from });
      c += cs;
      columns = Math.max(columns, c);
    }
  }
  return { cells, columns };
}

const blankCell = (r, c, tag = 'td', attributes = []) => ({ r, c, rs: 1, cs: 1, tag, attributes, content: '' });

function withHoles(model) {
  const taken = new Set(model.cells.flatMap(cell => range(cell.rs).flatMap(y => range(cell.cs).map(x => `${cell.r + y}:${cell.c + x}`))));
  const holes = range(model.rows.length).flatMap(r => range(model.columns).filter(c => !taken.has(`${r}:${c}`)).map(c => blankCell(r, c)));
  return { ...model, cells: [...model.cells, ...holes].sort((a, b) => a.r - b.r || a.c - b.c) };
}

export function parseHtmlSource(text) {
  const source = text.trimEnd();
  if (!/^\s*<table\b/i.test(source) || source.includes('<!--')) return null;
  const found = readRows(source);
  if (!found || found.rows.length === 0) return null;
  const placed = placeCells(found.rows);
  if (!placed || placed.columns === 0) return null;
  const rows = found.rows.map(({ raw, section, from, to }) => ({ raw, section, from, to }));
  return withHoles({ table: found.table, rows, cols: found.cols.slice(0, placed.columns), cells: placed.cells, columns: placed.columns });
}

const attributeText = ([key, value]) => ` ${key}="${value.replaceAll('"', '&quot;')}"`;

function cellSource({ tag, attributes, content, rs, cs }) {
  const spans = [rs > 1 && ['rowspan', String(rs)], cs > 1 && ['colspan', String(cs)]].filter(Boolean);
  return `<${tag}${[...spans, ...attributes].map(attributeText).join('')}>${content}</${tag}>`;
}

export const tagSource = (name, attributes) => `<${name}${attributes.map(attributeText).join('')}>`;
export const tagAttributes = raw => findTags(raw)[0]?.attributes ?? [];

const columnGroup = ({ cols, columns }) => (cols.some(attributes => attributes.length > 0) ? [`<colgroup>${range(columns).map(c => tagSource('col', cols[c] ?? [])).join('')}</colgroup>`] : []);

export function formatHtmlSource(model) {
  const lines = [model.table, ...columnGroup(model)];
  let section = null;
  model.rows.forEach((row, r) => {
    if (row.section !== section) {
      if (section) lines.push(`</${section.name}>`);
      if (row.section) lines.push(row.section.raw);
      section = row.section;
    }
    lines.push(`${row.raw}${model.cells.filter(cell => cell.r === r).map(cellSource).join('')}</tr>`);
  });
  if (section) lines.push(`</${section.name}>`);
  return [...lines, '</table>'].join('\n');
}

export const ownerAt = (model, r, c) => model.cells.find(cell => r >= cell.r && r < cell.r + cell.rs && c >= cell.c && c < cell.c + cell.cs) ?? null;

export const replaceCells = (model, changed) => ({ ...model, cells: model.cells.map(cell => changed.get(cell) ?? cell) });

const AXES = { row: { start: 'r', span: 'rs' }, column: { start: 'c', span: 'cs' } };

export const lineCount = (model, axis) => (axis === 'row' ? model.rows.length : model.columns);

function movedSpan(order, start, span) {
  const inside = old => old !== null && old >= start && old < start + span;
  const kept = order.flatMap((old, index) => {
    if (inside(old)) return [index];
    if (old !== null) return [];
    const before = order.slice(0, index).findLast(item => item !== null);
    const after = order.slice(index + 1).find(item => item !== null);
    return inside(before) && inside(after) ? [index] : [];
  });
  return kept.length > 0 ? { start: kept[0], span: kept.length } : null;
}

function reshape(model, axis, order) {
  const { start, span } = AXES[axis];
  const cells = model.cells.flatMap((cell) => {
    const moved = movedSpan(order, cell[start], cell[span]);
    return moved ? [{ ...cell, [start]: moved.start, [span]: moved.span }] : [];
  });
  if (axis === 'column') return withHoles({ ...model, columns: order.length, cols: order.map(old => model.cols[old] ?? []), cells });
  const rows = order.map((old, index) => model.rows[old ?? order[index - 1] ?? order[index + 1]]).map((row, index) => (order[index] === null ? { raw: '<tr>', section: row.section } : row));
  return withHoles({ ...model, rows, cells });
}

export const insertHtmlLine = (model, axis, index) => reshape(model, axis, range(lineCount(model, axis)).toSpliced(index, 0, null));

export function removeHtmlLines(model, axis, indices) {
  const order = range(lineCount(model, axis)).filter(index => !indices.includes(index));
  return order.length > 0 ? reshape(model, axis, order) : model;
}

const runStarts = (order, start, span) => order.flatMap((old, index) => (old === start && range(span).every(offset => order[index + offset] === start + offset) ? [index] : []));

export function keepsMerged(model, axis, order) {
  const { start, span } = AXES[axis];
  return model.cells.filter(cell => cell[span] > 1).every((cell) => {
    const used = order.filter(old => old >= cell[start] && old < cell[start] + cell[span]).length;
    return used === runStarts(order, cell[start], cell[span]).length * cell[span];
  });
}

export function arrangeHtmlLines(model, axis, order) {
  const { start, span } = AXES[axis];
  const cells = model.cells.flatMap(cell => runStarts(order, cell[start], cell[span]).map(index => ({ ...cell, [start]: index }))).sort((a, b) => a.r - b.r || a.c - b.c);
  if (axis === 'column') return { ...model, columns: order.length, cols: order.map(old => model.cols[old] ?? []), cells };
  const rows = order.map((old, index) => ({ ...model.rows[old], section: model.rows[Math.min(index, model.rows.length - 1)].section }));
  return { ...model, rows, cells };
}

export function coveringRect(model, cells) {
  const rect = {
    top: Math.min(...cells.map(cell => cell.r)),
    left: Math.min(...cells.map(cell => cell.c)),
    bottom: Math.max(...cells.map(cell => cell.r + cell.rs)),
    right: Math.max(...cells.map(cell => cell.c + cell.cs)),
  };
  const inside = model.cells.filter(cell => cell.r < rect.bottom && cell.r + cell.rs > rect.top && cell.c < rect.right && cell.c + cell.cs > rect.left);
  const grows = inside.some(cell => cell.r < rect.top || cell.c < rect.left || cell.r + cell.rs > rect.bottom || cell.c + cell.cs > rect.right);
  return grows ? coveringRect(model, [...cells, ...inside]) : { ...rect, cells: inside };
}

export function mergeCells(model, cells) {
  if (cells.length < 2) return model;
  const { top, left, bottom, right, cells: inside } = coveringRect(model, cells);
  const first = inside.find(cell => cell.r === top && cell.c === left);
  const content = inside.map(cell => cell.content).filter(Boolean).join('<br>');
  const merged = { ...first, rs: bottom - top, cs: right - left, content };
  return { ...model, cells: [...model.cells.filter(cell => !inside.includes(cell)), merged].sort((a, b) => a.r - b.r || a.c - b.c) };
}

export function splitCells(model, cells) {
  const targets = new Set(cells.filter(cell => cell.rs > 1 || cell.cs > 1));
  if (targets.size === 0) return model;
  return withHoles({
    ...model,
    cells: model.cells.flatMap(cell => (targets.has(cell)
      ? range(cell.rs).flatMap(y => range(cell.cs).map(x => (x === 0 && y === 0 ? { ...cell, rs: 1, cs: 1 } : blankCell(cell.r + y, cell.c + x, cell.tag, cell.attributes))))
      : [cell])),
  });
}

export const styleOf = cell => new Map(parseStyle(cell.attributes.find(([key]) => key === 'style')?.[1] ?? ''));

export function withStyle(cell, patch) {
  const style = styleOf(cell);
  Object.entries(patch).forEach(([name, value]) => (value ? style.set(name, value) : style.delete(name)));
  const others = cell.attributes.filter(([key]) => key !== 'style');
  return { ...cell, attributes: style.size > 0 ? [...others, ['style', formatStyle([...style])]] : others };
}

function neighbors(model, cell, side) {
  const vertical = side === 'top' || side === 'bottom';
  const edge = { top: cell.r - 1, bottom: cell.r + cell.rs, left: cell.c - 1, right: cell.c + cell.cs }[side];
  const along = range(vertical ? cell.cs : cell.rs).map(offset => (vertical ? ownerAt(model, edge, cell.c + offset) : ownerAt(model, cell.r + offset, edge)));
  return [...new Set(along.filter(Boolean))];
}

export function setBorder(model, cells, sides, value) {
  const patches = new Map();
  const add = (cell, side) => patches.set(cell, { ...patches.get(cell), [`border-${side}`]: value });
  cells.forEach(cell => sides.forEach((side) => {
    add(cell, side);
    neighbors(model, cell, side).forEach(other => add(other, OPPOSITE[side]));
  }));
  return replaceCells(model, new Map([...patches].map(([cell, patch]) => [cell, withStyle(cell, patch)])));
}

export function selectionSource(model, positions) {
  const owners = [...new Set(positions.map(({ r, c }) => ownerAt(model, r, c)).filter(Boolean))];
  const { top, left, bottom, right } = coveringRect(model, owners);
  const kept = new Set(owners);
  const cleared = replaceCells(model, new Map(model.cells.filter(cell => !kept.has(cell)).map(cell => [cell, { ...cell, content: '' }])));
  const rowsOutside = range(model.rows.length).filter(r => r < top || r >= bottom);
  const columnsOutside = range(model.columns).filter(c => c < left || c >= right);
  return formatHtmlSource(removeHtmlLines(removeHtmlLines(cleared, 'row', rowsOutside), 'column', columnsOutside));
}

export function htmlMatrix(model) {
  const matrix = range(model.rows.length).map(() => Array(model.columns).fill(''));
  model.cells.forEach((cell) => { matrix[cell.r][cell.c] = decodeHtmlCell(cell.content); });
  return matrix;
}

export const columnAligns = model => range(model.columns).map((c) => {
  const found = new Set(model.cells.filter(cell => cell.c === c).map(cell => styleOf(cell).get(ALIGN_NAME) ?? ''));
  return found.size === 1 ? [...found][0] : '';
});

export function setAlign(model, columns, align) {
  const targets = model.cells.filter(cell => columns.includes(cell.c) && (styleOf(cell).get(ALIGN_NAME) ?? '') !== align);
  return targets.length > 0 ? replaceCells(model, new Map(targets.map(cell => [cell, withStyle(cell, { [ALIGN_NAME]: align })]))) : model;
}

export const bareTag = raw => /^<\w+\s*>$/.test(raw);

function hasStructureDetails(model) {
  if (!bareTag(model.table) || model.cols.some(attributes => attributes.length > 0) || model.cells.some(cell => cell.rs > 1 || cell.cs > 1)) return true;
  return model.rows.some(row => !bareTag(row.raw) || (row.section && !bareTag(row.section.raw)));
}

export const losesInPlainText = model => hasStructureDetails(model) || model.cells.some(cell => cell.attributes.length > 0);

export function losesInMarkdown(model) {
  if (hasStructureDetails(model)) return true;
  const aligns = columnAligns(model);
  return model.cells.some(cell => cell.attributes.some(([key]) => key !== 'style') || [...styleOf(cell)].some(([name, value]) => name !== ALIGN_NAME || value !== aligns[cell.c]));
}

export function htmlFromMatrix(matrix, aligns = []) {
  const columns = Math.max(1, ...matrix.map(row => row.length));
  const cells = matrix.flatMap((row, r) => range(columns).map(c => ({
    ...blankCell(r, c, r === 0 ? 'th' : 'td', aligns[c] ? [['style', `${ALIGN_NAME}:${aligns[c]}`]] : []),
    content: encodeHtmlCell(row[c] ?? ''),
  })));
  return { table: '<table>', rows: matrix.map(() => ({ raw: '<tr>', section: null })), cols: [], cells, columns };
}
