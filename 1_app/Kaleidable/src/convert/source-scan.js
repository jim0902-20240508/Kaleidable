import { COLORS, HOVER_EXPAND, matchCustom } from '../markdown/custom-syntax.js';
import { findTags, isHoverExpand, isVoidTag, parseStyle, parseTag } from '../markdown/html-tags.js';

const FRONTMATTER = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?=\n|$)/;
const COMMENT = /<!--[\s\S]*?-->/g;
const INLINE_CODE = /(?<![\\`])(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?[^`]\1(?!`)/g;
const ESCAPED = /\\[\\<=▶◀]/g;
const CUSTOM_MARK = /[=▶]/g;
const FENCE = /^(?:[ \t]*(?:>|[-+*]|\d+[.)])[ \t]*)*[ \t]*(`{3,}|~{3,})/;
const FENCE_END = /^[ \t>]*(`{3,}|~{3,})[ \t]*$/;
const HTML_BLOCK = /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|pre|script|section|source|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;
const LONE_TAG = /^ {0,3}<\/?[a-z][^<>]*>[ \t]*$/i;
const COLOR_CLASS = /^(fg|bg)-([a-z]+)$/;
const COLOR_NAMES = new Set(COLORS.map(({ name }) => name));
const COLORED_TAGS = new Set(['span', 'mark', 'font']);
const DEFAULT_COLOR = { name: '', hex: '' };

const hide = text => text.replace(/[^\n]/g, 'x');
const isBlank = line => line.trim() === '';

function hideFences(text) {
  let fence = '';
  return text.split('\n').map((line) => {
    if (fence) {
      const end = FENCE_END.exec(line)?.[1];
      if (end && end[0] === fence[0] && end.length >= fence.length) fence = '';
      return hide(line);
    }
    fence = FENCE.exec(line)?.[1] ?? '';
    return fence ? hide(line) : line;
  }).join('\n');
}

function hideHtmlBlocks(text) {
  let inside = false;
  let previousBlank = true;
  return text.split('\n').map((line) => {
    if (isBlank(line)) inside = false;
    else inside ||= HTML_BLOCK.test(line) || (previousBlank && LONE_TAG.test(line));
    previousBlank = isBlank(line);
    return inside ? hide(line) : line;
  }).join('\n');
}

export function maskSource(text, { htmlBlocks = false } = {}) {
  const masked = hideFences(text.replace(FRONTMATTER, hide)).replace(COMMENT, hide).replace(INLINE_CODE, hide).replace(ESCAPED, hide);
  return htmlBlocks ? hideHtmlBlocks(masked) : masked;
}

export function findElements(text) {
  const elements = [];
  const opened = [];
  for (const { from, to } of findTags(maskSource(text))) {
    const tag = { from, to, ...parseTag(text.slice(from, to)) };
    if (tag.closing) {
      const index = opened.findLastIndex(({ open }) => open.name === tag.name);
      if (index < 0) continue;
      opened[index].close = tag;
      opened.length = index;
    } else {
      const element = { open: tag, close: null };
      elements.push(element);
      if (!isVoidTag(tag)) opened.push(element);
    }
  }
  return elements;
}

function nextMark(text, position) {
  CUSTOM_MARK.lastIndex = position;
  return CUSTOM_MARK.exec(text)?.index ?? -1;
}

function scanCustom(text, offset, outer, items) {
  for (let position = nextMark(text, 0); position >= 0;) {
    const found = matchCustom(text, position);
    if (found) {
      const { kind, name, hex } = found;
      items.push({ kind, name, hex, outer, from: offset + found.from, contentFrom: offset + found.contentFrom, contentTo: offset + found.contentTo, to: offset + found.to });
      scanCustom(text.slice(found.contentFrom, found.contentTo), offset + found.contentFrom, outer || kind === 'fg', items);
    }
    position = nextMark(text, found ? found.to : position + 1);
  }
  return items;
}

export const findCustom = text => scanCustom(maskSource(text, { htmlBlocks: true }), 0, false, []);

export function hexColor(value) {
  const found = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(value.trim());
  if (!found) return '';
  return (found[2] ?? [...found[1]].map(digit => digit + digit).join('')).toLowerCase();
}

function readFold(attributes) {
  const rest = attributes
    .map(([key, value]) => [key, key === 'class' ? value.split(/\s+/).filter(item => item && item !== HOVER_EXPAND).join(' ') : value])
    .filter(([key, value]) => value || key !== 'class');
  return { fold: DEFAULT_COLOR, fg: null, bg: null, rest, valid: true };
}

export function readCustom({ name, attributes }, resolveColor = hexColor) {
  if (isHoverExpand({ name, attributes, closing: false })) return readFold(attributes);
  if (!COLORED_TAGS.has(name)) return null;
  const colors = { fg: null, bg: null };
  let valid = true;
  const setCustom = (kind, value) => {
    const hex = resolveColor(value);
    if (hex) colors[kind] = { name: '', hex };
    else valid = false;
  };
  const readClass = (value) => {
    const kept = value.split(/\s+/).filter((item) => {
      const [, kind, color] = COLOR_CLASS.exec(item) ?? [];
      if (!COLOR_NAMES.has(color)) return Boolean(item);
      colors[kind] ??= { name: color, hex: '' };
      return false;
    });
    return kept.join(' ');
  };
  const readStyle = value => parseStyle(value).filter(([key, style]) => {
    if (key === 'color' && name === 'mark' && style.toLowerCase() === 'inherit') return false;
    if (key === 'color') setCustom('fg', style);
    else if (key === 'background' || key === 'background-color') setCustom('bg', style);
    else return true;
    return false;
  }).map(([key, style]) => `${key}:${style}`).join(';');

  const readers = { class: readClass, style: readStyle };
  const values = attributes.filter(([key], index) => attributes.findIndex(([other]) => other === key) === index);
  const fontColor = name === 'font' ? values.find(([key]) => key === 'color') : null;
  if (fontColor) setCustom('fg', fontColor[1]);
  const rest = values
    .filter(item => item !== fontColor)
    .sort(([first], [second]) => (second === 'class') - (first === 'class'))
    .map(([key, value]) => [key, readers[key] ? readers[key](value) : value])
    .filter(([key, value]) => value || !readers[key]);
  if (name === 'mark' && !colors.bg) colors.bg = DEFAULT_COLOR;
  return colors.fg || colors.bg || !valid ? { ...colors, rest, valid } : null;
}

export function formatSourceTag(name, attributes) {
  const format = ([key, value]) => {
    if (value === '') return ` ${key}`;
    return value.includes('"') ? ` ${key}='${value}'` : ` ${key}="${value}"`;
  };
  return `<${name}${attributes.map(format).join('')}>`;
}

export function applyEdits(text, changes) {
  const positions = new Map();
  let result = '';
  let last = 0;
  for (const change of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    result += text.slice(last, change.from);
    positions.set(change, result.length);
    result += change.insert;
    last = change.to;
  }
  return { text: result + text.slice(last), positions };
}
