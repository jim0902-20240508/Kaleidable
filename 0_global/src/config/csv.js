import { joinCategory, splitCategory } from './category.js';

export const FALLBACK_LANGUAGE = 'zh-TW';
export const HOTKEY_SEPARATOR = ' / ';
export const SETTING_TYPES = ['text', 'number', 'toggle', 'color'];
export const SETTING_FIELDS = ['value', 'type', 'unit', 'description'];

const NAME_PATTERN = /^[a-z0-9_]+$/;
const LOCALE_COLUMNS = ['category', 'id'];
const HOTKEY_COLUMNS = ['category', 'action', 'hotkey'];
const SETTINGS_COLUMNS = ['path', 'value'];
const FORMAT_COLUMNS = ['file', 'name', 'condition'];
export const FORMAT_FIELDS = ['file', 'name', 'columns', 'types', 'condition', 'fg', 'bg', 'tag_fg', 'tag_bg', 'enabled'];
const FORMAT_COLORS = ['fg', 'bg'];
const TABLE_COLUMNS = ['file'];
const REPLACEMENT_COLUMNS = ['category', 'profile', 'type', 'search', 'replace'];
const REPLACEMENT_TEXTS = ['search', 'replace'];
const REPLACEMENT_TYPES = ['text', 'regex'];
const CONVERSION_COLUMNS = ['from', 'to'];
const MARKUP_COLUMNS = ['action', 'start', 'end'];
const MARKUP_TEXTS = ['start', 'end'];
const OPENING_TAG = /^<[a-z][^<>]*>$/i;
const DISABLED_VALUES = ['0', 'false'];
const WIDTH_MODES = ['auto-td', 'auto-th'];
const COLOR_VALUE = /^(--[A-Za-z0-9_-]+|#(?:[0-9A-Fa-f]{3,4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8}))$/;
const columnName = cell => cell.trim().replace(/:.*$/s, '');

export const decodeLineBreaks = cell => cell.replace(/\\([n\\])/g, (_, next) => (next === 'n' ? '\n' : '\\'));
const CSV_NEEDS_QUOTE = /[,"]/;
const CSV_ROW_SEPARATOR = '\r\n';
const BACKSLASH_BEFORE_ESCAPE = /\\(?=[n\\\n])/g;
const quoteCsv = cell => (CSV_NEEDS_QUOTE.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
export const encodeLineBreaks = cell => cell.replace(/\r\n?/g, '\n').replace(BACKSLASH_BEFORE_ESCAPE, '\\\\').replaceAll('\n', '\\n');
export const formatCsv = matrix => matrix.map(row => row.map(cell => quoteCsv(encodeLineBreaks(String(cell ?? '')))).join(',')).join(CSV_ROW_SEPARATOR);

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(decodeLineBreaks(field));
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(decodeLineBreaks(field));
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field || row.length) {
    row.push(decodeLineBreaks(field));
    rows.push(row);
  }
  return rows;
}

export function parseCsv(text) {
  return parseCsvRows(text).filter(cells => cells.some(cell => cell.trim()));
}

function readTable(text, requiredColumns, label, untrimmed = []) {
  const [header = [], ...rows] = parseCsv(text);
  const columns = header.map(columnName);
  const missing = requiredColumns.filter(name => !columns.includes(name));
  if (missing.length) throw new Error(`${label}: missing column ${missing.join(', ')}`);
  return { columns, records: rows.map(cells => Object.fromEntries(columns.map((name, i) => [name, untrimmed.includes(name) ? cells[i] || '' : (cells[i] || '').trim()]))) };
}

function fullId(record, idColumn, line, label, known) {
  const where = `${label} line ${line}`;
  if (!NAME_PATTERN.test(record.category) || !NAME_PATTERN.test(record[idColumn])) {
    throw new Error(`${where}: category and ${idColumn} must use lowercase letters, digits or underscores`);
  }
  const id = `${record.category}.${record[idColumn]}`;
  if (id in known) throw new Error(`${where}: duplicate ${id}`);
  return id;
}

export function parseLocales(text, label = 'locales.csv') {
  const { columns, records } = readTable(text, LOCALE_COLUMNS, label);
  const languages = columns.filter(name => !LOCALE_COLUMNS.includes(name));
  if (!languages.includes(FALLBACK_LANGUAGE)) throw new Error(`${label}: missing column ${FALLBACK_LANGUAGE}`);
  const strings = {};
  records.forEach((record, index) => {
    const id = fullId(record, 'id', index + 2, label, strings);
    const texts = Object.fromEntries(languages.filter(language => record[language]).map(language => [language, record[language]]));
    if (!texts[FALLBACK_LANGUAGE]) throw new Error(`${label} line ${index + 2}: ${id} has no ${FALLBACK_LANGUAGE} text`);
    strings[id] = texts;
  });
  return { LANGUAGES: languages, STRINGS: strings };
}

export function parseHotkeys(text, label = 'hotkeys.csv') {
  const { records } = readTable(text, HOTKEY_COLUMNS, label);
  const hotkeys = {};
  records.forEach((record, index) => {
    const id = fullId(record, 'action', index + 2, label, hotkeys);
    hotkeys[id] = record.hotkey.split(HOTKEY_SEPARATOR.trim()).map(part => part.trim()).filter(Boolean);
  });
  return hotkeys;
}

export function parseSettings(text, label = 'settings.csv') {
  const { columns, records } = readTable(text, SETTINGS_COLUMNS, label);
  const fields = SETTING_FIELDS.filter(field => columns.includes(field));
  const seen = new Set();
  return records.map((record, index) => {
    const where = `${label} line ${index + 2}`;
    const path = joinCategory(splitCategory(record.path));
    if (!path) throw new Error(`${where}: empty path`);
    if (seen.has(path)) throw new Error(`${where}: duplicate ${path}`);
    if (record.type && !SETTING_TYPES.includes(record.type)) throw new Error(`${where}: unknown type ${record.type}`);
    seen.add(path);
    return Object.fromEntries([['path', path], ...fields.map(field => [field, record[field]])]);
  });
}

export const settingValues = rows => Object.fromEntries((rows || []).map(row => [row.path, row.value ?? '']));

const DECLARED_NAME = '(?:--[A-Za-z0-9_-]+|[A-Za-z_][A-Za-z0-9_]+)';
const DECLARATION_START = new RegExp(`(?:^|;)\\s*(${DECLARED_NAME}(?:\\s*,\\s*${DECLARED_NAME})*)\\s*:(?!//)`, 'g');
const isBlankValue = value => String(value ?? '').trim() === '';

export function parseDeclarations(value) {
  const text = String(value ?? '').trim();
  const found = [...text.matchAll(DECLARATION_START)];
  if (found.length === 0 || found[0].index !== 0) return [];
  return found.flatMap((match, index) => {
    const body = text.slice(match.index + match[0].length, found[index + 1]?.index ?? text.length).trim().replace(/;$/, '').trim();
    return match[1].split(',').map(name => [name.trim(), body]);
  });
}

export const formatDeclarations = declarations => declarations.map(([name, value]) => (value ? `${name}: ${value}` : `${name}:`)).join('; ');

export function mergeValue(base, next) {
  if (isBlankValue(next)) return base ?? next;
  const known = parseDeclarations(base);
  const added = parseDeclarations(next);
  if (known.length === 0 || added.length === 0) return next;
  const merged = new Map(known);
  added.forEach(([name, value]) => { if (value || !merged.has(name)) merged.set(name, value); });
  return formatDeclarations([...merged]);
}

export const mergeValues = (base, next) => Object.entries(next || {}).reduce((merged, [path, value]) => ({ ...merged, [path]: mergeValue(merged[path], value) }), { ...base });

export function setDeclaration(value, name, next) {
  const declarations = new Map(parseDeclarations(value));
  declarations.set(name, next);
  return formatDeclarations([...declarations]);
}

const NAME_SEPARATOR = ';';
const NAME_ESCAPE = '\\';
const ORDER_SEPARATOR = '|';

function splitNames(value, separator = NAME_SEPARATOR) {
  const source = String(value ?? '');
  const items = [];
  let current = '';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === NAME_ESCAPE && index + 1 < source.length) {
      current += source[index + 1];
      index += 1;
    } else if (char === separator) {
      items.push(current);
      current = '';
    } else current += char;
  }
  items.push(current);
  return items.map(item => item.trim()).filter(Boolean);
}

