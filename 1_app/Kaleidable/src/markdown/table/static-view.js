import { findClosingTag, sanitizeHtml } from '../html-tags.js';
import { decodeHtmlCell, parseHtmlSource } from './html-source.js';

const TABLE_LINE = /^[ \t]*<table\b/gim;
const FENCE_LINE = /^[ \t]*(?:```|~~~)/gm;
const SOURCE_BREAK = /\s*\r?\n\s*/g;
const TAG_GAP = />\s+</g;

const isFenced = (text, position) => (text.slice(0, position).match(FENCE_LINE)?.length ?? 0) % 2 === 1;

function tableRanges(text) {
  const ranges = [];
  for (const found of text.matchAll(TABLE_LINE)) {
    const from = found.index + found[0].indexOf('<');
    if (from < (ranges.at(-1)?.to ?? 0) || isFenced(text, from)) continue;
    const closing = findClosingTag(text.slice(from));
    if (closing) ranges.push({ from, to: from + closing.to });
  }
  return ranges;
}

export function splitHtmlTables(text) {
  const parts = [];
  let last = 0;
  tableRanges(text).forEach(({ from, to }) => {
    parts.push({ table: false, text: text.slice(last, from) }, { table: true, text: text.slice(from, to) });
    last = to;
  });
  parts.push({ table: false, text: text.slice(last) });
  return parts.filter(part => part.text.trim() !== '');
}

const structureHtml = text => sanitizeHtml(text).replace(TAG_GAP, '><').trim();

export function renderHtmlTable(source, renderContent) {
  const model = parseHtmlSource(source);
  if (!model) return structureHtml(source);
  const cells = model.cells.filter(cell => cell.source).sort((a, b) => a.from - b.from);
  let result = '';
  let last = 0;
  cells.forEach((cell) => {
    const content = decodeHtmlCell(cell.source.replace(SOURCE_BREAK, ' '));
    result += `${structureHtml(source.slice(last, cell.from))}${renderContent(content)}`;
    last = cell.from + cell.source.length;
  });
  return `${result}${structureHtml(source.slice(last))}`;
}
