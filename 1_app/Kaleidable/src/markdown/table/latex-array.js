import { CLOSING_MARKS, COLORS, DEFAULT_BACKGROUND, customOpening, matchCustom } from '../custom-syntax.js';
import { themedColor } from '../math-color.js';
import { convertModelColors, groupEnd, parsePreamble, splitArrayBody } from '../math-source.js';
import { matchMath } from '../math-syntax.js';
import { SIDES, columnAligns, decodeHtmlCell, encodeHtmlCell, formatHtmlSource, styleOf, withStyle } from './html-source.js';

const ARRAY_BEGIN = '\\begin{array}';
const ARRAY_END = '\\end{array}';
const COLOR_COMMAND = '\\textcolor';
const TEXT_COMMAND = '\\text';
const DISPLAY_STYLE = /^\\displaystyle(?![a-zA-Z])\s*/;
const LEADING_RULES = /^(?:\s|\\hline(?![a-zA-Z])|\\hdashline(?![a-zA-Z]))*/;
const DASHED_RULE = /\\hdashline/;
const ROW_SPACING = /^\s*\[[^\]]*\]/;
const LATEX_SPACE = /\\[ ,;:!>]|~/g;
const MATH_SYNTAX = /[\\^_{}&$a-zA-Z]/;
const HEX_COLOR = /^#([0-9a-f]{6})$/i;
const VARIABLE_COLOR = /^var\((--[\w-]+)\)$/;
const UNSET_BORDER = /\b(none|hidden)\b/;
const DASHED_BORDER = /\b(dashed|dotted)\b/;
const ALIGN_OF_LETTER = { l: 'left', c: 'center', r: 'right' };
const LETTER_OF_ALIGN = { left: 'l', center: 'c', right: 'r' };
const STYLE_OF_MARK = { '|': 'solid', ':': 'dashed' };
const MARK_OF_STYLE = { solid: '|', dashed: ':' };
const RULE_OF_STYLE = { solid: '\\hline', dashed: '\\hdashline' };
const BORDER_WIDTH = '1px';
const DEFAULT_BORDER = 'solid';
const DEFAULT_ALIGN = 'left';
const UNCOLORED_LINE = 'currentColor';
const TEXT_ESCAPES = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '#': '\\#', $: '\\$', '%': '\\%', '&': '\\&', _: '\\_', '^': '\\^{}', '~': '\\~{}' };

const range = length => Array.from({ length }, (_, index) => index);
const withoutDisplayStyle = text => text.trim().replace(DISPLAY_STYLE, '');

function readGroup(text, position) {
  let at = position;
  while (/\s/.test(text[at] ?? '')) at += 1;
  if (text[at] !== '{') return null;
  const end = groupEnd(text, at);
  return end < 0 ? null : { content: text.slice(at + 1, end - 1), end };
}

function readCommandGroups(text, position, command, count) {
  if (!text.startsWith(command, position) || /[a-zA-Z]/.test(text[position + command.length] ?? '')) return null;
  const groups = [];
  let end = position + command.length;
  for (let index = 0; index < count; index += 1) {
    const group = readGroup(text, end);
    if (!group) return null;
    groups.push(group.content);
    end = group.end;
  }
  return { groups, end };
}

function wholeColor(text) {
  const pieces = [];
  let position = 0;
  while (position < text.length) {
    const found = readCommandGroups(text, position, COLOR_COMMAND, 2);
    if (!found) return null;
    pieces.push(found.groups);
    position = found.end;
    while (/\s/.test(text[position] ?? '')) position += 1;
  }
  const colors = new Set(pieces.map(([color]) => color.trim()));
  return pieces.length > 0 && colors.size === 1 ? { color: [...colors][0], content: pieces.map(([, content]) => content).join('') } : null;
}

function wholeText(text) {
  const found = readCommandGroups(text, 0, TEXT_COMMAND, 1);
  return found && found.end === text.length ? found.groups[0] : null;
}

function wholeArray(text) {
  if (!text.startsWith(ARRAY_BEGIN)) return null;
  const spec = readGroup(text, ARRAY_BEGIN.length);
  const body = spec && splitArrayBody(text, spec.end);
  if (!body || text.slice(body.end).trim() !== ARRAY_END) return null;
  return { spec: spec.content, cells: body.cells };
}

function columnsOf(spec) {
  const aligns = [];
  const verticals = [''];
  for (const mark of parsePreamble(spec).preamble) {
    if (STYLE_OF_MARK[mark]) verticals[verticals.length - 1] = STYLE_OF_MARK[mark];
    else {
      aligns.push(ALIGN_OF_LETTER[mark]);
      verticals.push('');
    }
  }
  return { aligns, verticals };
}

function ruleOf(lead) {
  if (!/\\h(dash)?line/.test(lead)) return '';
  return DASHED_RULE.test(lead) && !/\\hline/.test(lead) ? 'dashed' : 'solid';
}

