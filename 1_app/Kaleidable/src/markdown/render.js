import { CUSTOM_START, customElement, matchCustom } from './custom-syntax.js';
import { mathMarkup } from './math.js';
import { matchMath } from './math-syntax.js';
import { renderHtmlTable, splitHtmlTables } from './table/static-view.js';
import { findClosingTag, formatStyle, formatTag, isHoverExpand, parseStyle, parseTag, safeElement, sanitizeHtml } from './html-tags.js';

const SAFE_LINK = /^(https?:|mailto:)/i;
const DEEP_HEADING = /^ {0,3}(#{7,9})(?=\s|$)(.*)(?:\n+|$)/;
const STRIKETHROUGH = /^~~(?=[^\s~])([\s\S]*?[^\s~])~~(?=[^~]|$)/;
const MARKUP = /[\\`*_[\]|<$]|~~|^\s*(?:#{1,9}|[-+]|\d+[.)]|>)(?:\s|$)|^\s*>|^\s*[=-]{2,}\s*$|https?:|www\.|\S@\S/m;
const ESCAPED_FOLD = /^\\([▶◀])/;
const CELL_BREAK = /<(?:br|col)\b[^>]*>/g;
const CELL_BLOCK_TAG = /<(\/?)(?:table|caption|colgroup|thead|tbody|tfoot|tr|th|td|div|details|summary|figure|figcaption)\b[^>]*>/g;
const CELL_STYLE = / style="([^"]*)"/g;
const CELL_STYLE_NAMES = ['color', 'background', 'background-color', 'font-weight', 'font-style', 'text-decoration'];
const MATH_OPENING = /\$|\\begin\{/;
const MATH_HTML_START = '<!--math-->';
const MATH_HTML_END = '<!--/math-->';
const PRESERVED_HTML = new RegExp(`(${MATH_HTML_START}[\\s\\S]*?${MATH_HTML_END}|<table>[\\s\\S]*?</table>)`);
const TABLE_BREAKS = />\n+/g;
const SINGLE_PARAGRAPH =/^<p>((?:(?!<p>)[\s\S])*)<\/p>$/;
const CACHE_LIMIT = 5000;
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

const escapeHtml = text => text.replace(/[<>"']|&(?!#?\w+;)/g, character => ESCAPES[character]);
const escapeSource = text => text.replace(/[&<>"']/g, character => ESCAPES[character]);

const tokenizer = {
  tag(source) {
    const tag = parseTag(source);
    return tag && safeElement(tag) ? { type: 'html', raw: tag.raw, text: tag.raw, block: false } : undefined;
  },
  heading(source) {
    const found = DEEP_HEADING.exec(source);
    if (!found) return false;
    const text = found[2].trim().replace(/(^|[ \t])#+$/, '').trim();
    return { type: 'heading', raw: found[0], depth: found[1].length, text, tokens: this.lexer.inline(text) };
  },
  del(source) {
    const found = STRIKETHROUGH.exec(source);
    return found ? { type: 'del', raw: found[0], text: found[1], tokens: this.lexer.inlineTokens(found[1]) } : undefined;
  },
};

function formatHoverExpand(attributes, source, content) {
  return `${formatTag({ tag: 'span', attributes: { ...attributes, 'data-source': source } })}${content}</span>`;
}

const customExtension = {
  name: 'custom',
  level: 'inline',
  start: source => CUSTOM_START.exec(source)?.index,
  tokenizer(source) {
    const escaped = ESCAPED_FOLD.exec(source);
    if (escaped) return { type: 'text', raw: escaped[0], text: escaped[1] };
    const custom = matchCustom(source);
    if (!custom) return undefined;
    const content = source.slice(custom.contentFrom, custom.contentTo);
    return { type: 'custom', raw: source.slice(0, custom.to), custom, content, tokens: this.lexer.inlineTokens(content) };
  },
  renderer({ custom, content, tokens }) {
    const { tag, attributes } = customElement(custom);
    const inner = this.parser.parseInline(tokens);
    return custom.kind === 'fold' ? formatHoverExpand(attributes, content, inner) : `${formatTag({ tag, attributes })}${inner}</${tag}>`;
  },
};

function startOfMath(source) {
  const index = source.search(MATH_OPENING);
  return index < 0 ? undefined : index;
}

const mathExtensionFor = inCell => ({
  name: 'math',
  level: 'inline',
  start: startOfMath,
  tokenizer(source) {
    const found = matchMath(source);
    return found ? { type: 'math', raw: source.slice(0, found.to), display: found.display, latex: source.slice(found.contentFrom, found.contentTo) } : undefined;
  },
  renderer({ raw, display, latex }) {
    const markup = mathMarkup(latex, display, { inCell });
    return markup === null ? escapeSource(raw) : `${MATH_HTML_START}<span class="${display ? 'md-math md-math-display' : 'md-math'}">${markup}</span>${MATH_HTML_END}`;
  },
});

const hoverExpandExtension = {
  name: 'hoverExpand',
  level: 'inline',
  tokenizer(source) {
    const tag = parseTag(source);
    const closing = tag && isHoverExpand(tag) ? findClosingTag(source) : null;
    if (!closing) return undefined;
    const content = source.slice(tag.raw.length, closing.from);
    return { type: 'hoverExpand', raw: source.slice(0, closing.to), attributes: safeElement(tag).attributes, content, tokens: this.lexer.inlineTokens(content) };
  },
  renderer({ attributes, content, tokens }) {
    return formatHoverExpand(attributes, content, this.parser.parseInline(tokens));
  },
};

const renderer = {
  html: text => sanitizeHtml(text),
  link: (href, title, text) => `<a data-url="${escapeHtml(href)}" target="_blank" rel="noopener">${text}</a>`,
};

function keepSource(token) {
  if (token.type !== 'image' && !(token.type === 'link' && !SAFE_LINK.test(token.href))) return;
  token.type = 'text';
  token.text = escapeSource(token.raw);
  delete token.tokens;
}

const parsers = new Map();
const cache = new Map();

function createParser(inCell) {
  return new globalThis.marked.Marked({ breaks: true, gfm: true, extensions: [mathExtensionFor(inCell), customExtension, hoverExpandExtension], tokenizer, renderer, walkTokens: keepSource });
}

function getParser(inCell = false) {
  if (!parsers.has(inCell)) parsers.set(inCell, createParser(inCell));
  return parsers.get(inCell);
}

function renderParts(text, renderText, renderContent) {
  const parts = splitHtmlTables(text);
  if (!parts.some(part => part.table)) return renderText(text);
  return parts.map(part => (part.table ? renderHtmlTable(part.text, renderContent) : renderText(part.text))).join('\n');
}

const parseMarkdown = text => getParser().parse(text).trim() || escapeSource(text);

export const renderMarkdown = text => renderParts(text, parseMarkdown, content => renderInline(content));

export const renderInline = text => getParser().parseInline(text) || escapeSource(text);

export const renderCellInline = text => getParser(true).parseInline(text) || escapeSource(text);

function keepCellStyle(_, style) {
  const kept = formatStyle(parseStyle(style).filter(([name]) => CELL_STYLE_NAMES.includes(name)));
  return kept && ` style="${kept}"`;
}

const cleanCellHtml = html => html
  .replace(CELL_BREAK, ' ')
  .replace(CELL_BLOCK_TAG, '<$1span>')
  .replace(CELL_STYLE, keepCellStyle);

const toCellHtml = html => html
  .split(PRESERVED_HTML)
  .map((part, index) => {
    if (index % 2 === 0) return cleanCellHtml(part);
    return part.startsWith(MATH_HTML_START) ? part : part.replace(TABLE_BREAKS, '>');
  })
  .join('')
  .replace(SINGLE_PARAGRAPH, '$1');

const parseCell = text => toCellHtml(getParser(true).parse(text).trim() || escapeSource(text));

export function renderCell(text) {
  if (!MARKUP.test(text) && !CUSTOM_START.test(text)) return null;
  if (!cache.has(text)) {
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(text, renderParts(text, parseCell, renderCellInline));
  }
  return cache.get(text);
}
