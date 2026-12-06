import { createRuleFile } from '../config/rule-file.js';
import { TABLE_FIELDS, fileRowIndex, formatTableRow, fileRow } from './settings.js';

const tables = createRuleFile({ kind: 'tables', fields: TABLE_FIELDS, formatRow: formatTableRow });

export const tableRules = tables.rules;
export const tablesFile = tables.file;
export const tablesFiles = tables.files;
export const chooseTablesFile = tables.chooseFile;
export const tablesSaveError = tables.saveError;
export const initTables = tables.init;

export function updateFileRow(title, patch, { ignoreCase = true } = {}) {
  if (!tablesFile.value || !title) return Promise.resolve(false);
  return tables.setEditable(fileRow.upsert(tables.editable.value, title, patch, { ignoreCase }));
}

export function saveColumnDisplay(title, names, pattern, { keepEmpty = [], ...options } = {}) {
  const rows = tables.editable.value;
  const current = rows[fileRowIndex(rows, title, options.ignoreCase ?? true)]?.display;
  const display = names.reduce((list, name) => fileRow.mergeDisplay(list, name, pattern, { keepEmpty: keepEmpty.includes(name) }), current);
  return updateFileRow(title, { display }, options);
}

export function saveTagOrder(title, name, tags, options = {}) {
  const rows = tables.editable.value;
  const current = rows[fileRowIndex(rows, title, options.ignoreCase ?? true)]?.tagOrder;
  return updateFileRow(title, { tagOrder: fileRow.mergeSize(current, name, tags) }, options);
}

export function saveViewColumn(title, view, column, options = {}) {
  const rows = tables.editable.value;
  const current = rows[fileRowIndex(rows, title, options.ignoreCase ?? true)]?.viewColumns;
  return updateFileRow(title, { viewColumns: fileRow.mergeSize(current, view, column) }, options);
}

export function saveViewName(title, view, name, options = {}) {
  const rows = tables.editable.value;
  const current = rows[fileRowIndex(rows, title, options.ignoreCase ?? true)]?.viewNames;
  return updateFileRow(title, { viewNames: fileRow.mergeSize(current, view, name) }, options);
}

export function saveColumnWidths(title, names, width, options = {}) {
  const rows = tables.editable.value;
  const current = rows[fileRowIndex(rows, title, options.ignoreCase ?? true)]?.widths;
  return updateFileRow(title, { widths: names.reduce((widths, name) => fileRow.mergeSize(widths, name, width), current) }, options);
}