function rowsOf(cells) {
  const rows = [];
  cells.forEach((cell, index) => {
    rows[cell.row] ||= { rule: '', cells: [] };
    let text = cell.text;
    if (cell.column === 0) {
      if (index > 0) text = text.replace(ROW_SPACING, '');
      const lead = LEADING_RULES.exec(text)[0];
      rows[cell.row].rule = ruleOf(lead);
      text = text.slice(lead.length);
    }
    rows[cell.row].cells[cell.column] = text.trim();
  });
  const last = rows.at(-1);
  const isTrailing = last && rows.length > 1 && last.cells.every(text => !text);
  return { rows: isTrailing ? rows.slice(0, -1) : rows, bottomRule: isTrailing ? last.rule : '' };
}

function parseArray({ spec, cells }) {
  const { aligns, verticals } = columnsOf(spec);
  const { rows, bottomRule } = rowsOf(cells);
  const bordered = verticals.some(Boolean) || bottomRule !== '' || rows.some(row => row.rule);
  return { aligns, verticals, rows, bottomRule, isLayout: !bordered && aligns.length === 1 };
}

function projectColor(color) {
  const hex = HEX_COLOR.exec(color)?.[1];
  if (hex) return { hex: hex.toLowerCase(), name: '' };
  return COLORS.some(({ name }) => name === color) ? { hex: '', name: color } : null;
}

const cssColor = color => themedColor(color, 'fg') ?? color;

function colored(text, color) {
  const found = text && color ? projectColor(color) : null;
  return found ? `${customOpening({ kind: 'fg', ...found })}${text}${CLOSING_MARKS.fg}` : text;
}

function inlineText(latex) {
  const text = latex.trim();
  const literal = wholeText(text);
  if (literal !== null) return literal.replace(LATEX_SPACE, ' ').trim();
  const plain = text.replace(LATEX_SPACE, ' ');
  return MATH_SYNTAX.test(plain) ? `$${text}$` : plain.trim();
}

function cellParts(latex) {
  let text = withoutDisplayStyle(latex);
  const literal = wholeText(text)?.trim();
  if (literal && wholeColor(literal)) text = literal;
  const wrapped = wholeColor(text);
  if (wrapped) text = withoutDisplayStyle(wrapped.content);
  const color = wrapped?.color ?? '';
  const nested = wholeArray(text);
  const layout = nested && parseArray(nested);
  if (layout?.isLayout) return { color, lines: layout.rows.map(row => lineText(row.cells[0] ?? '')) };
  return { color, lines: [inlineText(text)] };
}

function lineText(latex) {
  const { color, lines } = cellParts(latex);
  return colored(lines.join(' '), color);
}

const borderOf = (style, color) => (style ? `${BORDER_WIDTH} ${style} ${color}` : '');

function isHeaderRow(row) {
  const filled = row.cells.filter(Boolean);
  return filled.length > 0 && filled.every(text => cellParts(text).color);
}

function tableHtml(parsed, tableColor) {
  const lineColor = tableColor ? cssColor(tableColor) : UNCOLORED_LINE;
  const rules = [...parsed.rows.map(row => row.rule), parsed.bottomRule];
  const isFullGrid = [...rules, ...parsed.verticals].every(style => style === DEFAULT_BORDER);
  const border = style => (isFullGrid ? '' : borderOf(style, lineColor));
  const headed = parsed.rows.length > 1 && isHeaderRow(parsed.rows[0]);
  const columns = parsed.aligns.length;
  const cells = parsed.rows.flatMap((row, r) => range(columns).map((c) => {
    const { color, lines } = cellParts(row.cells[c] ?? '');
    const cell = { r, c, rs: 1, cs: 1, tag: headed && r === 0 ? 'th' : 'td', attributes: [], content: encodeHtmlCell(lines.join('\n')) };
    return withStyle(cell, {
      'text-align': parsed.aligns[c] === DEFAULT_ALIGN ? '' : parsed.aligns[c],
      color: color && color !== tableColor ? cssColor(color) : '',
      'border-top': border(rules[r]),
      'border-bottom': border(rules[r + 1]),
      'border-left': border(parsed.verticals[c]),
      'border-right': border(parsed.verticals[c + 1]),
    });
  }));
  return formatHtmlSource({ table: '<table>', rows: parsed.rows.map(() => ({ raw: '<tr>', section: null })), cols: [], cells, columns });
}

function blocksOf(latex) {
  const text = withoutDisplayStyle(latex);
  const wrapped = wholeColor(text);
  const array = wholeArray(wrapped ? withoutDisplayStyle(wrapped.content) : text);
  if (!array) return null;
  const parsed = parseArray(array);
  if (!parsed.isLayout) return [{ isTable: true, text: tableHtml(parsed, wrapped?.color ?? '') }];
  return parsed.rows.flatMap(({ cells: [cell = ''] }) => {
    if (!cell) return [];
    const source = wrapped ? `${COLOR_COMMAND}{${wrapped.color}}{${cell}}` : cell;
    return blocksOf(source) ?? [{ isTable: false, text: lineText(source) }];
  });
}

export function latexToBlocks(source) {
  const text = source.trim();
  const found = matchMath(text);
  if (!found || found.to !== text.length || found.contentFrom === found.from) return null;
  const blocks = blocksOf(convertModelColors(text.slice(found.contentFrom, found.contentTo)));
  return blocks?.some(block => block.isTable) ? blocks.map(block => block.text).join('\n\n') : null;
}

