import { MULTI_SEPARATOR, joinMulti, splitMulti, tagValue } from '../table/columns.js';

const MAX_CELL_SUGGESTIONS = 50;

export function orderTags(tags, order = []) {
  const sorted = tagValue.sort([...tags]);
  return [...new Set([...order.filter(tag => sorted.includes(tag)), ...sorted])];
}

export function fileTags(column, rows, columnIndex, order) {
  const tags = new Set(column.options);
  for (const row of rows) splitMulti(row.cells[columnIndex]).forEach(tag => tags.add(tag));
  return orderTags(tags, order);
}

function splitDraft(text, tags) {
  const cut = text.lastIndexOf(MULTI_SEPARATOR) + 1;
  const last = text.slice(cut).trim();
  const complete = tags.includes(last);
  return { chosen: splitMulti(complete ? text : text.slice(0, cut)), query: complete ? '' : last };
}

export function suggestCellValue(text, column, rows, columnIndex, order) {
  const known = fileTags(column, rows, columnIndex, order);
  const { chosen, query } = splitDraft(text, known);
  const checked = new Set(chosen);
  const needle = query.toLowerCase();
  const found = orderTags([...known, ...chosen], order).filter(tag => tag.toLowerCase().includes(needle));
  let rest = Math.max(0, MAX_CELL_SUGGESTIONS - found.filter(tag => checked.has(tag)).length);
  const shown = found.filter(tag => checked.has(tag) || rest-- > 0);
  return { start: 0, active: query ? 0 : -1, items: shown.map(tag => ({ kind: 'option', label: tag, checked: checked.has(tag) })) };
}

export function suggestSingleValue(text, column, rows, columnIndex, order) {
  const known = fileTags(column, rows, columnIndex, order);
  const current = text.trim();
  const needle = known.includes(current) ? '' : current.toLowerCase();
  const shown = known.filter(tag => tag.toLowerCase().includes(needle)).slice(0, MAX_CELL_SUGGESTIONS);
  const active = needle ? 0 : Math.max(shown.indexOf(current), 0);
  return { start: 0, active, items: shown.map(tag => ({ kind: 'option', label: tag, insert: tag })) };
}

export function toggleCellTags(text, tags, enabled, known, order) {
  const { chosen } = splitDraft(text, known);
  const next = enabled ? [...chosen, ...tags] : chosen.filter(tag => !tags.includes(tag));
  return next.length > 0 ? joinMulti(orderTags(next, order)) + MULTI_SEPARATOR : '';
}
