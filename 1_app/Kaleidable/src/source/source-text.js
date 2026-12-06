import { t } from '@global/config/locales.js';
import { parseCsvRows } from '@global/config/csv.js';
import { newRowId } from '../document/table.js';
import { formatHeaderCell, parseHeaderCell } from '../schema/parse.js';
import { formatCsv } from '@global/config/csv.js';
import { cellValue, tagValue } from '../table/columns.js';
import { canApplyColumns, fitRecords, mergeRows } from './source-rows.js';

export const headerToSource = columns => formatCsv([columns.map(formatHeaderCell)]);

export const rowsToSource = rows => formatCsv(rows.map(row => row.cells)).replaceAll('\r\n', '\n');

const hasOpenQuote = text => (text.match(/"/g) || []).length % 2 === 1;
const parseLines = text => (text === '' ? [] : parseCsvRows(`${text}\n`));

export function applySource({ header, body, table, shown }) {
  if (hasOpenQuote(header) || hasOpenQuote(body)) throw new Error(t('source.unclosed_quote'));
  const [headerCells = []] = parseLines(header);
  if (headerCells.every(cell => !cell.trim())) throw new Error(t('source.no_header'));
  const keepBlank = body === rowsToSource(shown);
  const records = fitRecords(keepBlank ? shown.map(row => row.cells) : parseLines(body), headerCells.length, { keepBlank });
  const allShown = shown.length === table.rows.length;
  if (!canApplyColumns({ columnCount: table.columns.length, headerCount: headerCells.length, records, allShown })) throw new Error(t('source.column_count'));

  const width = Math.max(headerCells.length, ...records.map(cells => cells.length));
  const sameHeader = width === table.columns.length && header === headerToSource(table.columns);
  const columns = sameHeader ? table.columns : Array.from({ length: width }, (_, index) => parseHeaderCell(headerCells[index] || t('column.new_name')));
  const merged = mergeRows(table.rows, shown, fitRecords(records, width, { keepBlank: true }), newRowId, (column, value) => cellValue.convertStored(columns[column].type, value));
  if (columns === table.columns && merged.rows === table.rows) return { table, shown: merged.shown };
  const next = tagValue.normalizeTable({ columns, rows: merged.rows }, table);
  const byId = new Map(next.rows.map(row => [row.id, row]));
  return { table: next, shown: merged.shown.map(row => byId.get(row.id)) };
}
