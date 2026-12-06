const DOLLAR = '$';
const BACKSLASH = '\\';
const SPACE = /\s/;
const DIGIT = /\d/;
const BLANK_LINE = /\n[ \t]*\n/y;
const DISPLAY_ENVIRONMENTS = ['equation', 'equation*', 'align', 'align*', 'gather', 'gather*'];
const ENVIRONMENT = new RegExp(`\\\\begin\\{(${DISPLAY_ENVIRONMENTS.map(name => name.replace('*', '\\*')).join('|')})\\}`, 'y');

const isEscaped = (text, position) => {
  let count = 0;
  for (let index = position - 1; index >= 0 && text[index] === BACKSLASH; index -= 1) count += 1;
  return count % 2 === 1;
};

const startsBlankLine = (text, position) => {
  BLANK_LINE.lastIndex = position;
  return BLANK_LINE.test(text);
};

function findClosing(text, from, display) {
  let depth = 0;
  for (let position = from; position < text.length; position += 1) {
    const character = text[position];
    if (character === BACKSLASH) position += 1;
    else if (character === '\n' && startsBlankLine(text, position)) return -1;
    else if (character === '{') depth += 1;
    else if (character === '}') depth = Math.max(0, depth - 1);
    else if (character === DOLLAR && depth === 0 && (!display || text[position + 1] === DOLLAR)) {
      if (display) return position;
      if (!SPACE.test(text[position - 1]) && !DIGIT.test(text[position + 1] ?? '')) return position;
    }
  }
  return -1;
}

function findEnvironmentEnd(text, from, closing) {
  for (let position = from; position < text.length; position += 1) {
    if (text[position] === '\n' && startsBlankLine(text, position)) return -1;
    if (text.startsWith(closing, position)) return position + closing.length;
  }
  return -1;
}

function matchEnvironment(text, position) {
  ENVIRONMENT.lastIndex = position;
  const found = ENVIRONMENT.exec(text);
  if (!found) return null;
  const to = findEnvironmentEnd(text, ENVIRONMENT.lastIndex, `\\end{${found[1]}}`);
  return to < 0 ? null : { display: true, from: position, contentFrom: position, contentTo: to, to };
}

function matchDollars(text, position) {
  const display = text[position + 1] === DOLLAR;
  const contentFrom = position + (display ? 2 : 1);
  if (!display && SPACE.test(text[contentFrom] ?? ' ')) return null;
  const contentTo = findClosing(text, contentFrom, display);
  if (contentTo < 0 || text.slice(contentFrom, contentTo).trim() === '') return null;
  return { display, from: position, contentFrom, contentTo, to: contentTo + (display ? 2 : 1) };
}

function paragraphStart(text, position) {
  const breaks = /\n[ \t]*\n/g;
  let start = 0;
  for (let found = breaks.exec(text); found && found.index + found[0].length <= position; found = breaks.exec(text)) start = found.index + found[0].length;
  return start;
}

export function formulaAround(text, from, to) {
  for (let position = paragraphStart(text, from); position <= from; position += 1) {
    const found = startsMath(text, position) ? matchMath(text, position) : null;
    if (!found) continue;
    if (found.contentFrom <= from && to <= found.contentTo) return found;
    position = found.to - 1;
  }
  return null;
}

export const startsMath =(text, position = 0) => text[position] === DOLLAR || text.startsWith('\\begin{', position);

export function matchMath(text, position = 0) {
  if (!startsMath(text, position) || isEscaped(text, position)) return null;
  return text[position] === DOLLAR ? matchDollars(text, position) : matchEnvironment(text, position);
}
