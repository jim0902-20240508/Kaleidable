import { parseCsvRows } from '@global/config/csv.js';
import { parseTable } from '../markdown/table/source.js';
import { formatCsv } from '@global/config/csv.js';
import { formatHtmlTable, parseHtmlTable, parseTsv } from './table-text.js';

export function selectionData(cells, textOf) {
  if (cells.length === 0) return null;
  const top = Math.min(...cells.map(cell => cell.r));
  const left = Math.min(...cells.map(cell => cell.c));
  const height = Math.max(...cells.map(cell => cell.r)) - top + 1;
  const width = Math.max(...cells.map(cell => cell.c)) - left + 1;
  const matrix = Array.from({ length: height }, () => Array(width).fill(''));
  cells.forEach((cell) => {
    matrix[cell.r - top][cell.c - left] = textOf(cell);
  });
  return { plain: formatCsv(matrix), html: formatHtmlTable(matrix), rows: height, matrix, left };
}

const HTML_TABLE_SOURCE = /^\s*<table\b/i;
const MARKDOWN_DELIMITER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function markdownMatrix(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!MARKDOWN_DELIMITER.test(lines.split('\n')[1] ?? '')) return null;
  const table = parseTable(lines);
  return table.rows.map(row => Array.from({ length: table.columns }, (_, index) => row.cells[index]?.text ?? ''));
}

function csvMatrix(text) {
  if (text.includes('\t')) return null;
  const rows = parseCsvRows(`${text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')}\n`);
  return rows.length > 1 && rows[0].length > 1 && rows.every(row => row.length === rows[0].length) ? rows : null;
}

function plainMatrix(plain) {
  if (HTML_TABLE_SOURCE.test(plain)) return parseHtmlTable(plain) ?? parseTsv(plain);
  return markdownMatrix(plain) ?? csvMatrix(plain) ?? parseTsv(plain);
}

export const clipboardMatrix = (html, plain) => (html && parseHtmlTable(html)) || plainMatrix(plain || '');

export async function readClipboard() {
  if (!navigator.clipboard.read) return parseTsv(await navigator.clipboard.readText());
  const items = await navigator.clipboard.read();
  const readType = async (type) => {
    const item = items.find(candidate => candidate.types.includes(type));
    return item ? (await item.getType(type)).text() : '';
  };
  return clipboardMatrix(await readType('text/html'), await readType('text/plain'));
}

export function writeClipboard({ plain, html }) {
  return navigator.clipboard.write([new ClipboardItem({
    'text/plain': new Blob([plain], { type: 'text/plain' }),
    'text/html': new Blob([html], { type: 'text/html' }),
  })]);
}
