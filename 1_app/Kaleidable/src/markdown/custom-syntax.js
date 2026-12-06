import { matchMath, startsMath } from './math-syntax.js';

export const COLORS = [
  { emoji: '🔴', name: 'red', fg: '--red', bg: '--darkred' },
  { emoji: '🟠', name: 'orange', fg: '--orange', bg: '--darkorange' },
  { emoji: '🟡', name: 'yellow', fg: '--yellow', bg: '--darkyellow' },
  { emoji: '🟢', name: 'green', fg: '--green', bg: '--darkgreen' },
  { emoji: '🔵', name: 'blue', fg: '--blue', bg: '--darkblue' },
  { emoji: '🟣', name: 'purple', fg: '--purple', bg: '--darkpurple' },
  { emoji: '🟤', name: 'brown', fg: '--brown', bg: '--darkbrown' },
  { emoji: '⚫', name: 'black', fg: '--black', bg: '--black' },
  { emoji: '⚪', name: 'white', fg: '--white', bg: '--white' },
];
export const DEFAULT_BACKGROUND = '--darkyellow';
export const CUSTOM_EMOJI = '🎨';
export const HOVER_EXPAND = 'hover-expand-tooltip';
export const CLOSING_MARKS = { fg: '=', bg: '==', fold: '◀' };

const FOLD_START = '▶';
const FOLD_END = CLOSING_MARKS.fold;
const EMOJI_STYLE = '️';
const MAX_DEPTH = 8;
const STOP = -1;
const VARIATION = '\\uFE0F?';
const EMOJIS = [...COLORS.map(({ emoji }) => emoji), CUSTOM_EMOJI].join('|');
const OPENING = new RegExp(`(==?)(?:(${COLORS.map(({ emoji }) => emoji).join('|')})${VARIATION}|${CUSTOM_EMOJI}${VARIATION}([0-9a-f]{6}) )`, 'iuy');
const DEFAULT_OPENING = new RegExp(`==(?=[^\\s=]|=(?:${EMOJIS}))`, 'uy');
const TAG = /<\/?[a-z][\w-]*(?:\s+[a-z:_][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<[a-z][\w+.-]*:[^\s<>]*>|<!--[\s\S]*?-->/iy;
const LINK_TARGET = /\]\((?:[^()\\\n]|\\.|\((?:[^()\\\n]|\\.)*\))*\)/y;
const BLANK_LINE = /\n[ \t]*(?=\n)/y;
const BACKTICKS = /`+/y;

export const CUSTOM_START = new RegExp(`\\\\(?=[▶◀])|==(?=\\S)|=(?=${EMOJIS})|▶(?=[\\s\\S]*◀)`, 'u');

function matchAt(pattern, text, position) {
  pattern.lastIndex = position;
  return pattern.exec(text);
}

function openingAt(text, position) {
  const found = matchAt(OPENING, text, position);
  if (found) {
    const [whole, mark, emoji, hex] = found;
    const name = emoji ? COLORS.find(color => color.emoji === emoji).name : '';
    return { kind: mark.length === 2 ? 'bg' : 'fg', name, hex: hex ? hex.toLowerCase() : '', contentFrom: position + whole.length };
  }
  return matchAt(DEFAULT_OPENING, text, position) ? { kind: 'bg', name: '', hex: '', contentFrom: position + 2 } : null;
}

function skipCode(text, position) {
  const [ticks] = matchAt(BACKTICKS, text, position);
  const pattern = /`+/g;
  pattern.lastIndex = position + ticks.length;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    if (found[0].length === ticks.length) return found.index + ticks.length;
  }
  return position + ticks.length;
}

function skipProtected(text, position, brackets) {
  const character = text[position];
  const math = startsMath(text, position) ? matchMath(text, position) : null;
  if (math) return math.to;
  if (character === '\\') return position + 2;
  if (character === '`') return skipCode(text, position);
  if (character === '\n') return matchAt(BLANK_LINE, text, position) ? STOP : position + 1;
  if (character === '<') return position + (matchAt(TAG, text, position)?.[0].length ?? 1);
  if (character === '[') {
    brackets.open += 1;
    return position + 1;
  }
  if (character !== ']') return position;
  const target = matchAt(LINK_TARGET, text, position);
  if (target && brackets.open === 0) return STOP;
  brackets.open = Math.max(0, brackets.open - 1);
  return position + (target ? target[0].length : 1);
}

