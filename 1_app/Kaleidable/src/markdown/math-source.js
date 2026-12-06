const MODEL_COLOR = /\\(textcolor|color|colorbox)\s*\[(\w+)\]\s*\{([^{}]*)\}/g;
const ARRAY_BEGIN = '\\begin{array}';
const DISPLAY_STYLE = '\\displaystyle ';
const LEADING_RULES = /^(?:\s|\\hline\b|\\hdashline\b)*/;
const ROW_SPACING = /^\s*\[[^\]]*\]/;
const COLUMN_LETTERS = 'lcr';
const PARAGRAPH_COLUMNS = 'pmb';
const BORDER_MARKS = '|:';

const toHexByte = value => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');

const MODELS = {
  rgb: parts => parts.length === 3 && parts.map(part => toHexByte(Number(part) * 255)).join(''),
  RGB: parts => parts.length === 3 && parts.map(part => toHexByte(Number(part))).join(''),
  HTML: parts => parts.length === 1 && /^[0-9a-f]{6}$/i.test(parts[0]) && parts[0].toLowerCase(),
  gray: parts => parts.length === 1 && toHexByte(Number(parts[0]) * 255).repeat(3),
};

function convertColor(whole, command, model, value) {
  const hex = MODELS[model]?.(value.split(',').map(part => part.trim()));
  return hex && !hex.includes('NaN') ? `\\${command}{#${hex}}` : whole;
}

export function groupEnd(text, position) {
  let depth = 0;
  for (let index = position; index < text.length; index += 1) {
    const character = text[index];
    if (character === '\\') index += 1;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

function unwrapGroups(spec) {
  let inner = spec.trim();
  while (inner.startsWith('{') && groupEnd(inner, 0) === inner.length) inner = inner.slice(1, -1).trim();
  return inner;
}

export function parsePreamble(spec) {
  const columns = [];
  let preamble = '';
  let prefix = '';
  const text = unwrapGroups(spec);
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const groupFrom = text.indexOf('{', index);
    const end = groupFrom < 0 ? -1 : groupEnd(text, groupFrom);
    const readGroup = () => {
      const content = text.slice(groupFrom + 1, end - 1);
      index = end - 1;
      return content;
    };
    const needsGroup = PARAGRAPH_COLUMNS.includes(character) || '<>@!'.includes(character);
    if (needsGroup && end < 0) break;
    if (BORDER_MARKS.includes(character)) preamble += character;
    else if (COLUMN_LETTERS.includes(character)) {
      columns.push({ prefix, suffix: '' });
      preamble += character;
      prefix = '';
    } else if (PARAGRAPH_COLUMNS.includes(character)) {
      readGroup();
      columns.push({ prefix, suffix: '' });
      preamble += 'l';
      prefix = '';
    } else if (character === '>') prefix += readGroup();
    else if (character === '<') {
      const suffix = readGroup();
      if (columns.length > 0) columns[columns.length - 1].suffix += suffix;
    } else if (character === '@' || character === '!') readGroup();
  }
  return { preamble, columns };
}

function readCommand(text, position) {
  const name = /^\\([a-zA-Z]+|.)/.exec(text.slice(position));
  return name ? name[0] : '\\';
}

export function splitArrayBody(text, from) {
  const cells = [];
  let depth = 0;
  let start = from;
  let row = 0;
  let column = 0;
  for (let index = from; index < text.length; index += 1) {
    const character = text[index];
    if (character === '{') depth += 1;
    else if (character === '}') depth -= 1;
    else if (character === '&' && depth === 0) {
      cells.push({ text: text.slice(start, index), row, column, separator: '&' });
      column += 1;
      start = index + 1;
    } else if (character === '\\') {
      const command = readCommand(text, index);
      if (command === '\\\\' && depth === 0) {
        cells.push({ text: text.slice(start, index), row, column, separator: '\\\\' });
        row += 1;
        column = 0;
        start = index + 2;
      } else if (command === '\\begin') depth += 1;
      else if (command === '\\end') {
        if (depth === 0) {
          cells.push({ text: text.slice(start, index), row, column, separator: '' });
          return { cells, end: index };
        }
        depth -= 1;
      }
      index += command.length - 1;
    }
  }
  return null;
}

function decorateCell(cell, column, options, afterRow) {
  const body = normalizeArrays(cell.text, options);
  const spacing = afterRow ? ROW_SPACING.exec(body)?.[0] ?? '' : '';
  const rest = body.slice(spacing.length);
  const lead = LEADING_RULES.exec(rest)[0];
  const content = rest.slice(lead.length);
  if (content.trim() === '') return body;
  const prefix = `${options.arrayDisplayStyle ? DISPLAY_STYLE : ''}${column?.prefix ? `${column.prefix} ` : ''}`;
  const suffix = column?.suffix ? ` ${column.suffix}` : '';
  return `${spacing}${lead}${prefix}${content.trimEnd()}${suffix}${content.slice(content.trimEnd().length)}`;
}

function normalizeArray(text, at, options) {
  const specFrom = text.indexOf('{', at + ARRAY_BEGIN.length);
  const specTo = specFrom < 0 || text.slice(at + ARRAY_BEGIN.length, specFrom).trim() !== '' ? -1 : groupEnd(text, specFrom);
  const body = specTo < 0 ? null : splitArrayBody(text, specTo);
  if (!body) return null;
  const { preamble, columns } = parsePreamble(text.slice(specFrom + 1, specTo - 1));
  const cells = body.cells.map((cell, index) => decorateCell(cell, columns[cell.column], options, index > 0 && body.cells[index - 1].separator === '\\\\') + cell.separator);
  return { text: `${ARRAY_BEGIN}{${preamble}}${cells.join('')}`, end: body.end };
}

function normalizeArrays(text, options) {
  let result = '';
  let position = 0;
  for (let at = text.indexOf(ARRAY_BEGIN); at >= 0; at = text.indexOf(ARRAY_BEGIN, position)) {
    const array = normalizeArray(text, at, options);
    if (!array) break;
    result += text.slice(position, at) + array.text;
    position = array.end;
  }
  return result + text.slice(position);
}

export const convertModelColors = latex => latex.replace(MODEL_COLOR, convertColor);

const DOLLAR_PAIRS = { 1: ['\\(', '\\)'], 2: ['\\[', '\\]'] };

export function replaceInnerDollars(latex) {
  let result = '';
  let opened = 0;
  for (let index = 0; index < latex.length; index += 1) {
    const character = latex[index];
    if (character === '\\') {
      result += latex.slice(index, index + 2);
      index += 1;
    } else if (character !== '$') result += character;
    else {
      const width = latex[index + 1] === '$' ? 2 : 1;
      if (opened && opened !== width) return latex;
      result += DOLLAR_PAIRS[width][opened ? 1 : 0];
      opened = opened ? 0 : width;
      index += width - 1;
    }
  }
  return opened ? latex : result;
}

export function normalizeLatex(latex, { arrayDisplayStyle = false } = {}) {
  return normalizeArrays(convertModelColors(latex), { arrayDisplayStyle });
}

export function parseMacros(text) {
  const macros = {};
  String(text ?? '').split(';').forEach((item) => {
    const split = item.indexOf('=');
    const name = item.slice(0, split).trim();
    if (split > 0 && name.startsWith('\\') && !(name in macros)) macros[name] = item.slice(split + 1).trim();
  });
  return macros;
}
