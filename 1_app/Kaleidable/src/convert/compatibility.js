import { CLOSING_MARKS, customElement, customOpening } from '../markdown/custom-syntax.js';
import { formatTag, isVoidTag, parseStyle, parseTag } from '../markdown/html-tags.js';
import { joinedLineChanges } from '../edit/markup-toggle.js';
import { applyEdits, findCustom, findElements, formatSourceTag, hexColor, readCustom } from './source-scan.js';

export const MODES = ['update', 'custom', 'class', 'inline'];

const BLANK_LINE = /\n[ \t]*\n/;
const KINDS = ['fold', 'bg', 'fg'];

const classesOf = value => value.split(/\s+/).filter(Boolean);
const valueOf = ({ attributes }, name) => attributes.find(([key]) => key === name)?.[1] ?? '';
const sameText = (first, second) => first.toLowerCase() === second.toLowerCase();

function matchesRule(tag, { from }) {
  if (tag.closing || tag.name !== from.name) return false;
  return from.attributes.every(([key, expected]) => {
    if (!tag.attributes.some(([name]) => name === key)) return false;
    const value = valueOf(tag, key);
    if (key === 'class') return classesOf(expected).every(item => classesOf(value).includes(item));
    if (key !== 'style') return sameText(value, expected);
    const styles = parseStyle(value);
    return parseStyle(expected).every(([name, style]) => styles.some(([other, current]) => other === name && sameText(current, style)));
  });
}

function mergeAttribute(key, current, removed, added) {
  if (key === 'class') return [...new Set([...classesOf(current).filter(item => !classesOf(removed).includes(item)), ...classesOf(added)])].join(' ');
  if (key !== 'style') return added || (removed ? '' : current);
  const dropped = new Set([...parseStyle(removed), ...parseStyle(added)].map(([name]) => name));
  return [...parseStyle(current).filter(([name]) => !dropped.has(name)), ...parseStyle(added)].map(([name, value]) => `${name}:${value}`).join(';');
}

function applyRule(tag, { from, to }) {
  const keys = [...new Set([...tag.attributes, ...to.attributes].map(([key]) => key))];
  const changed = new Set([...from.attributes, ...to.attributes].map(([key]) => key));
  const attributes = keys
    .map(key => [key, changed.has(key) ? mergeAttribute(key, valueOf(tag, key), valueOf(from, key), valueOf(to, key)) : valueOf(tag, key)])
    .filter(([key, value]) => value || !changed.has(key));
  return { ...tag, name: to.name, attributes };
}

function readRules(rules) {
  return rules
    .filter(rule => rule.enabled !== false)
    .map(({ from, to }) => ({ from: parseTag(from.trim()), to: parseTag(to.trim()) }))
    .filter(({ from, to }) => from && to);
}

function updateTag(tag, rules) {
  const rule = rules.find(item => matchesRule(tag, item));
  return rule ? applyRule(tag, rule) : null;
}

const withinRanges = (ranges, from, to) => !ranges || ranges.some(range => range.from <= from && to <= range.to);

function updateHtml(text, { rules, ranges }) {
  const edits = [];
  let skipped = 0;
  for (const { open, close } of findElements(text)) {
    const updated = withinRanges(ranges, open.from, (close ?? open).to) ? updateTag(open, rules) : null;
    if (!updated) continue;
    if (!close && !isVoidTag(open)) {
      skipped += 1;
      continue;
    }
    const changes = [{ from: open.from, to: open.to, insert: formatSourceTag(updated.name, updated.attributes) }];
    if (close && updated.name !== open.name) changes.push({ from: close.from, to: close.to, insert: `</${updated.name}>` });
    edits.push(changes);
  }
  return { edits, skipped };
}

function toCustomEdit(text, { open, close }, colors) {
  if (!close || !colors.valid || colors.rest.length > 0) return null;
  const content = text.slice(open.to, close.from);
  const trimmed = content.trimEnd();
  if (!trimmed.trim() || BLANK_LINE.test(content)) return null;
  const expected = KINDS.filter(kind => colors[kind]).map(kind => ({ kind, ...colors[kind] }));
  const contentTo = open.to + trimmed.length;
  const opening = { from: open.from, to: open.to, insert: expected.map(customOpening).join('') };
  const marks = expected.map(({ kind }) => CLOSING_MARKS[kind]).join('');
  const closing = { from: contentTo, to: close.to, insert: marks + content.slice(trimmed.length) };
  return { changes: [opening, closing], opening, closing, marks, expected };
}

function isPreserved({ opening, closing, marks, expected }, positions, colors) {
  let from = positions.get(opening);
  let to = positions.get(closing) + marks.length;
  return expected.every((color) => {
    const found = colors.get(from);
    if (!found || found.to !== to || found.kind !== color.kind || found.name !== color.name || found.hex !== color.hex) return false;
    from = found.contentFrom;
    to = found.contentTo;
    return true;
  });
}

function toCustom(text, { rules, ranges, resolveColor }) {
  let candidates = [];
  let skipped = 0;
  for (const element of findElements(text)) {
    const { open, close } = element;
    if (!withinRanges(ranges, open.from, (close ?? open).to)) continue;
    const colors = readCustom(updateTag(open, rules) ?? open, resolveColor);
    if (!colors) continue;
    const edit = toCustomEdit(text, element, colors);
    if (edit) candidates.push(edit);
    else skipped += 1;
  }
  for (let checking = true; checking;) {
    const { text: converted, positions } = applyEdits(text, candidates.flatMap(({ changes }) => changes));
    const colors = new Map(findCustom(converted).map(color => [color.from, color]));
    const kept = candidates.filter(candidate => isPreserved(candidate, positions, colors));
    checking = kept.length < candidates.length;
    skipped += candidates.length - kept.length;
    candidates = kept;
  }
  return { edits: candidates.map(({ changes }) => changes), skipped };
}

function inlineElement(item, palette) {
  const { kind, name, hex, outer } = item;
  if (kind === 'fold') return customElement(item);
  if (kind === 'fg') return { tag: 'span', attributes: { style: `color:#${hex || palette.fg[name]}` } };
  const color = name === 'white' && !outer ? `#${palette.fg.black}` : 'inherit';
  return { tag: 'mark', attributes: { style: `background-color:#${hex || palette.bg[name || 'default']};color:${color}` } };
}

function toHtml(text, { ranges }, createElement) {
  const joined = new Set();
  const lineBreaks = ({ kind, contentFrom, contentTo }) => (kind === 'fold' ? joinedLineChanges(text, contentFrom, contentTo).filter(({ from }) => !joined.has(from) && joined.add(from)) : []);
  const edits = findCustom(text).filter(({ from, to }) => withinRanges(ranges, from, to)).map((color) => {
    const element = createElement(color);
    return [
      { from: color.from, to: color.contentFrom, insert: formatTag(element) },
      ...lineBreaks(color),
      { from: color.contentTo, to: color.to, insert: `</${element.tag}>` },
    ];
  });
  return { edits, skipped: 0 };
}

const CONVERTERS = {
  update: updateHtml,
  custom: toCustom,
  class: (text, options) => toHtml(text, options, customElement),
  inline: (text, options) => toHtml(text, options, color => inlineElement(color, options.palette)),
};

export function convertCompatibility(text, mode, { rules = [], palette = null, ranges = null, resolveColor = hexColor } = {}) {
  const { edits, skipped } = CONVERTERS[mode](text, { rules: readRules(rules), palette, ranges, resolveColor });
  const changes = edits.flat().sort((a, b) => a.from - b.from || a.to - b.to);
  return { changes, converted: edits.length, skipped };
}
