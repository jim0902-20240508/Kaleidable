import { findCustom, findElements } from '../convert/source-scan.js';
import { HOVER_EXPAND, matchCustom } from '../markdown/custom-syntax.js';
import { formatStyle, parseStyle, parseTag } from '../markdown/html-tags.js';
import { mathColorOf, toggleMathColor } from '../markdown/math-color.js';
import { formulaAround } from '../markdown/math-syntax.js';

const COLOR_KINDS = ['fg', 'bg'];
const LINE_BREAK = '<br>';
const LINE_BREAK_TAG = /<br\s*\/?>/gi;
const BLOCK_PREFIX = /^[ \t]*(?:(?:>|[-+*]|\d+[.)])[ \t]+)*(?:\[[ xX]\][ \t]+)?(?:#{1,9}[ \t]+)?/;
const NORMALIZERS = {
  class: value => value.split(/\s+/).filter(Boolean).sort().join(' '),
  style: value => formatStyle(parseStyle(value)),
};

const valueOf = ({ attributes }, name) => attributes.find(([key]) => key === name)?.[1] ?? '';

function isSameTag(tag, expected) {
  if (tag.name !== expected.name || tag.attributes.some(([key]) => !(key in NORMALIZERS))) return false;
  return Object.entries(NORMALIZERS).every(([key, normalize]) => normalize(valueOf(tag, key)) === normalize(valueOf(expected, key)));
}

function describeMarkup({ start, end }) {
  const sample = `${start}x${end}`;
  const custom = matchCustom(sample);
  return custom?.to === sample.length ? custom : null;
}

function findItems(text, { start }, custom) {
  if (custom) {
    return findCustom(text)
      .filter(({ kind }) => kind === custom.kind)
      .map(item => ({ ...item, same: item.name === custom.name && item.hex === custom.hex }));
  }
  const tag = parseTag(start);
  if (!tag) return [];
  return findElements(text)
    .filter(({ open, close }) => close && isSameTag(open, tag))
    .map(({ open, close }) => ({ from: open.from, contentFrom: open.to, contentTo: close.from, to: close.to, same: true }));
}

function isInside(item, { from, to }) {
  if (from === to) return item.from < from && to < item.to;
  return item.from <= from && to <= item.to;
}

function trimRange(text, from, to) {
  const content = text.slice(from, to);
  if (!content.trim()) return null;
  return { from: from + content.length - content.trimStart().length, to: to - (content.length - content.trimEnd().length) };
}

function splitLines(text, from, to) {
  const ranges = [];
  let lineFrom = text.lastIndexOf('\n', from - 1) + 1;
  while (lineFrom <= to) {
    const next = text.indexOf('\n', lineFrom);
    const lineTo = next < 0 ? text.length : next;
    const contentFrom = lineFrom + BLOCK_PREFIX.exec(text.slice(lineFrom, lineTo))[0].length;
    const start = Math.max(from, contentFrom);
    const end = Math.min(to, lineTo);
    const range = start < end ? trimRange(text, start, end) : null;
    if (range) ranges.push(range);
    if (next < 0) break;
    lineFrom = next + 1;
  }
  return ranges;
}

function selectedRanges(text, from, to, custom) {
  if (from === to) return [{ from, to }];
  const ranges = COLOR_KINDS.includes(custom?.kind) ? splitLines(text, from, to) : [trimRange(text, from, to)].filter(Boolean);
  return ranges.length > 0 ? ranges : [{ from, to }];
}

function isFold({ start }, custom) {
  if (custom) return custom.kind === 'fold';
  return Boolean(parseTag(start)?.attributes.some(([key, value]) => key === 'class' && value.split(/\s+/).includes(HOVER_EXPAND)));
}

export const joinedLineChanges = (text, from, to) => [...text.slice(from, to).matchAll(/\n/g)].map(found => ({ from: from + found.index, to: from + found.index + 1, insert: LINE_BREAK }));

const splitLineChanges = (text, from, to) => [...text.slice(from, to).matchAll(LINE_BREAK_TAG)].map(found => ({ from: from + found.index, to: from + found.index + found[0].length, insert: '\n' }));

function isEmptyPair(text, from, to, { start, end }) {
  if (from !== to || !text.slice(0, from).endsWith(start) || !text.startsWith(end, to)) return false;
  return !start.startsWith('=') || (text[from - start.length - 1] !== '=' && text[to + end.length] !== '=');
}

const removeMarks = item => [{ from: item.from, to: item.contentFrom, insert: '' }, { from: item.contentTo, to: item.to, insert: '' }];

function addMarkup(items, range, { start, end }, custom) {
  const inner = COLOR_KINDS.includes(custom?.kind) ? items.filter(item => range.from <= item.from && item.to <= range.to) : [];
  return [{ from: range.from, to: range.from, insert: start }, ...inner.flatMap(removeMarks), { from: range.to, to: range.to, insert: end }];
}

function uniqueChanges(changes) {
  const unique = new Map(changes.map(change => [`${change.from}:${change.to}:${change.insert}`, change]));
  return [...unique.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

function movePosition(position, changes, afterInsert) {
  let offset = 0;
  for (const { from, to, insert } of changes) {
    if (from < position && position < to) return from + offset + insert.length;
    const isBefore = to < position || (to === position && (from < to || afterInsert));
    if (isBefore) offset += insert.length - (to - from);
  }
  return position + offset;
}

function toggleInFormula(text, from, to, markup) {
  const color = mathColorOf(markup);
  return color ? toggleMathColor(text, from, to, color) : { changes: [], from, to };
}

export function toggleMarkup(text, from, to, markup) {
  if (formulaAround(text, from, to)) return toggleInFormula(text, from, to, markup);
  const { start, end } = markup;
  if (isEmptyPair(text, from, to, markup)) {
    const position = from - start.length;
    return { changes: [{ from: position, to: to + end.length, insert: '' }], from: position, to: position };
  }
  const custom = describeMarkup(markup);
  const items = findItems(text, markup, custom);
  const ranges = selectedRanges(text, from, to, custom);
  const enclosing = ranges.map(range => items.findLast(item => isInside(item, range)));
  if (from === to && !enclosing[0]) return { changes: [{ from, to, insert: start + end }], from: from + start.length, to: from + start.length };

  const isApplied = enclosing.every(item => item?.same);
  const folding = isFold(markup, custom);
  const changes = uniqueChanges(ranges.flatMap((range, index) => {
    const item = enclosing[index];
    if (isApplied) return [...removeMarks(item), ...(folding ? splitLineChanges(text, item.contentFrom, item.contentTo) : [])];
    if (!item) return [...addMarkup(items, range, markup, custom), ...(folding ? joinedLineChanges(text, range.from, range.to) : [])];
    return item.same ? [] : [{ from: item.from, to: item.contentFrom, insert: start }];
  }));
  const isCursor = from === to;
  return { changes, from: movePosition(ranges[0].from, changes, true), to: movePosition(ranges.at(-1).to, changes, isCursor) };
}