function parseTagColors(text) {
  const items = String(text ?? '').split(';').map(item => item.trim()).filter(Boolean).map((item) => {
    const colon = item.lastIndexOf(':');
    return { tag: item.slice(0, Math.max(0, colon)).trim(), color: item.slice(colon + 1).trim(), named: colon >= 0 };
  });
  if (items.some(({ tag, color, named }) => !COLOR_VALUE.test(color) || (named && !tag))) return null;
  return items.map(({ tag, color }) => ({ tag, color }));
}

function readTagColors(text, where) {
  const colors = parseTagColors(text);
  if (colors === null) throw new Error(`${where} must be a ; separated list of tag:color or color, each color a variable name starting with -- or a hex color`);
  return colors;
}

const isEnabledValue = value => !DISABLED_VALUES.includes(String(value ?? '').trim().toLowerCase());

function parseFormats(text, label = 'formats.csv') {
  const { records } = readTable(text, FORMAT_COLUMNS, label);
  return records.map((record, index) => {
    const where = `${label} line ${index + 2}`;
    FORMAT_COLORS.forEach((field) => {
      if (record[field] && !COLOR_VALUE.test(record[field])) throw new Error(`${where}: ${field} must be a variable name starting with -- or a hex color (#rgb, #rgba, #rrggbb, #rrggbbaa)`);
    });
    return {
      file: record.file,
      name: record.name,
      columns: splitNames(record.columns),
      types: splitNames(record.types),
      condition: record.condition,
      fg: record.fg ?? '',
      bg: record.bg ?? '',
      tagFg: readTagColors(record.tag_fg, `${where}: tag_fg`),
      tagBg: readTagColors(record.tag_bg, `${where}: tag_bg`),
      enabled: isEnabledValue(record.enabled)
    };
  });
}

