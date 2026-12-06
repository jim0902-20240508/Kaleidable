import { escapeRegExp } from '../../search/search.js';

export const TAB_SIZE = 4;
const DEFAULT_BULLET = '-';
const STANDARD_BULLETS = ['-', '*', '+'];
const CHINESE_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const CIRCLED_SOLID = '❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴';
const ROMAN = [['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]];

const isBlank = line => line.trim() === '';
const isFullWidth = text => /[^\u0000-ÿ]/.test(text);
const indentOf = line => /^\s*/.exec(line)[0];

function levelOf(line, tabSize = TAB_SIZE) {
  const indent = indentOf(line);
  const tabs = indent.split('\t').length - 1;
  return tabs + Math.floor((indent.length - tabs) / tabSize);
}

function toChinese(number) {
  if (number <= 10) return CHINESE_DIGITS[number];
  if (number >= 100) return String(number);
  const tens = Math.floor(number / 10);
  return `${tens > 1 ? CHINESE_DIGITS[tens] : ''}十${CHINESE_DIGITS[number % 10]}`;
}

function fromChinese(text) {
  if (!text.includes('十')) return Math.max(1, CHINESE_DIGITS.indexOf(text));
  const [tens, ones] = text.split('十');
  return (tens ? CHINESE_DIGITS.indexOf(tens) : 1) * 10 + CHINESE_DIGITS.indexOf(ones);
}

function toAlphabet(number) {
  let text = '';
  for (let rest = number; rest > 0; rest = Math.floor((rest - 1) / 26)) text = String.fromCharCode(65 + ((rest - 1) % 26)) + text;
  return text;
}

const fromAlphabet = text => [...text.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

function toRoman(number) {
  let rest = number;
  return ROMAN.map(([symbol, value]) => {
    const count = Math.floor(rest / value);
    rest -= count * value;
    return symbol.repeat(count);
  }).join('');
}

function fromRoman(text) {
  let rest = text.toUpperCase();
  let sum = 0;
  ROMAN.forEach(([symbol, value]) => {
    while (rest.startsWith(symbol)) {
      sum += value;
      rest = rest.slice(symbol.length);
    }
  });
  return sum;
}

const circledText = (number, symbols) => symbols[number - 1] ?? `(${number})`;
const lastNumber = text => Number(text.split('.').at(-1)) || 1;

const COMMON_NUMBERS = [
  { pattern: /^[（(]([一二三四五六七八九十]+)[）)]\s*/, read: fromChinese },
  { pattern: /^([一二三四五六七八九十]+)、\s*/, read: fromChinese },
  { pattern: /^[（(](\d+)[）)]\s*/, read: Number },
  { pattern: new RegExp(`^([${CIRCLED}])\\s*`), read: text => CIRCLED.indexOf(text) + 1 },
  { pattern: new RegExp(`^([${CIRCLED_SOLID}])\\s*`), read: text => CIRCLED_SOLID.indexOf(text) + 1 },
  { pattern: /^(\d+(?:\.\d+)*)\.(?:\s+|$)/, read: lastNumber },
];
const SCHEME_NUMBERS = {
  'alphabet-toggle': [{ pattern: /^([A-Za-z]{1,2})\.(?:\s+|$)/, read: fromAlphabet }],
  'roman-toggle': [{ pattern: /^([IVXLCDM]+|[ivxlcdm]+)\.(?:\s+|$)/, read: fromRoman }],
};

const CHINESE_LEVELS = [
  number => `${toChinese(number)}、`,
  number => `（${toChinese(number)}）`,
  number => `${number}. `,
  number => `（${number}）`,
  number => `${circledText(number, CIRCLED)} `,
];
const toggleCase = (text, level) => `${level % 2 === 0 ? text : text.toLowerCase()}. `;
const NUMBER_SCHEMES = {
  'inherited-arabic': (number, parent) => `${parent ? `${parent}.` : ''}${number}. `,
  'arabic-only': number => `${number}. `,
  'circled-open': number => `${circledText(number, CIRCLED)} `,
  'circled-solid': number => `${circledText(number, CIRCLED_SOLID)} `,
  'chinese-style': (number, parent, level) => CHINESE_LEVELS[Math.min(level, CHINESE_LEVELS.length - 1)](number),
  'alphabet-toggle': (number, parent, level) => toggleCase(toAlphabet(number), level),
  'roman-toggle': (number, parent, level) => toggleCase(toRoman(number), level),
};

function matchNumber(line, scheme, tabSize) {
  const indent = indentOf(line);
  const content = line.slice(indent.length);
  for (const { pattern, read } of [...(SCHEME_NUMBERS[scheme] ?? []), ...COMMON_NUMBERS]) {
    const found = pattern.exec(content);
    if (found) {
      const parts = found[1].split('.');
      return { level: levelOf(line, tabSize), text: found[1], parent: parts.slice(0, -1).join('.'), number: read(found[1]), marker: found[0], rest: content.slice(found[0].length) };
    }
  }
  return null;
}

function matchBullet(line, bullets) {
  const content = line.slice(indentOf(line).length);
  const markers = [...new Set([...STANDARD_BULLETS, ...bullets])].filter(Boolean).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`^(?:${markers.map(marker => `${escapeRegExp(marker)}${isFullWidth(marker) ? '\\s*' : '(?:\\s+|$)'}`).join('|')})`);
  const found = pattern.exec(content);
  return found && { marker: found[0].trim(), rest: content.slice(found[0].length) };
}

function contentOf(line, { bullets, numberScheme }) {
  return (matchBullet(line, bullets) ?? matchNumber(line, numberScheme))?.rest ?? line.slice(indentOf(line).length);
}

export function listMarkerRange(line, { bullets, numberScheme }) {
  const from = indentOf(line).length;
  const marker = (matchBullet(line, bullets) ?? matchNumber(line, numberScheme))?.marker.trimEnd();
  return marker ? { from, to: from + marker.length } : null;
}

const keepChanged = (edits, lines) => edits.filter(({ index, text }) => lines[index] !== text);

export function toggleBulletList(lines, indexes, options) {
  const targets = indexes.filter(index => !isBlank(lines[index]));
  const { bullets, customBullets } = options;
  const bulletAt = line => (customBullets && bullets.length > 0 ? bullets[levelOf(line, options.tabSize) % bullets.length] : DEFAULT_BULLET);
  const isActive = (line) => {
    const marker = matchBullet(line, bullets)?.marker;
    return marker === bulletAt(line) || (!customBullets && STANDARD_BULLETS.includes(marker));
  };
  const remove = targets.every(index => isActive(lines[index]));
  return keepChanged(targets.map((index) => {
    const line = lines[index];
    const bullet = bulletAt(line);
    const prefix = remove ? '' : `${bullet}${isFullWidth(bullet) ? '' : ' '}`;
    return { index, text: indentOf(line) + prefix + contentOf(line, options) };
  }), lines);
}

function nextNumber(lines, index, level, numbered, scheme, tabSize) {
  for (let previous = index - 1; previous >= 0; previous -= 1) {
    const line = lines[previous];
    const found = numbered.get(previous) ?? (isBlank(line) ? null : matchNumber(line, scheme, tabSize));
    if (found?.level === level) return { number: found.number + 1, parent: found.parent };
    if (found?.level === level - 1) return { number: 1, parent: found.text };
    if (found && found.level < level) break;
    const continues = [...numbered].some(([key, item]) => key < previous && item.level === level);
    if (!found && !isBlank(line) && levelOf(line, tabSize) <= level && !continues) break;
  }
  return { number: 1, parent: '' };
}

export function toggleNumberedList(lines, indexes, options) {
  const targets = indexes.filter(index => !isBlank(lines[index]));
  const scheme = Object.hasOwn(NUMBER_SCHEMES, options.numberScheme) ? options.numberScheme : 'inherited-arabic';
  const numbered = new Map();
  const results = targets.map((index) => {
    const line = lines[index];
    const level = levelOf(line, options.tabSize);
    const { number, parent } = nextNumber(lines, index, level, numbered, scheme, options.tabSize);
    const marker = NUMBER_SCHEMES[scheme](number, parent, level);
    const current = matchNumber(line, scheme);
    const text = indentOf(line) + marker + contentOf(line, { ...options, numberScheme: scheme });
    numbered.set(index, { level, number, parent, text: parent && scheme === 'inherited-arabic' ? `${parent}.${number}` : String(number) });
    return { index, text, active: current?.marker === marker, plain: indentOf(line) + (current?.rest ?? '') };
  });
  const remove = results.every(({ active }) => active);
  return keepChanged(results.map(({ index, text, plain }) => ({ index, text: remove ? plain : text })), lines);
}