const escapeText = text => text.replace(/[\\{}#$%&_^~]/g, character => TEXT_ESCAPES[character]);

function latexColorOf(custom) {
  if (custom.hex) return `#${custom.hex}`;
  if (custom.name) return custom.name;
  return COLORS.find(({ bg }) => bg === DEFAULT_BACKGROUND).name;
}

function lineLatex(text) {
  const parts = [];
  let plain = '';
  const flush = () => {
    if (plain.trim()) parts.push(`\\text{${escapeText(plain)}}`);
    plain = '';
  };
  for (let position = 0; position < text.length;) {
    const math = text[position] === '$' ? matchMath(text, position) : null;
    const custom = !math && text[position] === '=' ? matchCustom(text, position) : null;
    if (math) {
      flush();
      parts.push(text.slice(math.contentFrom, math.contentTo).trim());
      position = math.to;
    } else if (custom && custom.kind !== 'fold') {
      flush();
      const inner = lineLatex(text.slice(custom.contentFrom, custom.contentTo));
      const color = latexColorOf(custom);
      parts.push(custom.kind === 'fg' ? `\\textcolor{${color}}{${inner}}` : `\\colorbox{${color}}{$${inner}$}`);
      position = custom.to;
    } else {
      plain += text[position];
      position += 1;
    }
  }
  flush();
  return parts.join(' ');
}

function latexColorOfCss(value) {
  const variable = VARIABLE_COLOR.exec(value ?? '')?.[1];
  if (variable) return COLORS.find(({ fg, bg }) => fg === variable || bg === variable)?.name ?? '';
  return value && !value.includes('(') ? value : '';
}

function cellLatex(cell, tableColor) {
  const style = styleOf(cell);
  const lines = decodeHtmlCell(cell.content).split('\n').map(lineLatex);
  let latex = lines.length > 1 ? `\\begin{array}{l}${lines.join(' \\\\ ')}\\end{array}` : lines[0];
  const color = latexColorOfCss(style.get('color'));
  const background = latexColorOfCss(style.get('background-color') ?? style.get('background'));
  if (color && color !== tableColor) latex = `\\textcolor{${color}}{${latex}}`;
  if (background) latex = `\\colorbox{${background}}{$${latex}$}`;
  return latex;
}

function sideOf(cell, side) {
  const style = cell ? styleOf(cell) : new Map();
  const value = style.get(`border-${side}`) ?? style.get('border') ?? '';
  if (!value || UNSET_BORDER.test(value)) return { style: '', color: '' };
  const color = value.split(/\s+/).find(part => part.startsWith('#') || part.startsWith('var(') || COLORS.some(({ name }) => name === part)) ?? '';
  return { style: DASHED_BORDER.test(value) ? 'dashed' : 'solid', color };
}

export function tableToLatex(model) {
  const ownerAt = (r, c) => model.cells.find(cell => r >= cell.r && r < cell.r + cell.rs && c >= cell.c && c < cell.c + cell.cs);
  const rowCount = model.rows.length;
  const hasBorder = model.cells.some(cell => SIDES.some(side => sideOf(cell, side).style));
  const vertical = c => (c === model.columns ? sideOf(ownerAt(0, c - 1), 'right') : sideOf(ownerAt(0, c), 'left'));
  const horizontal = r => (r === rowCount ? sideOf(ownerAt(r - 1, 0), 'bottom') : sideOf(ownerAt(r, 0), 'top'));
  const verticals = range(model.columns + 1).map(c => (hasBorder ? vertical(c).style : 'solid'));
  const rules = range(rowCount + 1).map(r => (hasBorder ? horizontal(r).style : 'solid'));
  const lineColors = new Set([...range(model.columns + 1).map(vertical), ...range(rowCount + 1).map(horizontal)].filter(side => side.style).map(side => latexColorOfCss(side.color)));
  const tableColor = lineColors.size === 1 ? [...lineColors][0] : '';
  const aligns = columnAligns(model);
  const preamble = `${MARK_OF_STYLE[verticals[0]] ?? ''}${range(model.columns).map(c => `${LETTER_OF_ALIGN[aligns[c]] ?? 'l'}${MARK_OF_STYLE[verticals[c + 1]] ?? ''}`).join('')}`;
  const ruleLine = r => (rules[r] ? [RULE_OF_STYLE[rules[r]]] : []);
  const rows = range(rowCount).flatMap(r => [...ruleLine(r), `${range(model.columns).map(c => (ownerAt(r, c)?.c === c && ownerAt(r, c)?.r === r ? cellLatex(ownerAt(r, c), tableColor) : '')).join(' & ')}\\\\`]);
  const array = [`${ARRAY_BEGIN}{${preamble}}`, ...rows, ...ruleLine(rowCount), ARRAY_END].join('\n');
  return `$$\n${tableColor ? `${COLOR_COMMAND}{${tableColor}}{${array}}` : array}\n$$`;
}
