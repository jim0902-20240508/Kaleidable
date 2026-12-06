import { t } from '@global/config/locales.js';
import { decodeLineBreaks, parseCsvRows } from '@global/config/csv.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { formatIconUrl, formatLabel } from '../../convert/format-label.js';
import { api } from '../../environment/api.js';
import { createRepeatConfirm, showCopyToast } from '../../environment/dom.js';
import { formatCsv } from '@global/config/csv.js';
import { parseTsv } from '../../range/table-text.js';
import { columnAligns, formatHtmlSource, htmlFromMatrix, htmlMatrix, losesInMarkdown, losesInPlainText, parseHtmlSource } from './html-source.js';
import { latexToBlocks, tableToLatex } from './latex-array.js';
import { formatTable, parseTable } from './source.js';

const BOX_SOURCE_PATH = 'table.md';
const TSV_NEEDS_QUOTE = /[\t\n"]/;
const FENCE_RUN = /`+/g;
const TARGETS = [
  { format: 'md', template: 'table', extension: 'md' },
  { format: 'html', template: 'table', extension: 'html' },
  { format: 'csv', extension: 'csv' },
  { format: 'tsv', extension: 'tsv' },
  { format: 'box', extension: 'txt' },
  { format: 'json', extension: 'json' },
  { format: 'yaml', extension: 'yaml' },
  { format: 'toml', extension: 'toml' },
  { format: 'latex', extension: 'tex' },
];
const TARGETS_OF_LATEX = ['html'];
const FENCE_INFO = { csv: 'csv', tsv: 'tsv', box: 'text', json: 'json', yaml: 'yaml', toml: 'toml' };

const confirmedLossy = createRepeatConfirm();

const tsvCell = cell => (TSV_NEEDS_QUOTE.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
const formatTsv = matrix => matrix.map(row => row.map(tsvCell).join('\t')).join('\n');

function rectangular(matrix) {
  const width = Math.max(1, ...matrix.map(row => row.length));
  return matrix.map(row => Array.from({ length: width }, (_, index) => row[index] ?? ''));
}

async function convertText(source, target, text) {
  const result = await api.convert({ source_format: source, target_format: target, target_template: target === 'md' ? 'table' : '', source_path: BOX_SOURCE_PATH, source_text: text, to_clipboard: true });
  return result.text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

const READERS = {
  md(text) {
    const table = parseTable(text);
    const matrix = table.rows.map(row => Array.from({ length: table.columns }, (_, index) => row.cells[index]?.text ?? ''));
    return { matrix, aligns: table.aligns, losesAlign: table.aligns.some(Boolean) };
  },
  html(text) {
    const model = parseHtmlSource(text);
    return { matrix: htmlMatrix(model), aligns: columnAligns(model), model, losesInMarkdown: losesInMarkdown(model), losesInPlainText: losesInPlainText(model) };
  },
  latex(text) {
    const blocks = latexToBlocks(text);
    if (blocks === null) throw new Error(t('markdown.convert_empty'));
    return { matrix: [[blocks]], blocks };
  },
  csv: text => ({ matrix: parseCsvRows(`${text}\n`).map(row => row.map(decodeLineBreaks)) }),
  tsv: text => ({ matrix: parseTsv(text) }),
  box: async text => ({ matrix: parseTsv(await convertText('box', 'tsv', text)) }),
};

const WRITERS = {
  md: ({ matrix, aligns }) => formatTable(matrix, aligns),
  html: ({ matrix, aligns, blocks }) => blocks ?? formatHtmlSource(htmlFromMatrix(matrix, aligns)),
  latex: ({ matrix, aligns, model }) => tableToLatex(model ?? htmlFromMatrix(matrix, aligns)),
  csv: ({ matrix }) => formatCsv(matrix).replaceAll('\r\n', '\n'),
  tsv: ({ matrix }) => formatTsv(matrix),
  box: ({ matrix }) => convertText('md', 'box', formatTable(matrix)),
  json: ({ matrix }) => convertText('md', 'json', formatTable(matrix)),
  yaml: ({ matrix }) => convertText('md', 'yaml', formatTable(matrix)),
  toml: ({ matrix }) => convertText('md', 'toml', formatTable(matrix)),
};

function isLossy(data, target) {
  if (target === 'html') return false;
  if (target === 'latex') return Boolean(data.model?.cells.some(cell => cell.rs > 1 || cell.cs > 1));
  if (target === 'md') return Boolean(data.losesInMarkdown);
  return Boolean(data.losesInPlainText || data.losesAlign);
}

function fenced(info, body) {
  const longest = Math.max(0, ...(body.match(FENCE_RUN) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${info}\n${body}\n${fence}`;
}

async function convertTable({ kind, text, replace }, target) {
  try {
    const data = await READERS[kind](text);
    if (data.matrix.length === 0) throw new Error(t('markdown.convert_empty'));
    data.matrix = rectangular(data.matrix);
    if (isLossy(data, target) && !confirmedLossy(`${kind}>${target}:${text}`)) {
      showCopyToast(t('markdown.convert_lossy'));
      return;
    }
    const body = await WRITERS[target](data);
    if (!replace(FENCE_INFO[target] ? fenced(FENCE_INFO[target], body) : body)) showCopyToast(t('markdown.convert_changed'));
  } catch (error) {
    showCopyToast(t('markdown.convert_failed', { error: error.message }));
  }
}

function targetsOf({ kind, text }) {
  if (kind !== 'latex') return TARGETS.filter(({ format }) => format !== kind);
  return latexToBlocks(text) === null ? [] : TARGETS.filter(({ format }) => TARGETS_OF_LATEX.includes(format));
}

export function convertItems(source) {
  return targetsOf(source)
    .map(({ format, template, extension }) => ({ icon: 'file', image: formatIconUrl(format, extension), text: formatLabel(format, template), onSelect: () => convertTable(source, format) }));
}

export function openBlockMenu(point, source) {
  const items = convertItems(source);
  openContextMenu({ ...point, items });
  return items.length > 0;
}
