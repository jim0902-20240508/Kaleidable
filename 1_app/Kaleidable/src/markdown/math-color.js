import { COLORS, matchCustom } from './custom-syntax.js';

const WRAPPERS = {
  fg: { open: color => `\\textcolor{${color}}{`, close: '}', pattern: /\\textcolor\{([^{}]*)\}\{$/ },
  bg: { open: color => `\\colorbox{${color}}{$`, close: '$}', pattern: /\\colorbox\{([^{}]*)\}\{\$$/ },
};
const THEMED_COLOR = new RegExp(`(^|[;"])(background-color|color):(${COLORS.map(({ name }) => name).join('|')})(?=[;"])`, 'g');

export function mathColorOf({ start, end }) {
  const sample = `${start}x${end}`;
  const custom = matchCustom(sample);
  if (custom?.to !== sample.length || custom.kind === 'fold' || (!custom.name && !custom.hex)) return null;
  return { kind: custom.kind, color: custom.hex ? `#${custom.hex}` : custom.name };
}

export function toggleMathColor(text, from, to, { kind, color }) {
  const { open, close, pattern } = WRAPPERS[kind];
  const wrapped = pattern.exec(text.slice(0, from));
  if (wrapped && text.startsWith(close, to)) {
    const openFrom = from - wrapped[0].length;
    if (wrapped[1] === color) {
      const changes = [{ from: openFrom, to: from, insert: '' }, { from: to, to: to + close.length, insert: '' }];
      return { changes, from: openFrom, to: openFrom + to - from };
    }
    const opening = open(color);
    const shift = opening.length - wrapped[0].length;
    return { changes: [{ from: openFrom, to: from, insert: opening }], from: from + shift, to: to + shift };
  }
  const opening = open(color);
  return { changes: [{ from, to: from, insert: opening }, { from: to, to, insert: close }], from: from + opening.length, to: to + opening.length };
}

export function themedColor(name, kind) {
  const found = COLORS.find(color => color.name === name);
  return found ? `var(${found[kind]})` : undefined;
}

export function themeMathColors(html) {
  return html.replace(THEMED_COLOR, (whole, before, property, name) => `${before}${property}:${themedColor(name, property === 'color' ? 'fg' : 'bg')}`);
}