const isFoldMark = (text, position, mark) => text[position] === mark && text[position + 1] !== EMOJI_STYLE;

function findFoldEnd(text, contentFrom) {
  const brackets = { open: 0 };
  let depth = 1;
  let position = contentFrom;
  while (position < text.length) {
    const next = skipProtected(text, position, brackets);
    if (next === STOP) return null;
    if (next > position) {
      position = next;
      continue;
    }
    if (isFoldMark(text, position, FOLD_START)) depth += 1;
    else if (isFoldMark(text, position, FOLD_END)) depth -= 1;
    if (depth === 0) return position;
    position += 1;
  }
  return null;
}

function findFold(text, position, known) {
  if (known.has(position)) return known.get(position);
  const contentFrom = position + FOLD_START.length;
  const contentTo = isFoldMark(text, position, FOLD_START) ? findFoldEnd(text, contentFrom) : null;
  const isValid = contentTo !== null && text.slice(contentFrom, contentTo).trim() !== '';
  const found = isValid ? { kind: 'fold', name: '', hex: '', from: position, contentFrom, contentTo, to: contentTo + FOLD_END.length } : null;
  known.set(position, found);
  return found;
}

function equalsLength(text, position) {
  let end = position;
  while (text[end] === '=') end += 1;
  return end - position;
}

function findColorEnd(text, { kind, contentFrom }, depth, known) {
  const mark = CLOSING_MARKS[kind];
  const brackets = { open: 0 };
  let position = contentFrom;
  while (position < text.length) {
    const next = skipProtected(text, position, brackets);
    if (next === STOP) return null;
    if (next > position) position = next;
    else if (text[position] === FOLD_START) position = findFold(text, position, known.folds)?.to ?? position + 1;
    else if (text[position] === '=') {
      const closes = text.startsWith(mark, position) && /\S/.test(text.slice(contentFrom, position)) && !/\s/.test(text[position - 1]);
      const opener = openingAt(text, position);
      const nested = opener && !(closes && opener.kind === kind) ? findColor(text, position, depth + 1, known) : null;
      if (nested) position = nested.to;
      else if (closes) return position;
      else position += equalsLength(text, position);
    } else position += 1;
  }
  return null;
}

function findColor(text, position, depth, known) {
  if (depth > MAX_DEPTH) return null;
  const id = `${depth}:${position}`;
  if (known.colors.has(id)) return known.colors.get(id);
  const opening = openingAt(text, position);
  const contentTo = opening && findColorEnd(text, opening, depth, known);
  const found = contentTo === null ? null : { ...opening, from: position, contentTo, to: contentTo + CLOSING_MARKS[opening.kind].length };
  known.colors.set(id, found);
  return found;
}

export function matchCustom(text, position = 0) {
  if (text[position] === FOLD_START) return findFold(text, position, new Map());
  return text[position] === '=' ? findColor(text, position, 0, { colors: new Map(), folds: new Map() }) : null;
}

export function customElement({ kind, name, hex }) {
  if (kind === 'fold') return { tag: 'span', attributes: { class: HOVER_EXPAND } };
  const tag = kind === 'fg' ? 'span' : 'mark';
  if (hex) return { tag, attributes: { style: `${kind === 'fg' ? 'color' : 'background-color'}:#${hex}` } };
  return { tag, attributes: name ? { class: `${kind}-${name}` } : {} };
}

export function customOpening({ kind, name, hex }) {
  if (kind === 'fold') return FOLD_START;
  const mark = CLOSING_MARKS[kind];
  if (hex) return `${mark}${CUSTOM_EMOJI}${hex} `;
  return mark + (COLORS.find(color => color.name === name)?.emoji ?? '');
}
