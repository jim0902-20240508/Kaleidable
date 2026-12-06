import { HOVER_EXPAND } from './custom-syntax.js';

const INLINE_TAGS = ['span', 'mark', 'font', 'b', 'strong', 'i', 'em', 'u', 's', 'del', 'sup', 'sub', 'kbd', 'code', 'br'];
const TABLE_TAGS = ['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'];
const BLOCK_TAGS = [
  'div', 'p', 'center', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol', 'li',
  'details', 'summary', 'figure', 'figcaption', ...TABLE_TAGS,
];
const SAFE_TAGS = new Set([...INLINE_TAGS, ...BLOCK_TAGS]);
const VOID_TAGS = new Set(['br', 'hr', 'col']);
const OPTIONAL_END_TAGS = new Set(['p', 'li', 'tr', 'th', 'td', 'thead', 'tbody', 'tfoot', 'colgroup']);
const RENAMED_TAGS = { font: 'span', center: 'div' };
const ALIGNED_TAGS = new Set(['div', 'p', ...TABLE_TAGS]);
const ALIGN_VALUES = ['left', 'center', 'right', 'justify'];
const RESERVED_CLASS = /^(?:cm|md)-/i;
const CLASS_NAME = /^[\w-]+$/;
const SPAN_COUNT = /^[1-9]\d{0,2}$/;
const COLOR_VALUE = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+)$/i;