const blankToNull = value => (String(value ?? '').trim() === '' ? null : String(value).trim());

function parseSizeItem(item, where, label, modes) {
  const colon = item.lastIndexOf(':');
  const name = colon > 0 ? item.slice(0, colon).trim() : '';
  const spec = colon > 0 ? item.slice(colon + 1).trim().toLowerCase() : '';
  const size = Number(spec);
  if (!name || !(modes.includes(spec) || (Number.isInteger(size) && size > 0))) throw new Error(`${where}: ${label} must be name:number or ${modes.map(mode => `name:${mode}`).join(' or ')} (${item})`);
  return [name, modes.includes(spec) ? spec : size];
}

function parseNamedItem(item, where, shape = 'display must be name:pattern') {
  const colon = item.indexOf(':');
  const name = colon > 0 ? item.slice(0, colon).trim() : '';
  const spec = colon > 0 ? item.slice(colon + 1).trim() : '';
  if (!name) throw new Error(`${where}: ${shape} (${item})`);
  return [name, spec];
}

function parseOrderItem(item, where) {
  const [name, tags] = parseNamedItem(item, where, `tag_order must be name:tag${ORDER_SEPARATOR}tag`);
  return [name, splitNames(tags, ORDER_SEPARATOR)];
}

function parseTables(text, label = 'tables.csv') {
  const { records } = readTable(text, TABLE_COLUMNS, label);
  return records.map((record, index) => {
    const where = `${label} line ${index + 2}`;
    return {
      file: record.file,
      hidden: blankToNull(record.hidden) === null ? null : splitNames(record.hidden),
      group: blankToNull(record.group),
      widths: splitNames(record.widths).map(item => parseSizeItem(item, where, 'width', WIDTH_MODES)),
      typeWidths: splitNames(record.type_widths).map(item => parseSizeItem(item, where, 'width', WIDTH_MODES)),
      unfolded: blankToNull(record.unfolded) === null ? null : splitNames(record.unfolded),
      display: splitNames(record.display).map(item => parseNamedItem(item, where)),
      typeDisplay: splitNames(record.type_display).map(item => parseNamedItem(item, where)),
      tagOrder: splitNames(record.tag_order).map(item => parseOrderItem(item, where)),
      views: blankToNull(record.views) === null ? null : splitNames(record.views),
      viewColumns: splitNames(record.view_columns).map(item => parseNamedItem(item, where, 'view_columns must be view:column')),
      viewNames: splitNames(record.view_names).map(item => parseNamedItem(item, where, 'view_names must be view:name')),
      sorts: blankToNull(record.sorts),
      filters: blankToNull(record.filters),
      lineFilters: blankToNull(record.line_filters),
      calendarFormat: blankToNull(record.calendar_format)
    };
  });
}

function parseReplacements(text, label = 'replacements.csv') {
  const { records } = readTable(text, REPLACEMENT_COLUMNS, label, REPLACEMENT_TEXTS);
  return records.map((record, index) => {
    const where = `${label} line ${index + 2}`;
    if (!record.profile) throw new Error(`${where}: empty profile`);
    if (!REPLACEMENT_TYPES.includes(record.type)) throw new Error(`${where}: type must be text or regex`);
    return {
      category: joinCategory(splitCategory(record.category)),
      profile: record.profile,
      type: record.type,
      search: record.search,
      replace: record.replace,
      enabled: isEnabledValue(record.enabled),
      hotkey: record.hotkey ?? ''
    };
  });
}

function parseConversions(text, label = 'conversions.csv') {
  const { records } = readTable(text, CONVERSION_COLUMNS, label);
  return records.map((record, index) => {
    CONVERSION_COLUMNS.forEach((field) => {
      if (!OPENING_TAG.test(record[field])) throw new Error(`${label} line ${index + 2}: ${field} must be an opening HTML tag`);
    });
    return {
      category: joinCategory(splitCategory(record.category)),
      from: record.from,
      to: record.to,
      enabled: isEnabledValue(record.enabled)
    };
  });
}

function parseMarkups(text, label = 'markups.csv') {
  const { records } = readTable(text, MARKUP_COLUMNS, label, MARKUP_TEXTS);
  return records.map(({ action, start, end }, index) => {
    const where = `${label} line ${index + 2}`;
    if (!NAME_PATTERN.test(action)) throw new Error(`${where}: action must use lowercase letters, digits or underscores`);
    if (!start.trim() || !end.trim()) throw new Error(`${where}: empty start or end`);
    return { action, start, end };
  });
}

export const ruleTables = {
  tagColors: parseTagColors,
  formats: parseFormats,
  tables: parseTables,
  replacements: parseReplacements,
  conversions: parseConversions,
  markups: parseMarkups,
};
