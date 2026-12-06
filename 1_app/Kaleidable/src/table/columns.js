export const COLUMN_TYPES = {
  text: { icon: 'type', align: 'left' },
  longtext: { icon: 'alignLeft', align: 'left' },
  select: { icon: 'circleChevronDown', align: 'left' },
  multiselect: { icon: 'list', align: 'left' },
  number: { icon: 'hash', align: 'right' },
  checkbox: { icon: 'squareCheck', align: 'center' },
  date: { icon: 'calendar', align: 'left' },
  duration: { icon: 'clock', align: 'right' },
  url: { icon: 'link', align: 'left' },
  path: { icon: 'folderOpen', align: 'left' },
  category: { icon: 'folderTree', align: 'left' },
};

export const MIN_COLUMN_WIDTH = 48;
export const HEADER_LAYOUT = { padding: 8, icon: 16, iconGap: 8, sortMark: 14, border: 1 };

function headerFitWidth(textWidth, layout = HEADER_LAYOUT) {
  const content = layout.padding * 2 + layout.icon + layout.iconGap + textWidth + layout.sortMark + layout.border;
  return Math.max(MIN_COLUMN_WIDTH, Math.ceil(content));
}

export const CELL_LAYOUT = { padding: 8, border: 1 };

function contentFitWidth(textWidth, { max = Infinity, layout = CELL_LAYOUT } = {}) {
  const content = layout.padding * 2 + textWidth + layout.border;
  return Math.max(MIN_COLUMN_WIDTH, Math.min(Math.max(MIN_COLUMN_WIDTH, max), Math.ceil(content)));
}

export const MULTI_SEPARATOR = ';';
const CHECKED_VALUES = new Set(['1', 'true', 'yes', 'y', 'v', '✓']);
import { dateValue, normalizeDuration } from '../schema/values.js';

const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });

export const typeInfo = column => COLUMN_TYPES[column?.type] || COLUMN_TYPES.text;

export const isChecked = value => CHECKED_VALUES.has(String(value ?? '').trim().toLowerCase());

export const checkboxValue = checked => (checked ? '1' : '0');

export const isTagType = type => type === 'select' || type === 'multiselect';

const compareTags = (a, b) => collator.compare(a, b) || (a < b ? -1 : Number(a > b));

const sortTags = tags => [...new Set(tags)].sort(compareTags);

const normalizeTags = value => joinMulti(sortTags(splitMulti(value)));

function convertStored(type, value) {
  if (isTagType(type)) return normalizeTags(value);
  if (type !== 'checkbox') return value;
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'true' || text === 'false' ? checkboxValue(text === 'true') : value;
}

export function splitMulti(value) {
  return String(value ?? '').split(MULTI_SEPARATOR).map(item => item.trim()).filter(Boolean);
}

export function joinMulti(items) {
  return items.join(MULTI_SEPARATOR);
}

const isBlank = value => String(value ?? '').trim() === '';

const NUMERIC_TYPES = new Set(['number', 'date', 'duration']);

const isNumericType = type => NUMERIC_TYPES.has(type);

const numericValue = (type, value) => (type === 'date' ? dateValue.time(value) : Number(String(value).trim()));

export const isComparable = (type, value) =>
  !isBlank(value) && (!isNumericType(type) ? true : Number.isFinite(numericValue(type, value)));

function compareNonBlank(type, a, b) {
  if (isNumericType(type)) {
    const left = numericValue(type, a);
    const right = numericValue(type, b);
    if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  }
  if (type === 'checkbox') return Number(isChecked(a)) - Number(isChecked(b));
  return collator.compare(String(a), String(b));
}

function compareValues(type, a, b) {
  const blankA = isBlank(a);
  const blankB = isBlank(b);
  if (blankA || blankB) return blankA === blankB ? 0 : (blankA ? 1 : -1);
  return compareNonBlank(type, a, b);
}

function normalizeInput(type, value) {
  const text = String(value ?? '');
  if (type === 'checkbox') return text.trim() === '' ? '' : checkboxValue(isChecked(text));
  if (type === 'date') return dateValue.normalize(text.replace(/\r?\n/g, ' '));
  if (type === 'duration') return normalizeDuration(text.replace(/\r?\n/g, ' '));
  if (isTagType(type)) return normalizeTags(text.replace(/\r?\n/g, ' '));
  if (type === 'longtext') return text.replace(/\r\n/g, '\n');
  return text.replace(/\r?\n/g, ' ').trim();
}

function normalizeRowTags(row, columns) {
  const changed = columns.filter(column => row.cells[column] && normalizeTags(row.cells[column]) !== row.cells[column]);
  if (changed.length === 0) return row;
  const cells = [...row.cells];
  changed.forEach((column) => { cells[column] = normalizeTags(cells[column]); });
  return { ...row, cells };
}

function normalizeTable(next, previous = null) {
  const columns = [...next.columns.keys()].filter(index => isTagType(next.columns[index].type));
  if (columns.length === 0) return next;
  const sameTypes = previous?.columns.length === next.columns.length && columns.every(index => isTagType(previous.columns[index].type));
  const known = new Set(sameTypes ? previous.rows : []);
  let changed = false;
  const rows = next.rows.map((row) => {
    const result = known.has(row) ? row : normalizeRowTags(row, columns);
    changed ||= result !== row;
    return result;
  });
  return changed ? { ...next, rows } : next;
}

export const columnWidth = {
  header: headerFitWidth,
  content: contentFitWidth,
};

export const tagValue = {
  sort: sortTags,
  normalizeTable: normalizeTable,
};

export const cellValue = {
  convertStored: convertStored,
  isNumeric: isNumericType,
  toNumber: numericValue,
  compare: compareValues,
  normalize: normalizeInput,
};