export const CELL_BORDER = '--cell-border';
const STYLE_NAME = /^(?:--cell-border|color|background|background-color|font|font-(?:size|weight|style|family|variant)|text-(?:align|indent|transform|decoration(?:-(?:line|color|style|thickness))?)|vertical-align|line-height|letter-spacing|word-spacing|white-space|border(?:-(?:top|right|bottom|left))?(?:-(?:width|style|color))?|border-(?:radius|collapse|spacing)|(?:padding|margin)(?:-(?:top|right|bottom|left))?|(?:min-|max-)?(?:width|height)|display|gap|grid-(?:column|row|template-columns|template-rows)|list-style-type)$/;
const STYLE_VALUE = /^[\p{L}\p{N}\s#.,%()+*/'"_-]+$/u;
const STYLE_FUNCTIONS = new Set(['', 'rgb', 'rgba', 'hsl', 'hsla', 'calc', 'min', 'max', 'clamp', 'var', 'repeat', 'minmax']);

const TAG_SOURCE = '<(\\/?)([a-zA-Z][\\w-]*)((?:\\s+[a-zA-Z:_][\\w.:-]*(?:\\s*=\\s*(?:[^\\s"\'=<>`]+|\'[^\']*\'|"[^"]*"))?)*)\\s*(\\/?)>';
const TAG_START = new RegExp(`^${TAG_SOURCE}`);
const ATTRIBUTE = /([a-zA-Z:_][\w.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

const escapeAttribute = text => text.replace(/[&<>"']/g, character => ESCAPES[character]);
const escapeText = text => text.replace(/[<>"']|&(?!#?\w+;)/g, character => ESCAPES[character]);

function readTag([raw, slash, name, attributes, selfClosing]) {
  const values = [...attributes.matchAll(ATTRIBUTE)].map(([, key, double, single, plain]) => [key.toLowerCase(), double ?? single ?? plain ?? '']);
  return { raw, name: name.toLowerCase(), closing: slash === '/', selfClosing: selfClosing === '/', attributes: values };
}

export function parseTag(text) {
  const found = TAG_START.exec(text);
  return found ? readTag(found) : null;
}

export function findTags(text) {
  const pattern = new RegExp(`<!--[\\s\\S]*?-->|${TAG_SOURCE}`, 'g');
  return [...text.matchAll(pattern)].filter(found => found[2]).map(found => ({ from: found.index, to: found.index + found[0].length, ...readTag(found) }));
}

export const isHoverExpand = ({ name, closing, attributes }) => name === 'span' && !closing && attributes.some(([key, value]) => key === 'class' && value.split(/\s+/).includes(HOVER_EXPAND));

export function findClosingTag(text) {
  const [opening, ...tags] = findTags(text);
  let depth = 1;
  return tags.filter(({ name }) => name === opening.name).find((tag) => {
    depth += tag.closing ? -1 : 1;
    return depth === 0;
  }) ?? null;
}

export const isVoidTag = ({ name, selfClosing }) => selfClosing || VOID_TAGS.has(name);
export const isSafeTag = ({ name }) => SAFE_TAGS.has(name);
export const isInlineTag = ({ name }) => INLINE_TAGS.includes(name);

export function parseStyle(text) {
  return text.split(';').map((item) => {
    const colon = item.indexOf(':');
    return [item.slice(0, Math.max(0, colon)).trim().toLowerCase(), item.slice(colon + 1).trim()];
  }).filter(([name, value]) => name && value);
}

export const formatStyle = entries => entries.map(([name, value]) => `${name}:${value}`).join(';');

function isSafeStyle([name, value]) {
  if (!STYLE_NAME.test(name) || !STYLE_VALUE.test(value) || value.includes('/*')) return false;
  if (name.startsWith('margin') && /(?:^|[\s(])-/.test(value)) return false;
  return [...value.matchAll(/([\p{L}\p{N}_-]*)\(/gu)].every(([, call]) => STYLE_FUNCTIONS.has(call.toLowerCase()));
}

function safeAttributes({ name, attributes }) {
  const values = {};
  attributes.forEach(([key, value]) => {
    if (!(key in values)) values[key] = value;
  });
  const styles = parseStyle(values.style ?? '').filter(isSafeStyle);
  if (name === 'font' && COLOR_VALUE.test(values.color ?? '') && !styles.some(([key]) => key === 'color')) styles.unshift(['color', values.color]);
  if (name === 'center') styles.unshift(['text-align', 'center']);
  const classes = (values.class ?? '').split(/\s+/).filter(item => CLASS_NAME.test(item) && !RESERVED_CLASS.test(item));
  const safe = {};
  if (classes.length > 0) safe.class = classes.join(' ');
  if (styles.length > 0) safe.style = formatStyle(styles);
  if (values.title) safe.title = values.title;
  if (name === 'details' && 'open' in values) safe.open = '';
  if (ALIGNED_TAGS.has(name) && ALIGN_VALUES.includes(values.align?.toLowerCase())) safe.align = values.align.toLowerCase();
  if (name === 'td' || name === 'th') ['colspan', 'rowspan'].filter(key => SPAN_COUNT.test(values[key] ?? '')).forEach((key) => { safe[key] = values[key]; });
  return safe;
}

export function safeElement(tag) {
  return isSafeTag(tag) ? { tag: RENAMED_TAGS[tag.name] ?? tag.name, attributes: tag.closing ? {} : safeAttributes(tag) } : null;
}

export function formatTag({ tag, attributes = {} }) {
  return `<${tag}${Object.entries(attributes).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('')}>`;
}

function formatSafeTag(tag) {
  const element = safeElement(tag);
  if (!element) return escapeText(tag.raw);
  if (!tag.closing) return formatTag(element);
  return VOID_TAGS.has(tag.name) ? '' : `</${element.tag}>`;
}

export function sanitizeHtml(text) {
  const pattern = new RegExp(`<!--[\\s\\S]*?-->|${TAG_SOURCE}`, 'g');
  let result = '';
  let last = 0;
  for (const found of text.matchAll(pattern)) {
    result += escapeText(text.slice(last, found.index));
    if (found[2]) result += formatSafeTag(readTag(found));
    last = found.index + found[0].length;
  }
  return result + escapeText(text.slice(last));
}

export function updateOpenTags(open, tags) {
  const next = [...open];
  for (const tag of tags) {
    if (!isSafeTag(tag) || OPTIONAL_END_TAGS.has(tag.name) || isVoidTag(tag)) continue;
    if (!tag.closing) next.push(tag.name);
    else if (next.pop() !== tag.name) return null;
  }
  return next;
}
