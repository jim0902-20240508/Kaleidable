import { extractHeadings } from './headings.js';

const LEVELS_PER_GROUP = 3;
const NUMBER_JOINER = '-';
const GROUP_JOINER = '｜';
const MAX_NUMBER_SEGMENT = 999;
const MAX_HEADING_LEVEL = 9;
const NUMBER_PREFIX = /^(\d+(?:[-｜]\d+)*)[ \t]+/;

export function splitSource(src) {
  const text = String(src ?? '');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split('\n').map(line => (line.endsWith('\r') ? line.slice(0, -1) : line));
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === '';
  if (finalNewline) lines.pop();
  return { lines, eol, finalNewline };
}

export function joinSource({ lines, eol, finalNewline }) {
  return lines.join(eol) + (finalNewline ? eol : '');
}

export function applyLineEdits(lines, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  sorted.forEach((edit, index) => {
    const valid = edit.start >= 0 && edit.end >= edit.start && edit.end <= lines.length;
    const overlaps = index > 0 && edit.start < sorted[index - 1].end;
    if (!valid || overlaps) throw new Error(`invalid line edit ${edit.start}-${edit.end}`);
  });
  const result = [...lines];
  [...sorted].reverse().forEach(edit => result.splice(edit.start, edit.end - edit.start, ...edit.lines));
  return result;
}

export function applyEditsToText(src, edits) {
  const source = splitSource(src);
  return joinSource({ ...source, lines: applyLineEdits(source.lines, edits) });
}

function parse(src, fileName) {
  const { lines } = splitSource(src);
  return { lines, headings: extractHeadings(String(src ?? ''), fileName) };
}

export function sectionRange(headings, index, lineCount) {
  const heading = headings[index];
  const next = headings.slice(index + 1).find(other => other.level <= heading.level);
  return { start: heading.line - 1, end: next ? next.line - 1 : lineCount };
}

export function formatHeadingNumber(numbers) {
  const groups = [];
  for (let start = 0; start < numbers.length; start += LEVELS_PER_GROUP) {
    groups.push(numbers.slice(start, start + LEVELS_PER_GROUP).join(NUMBER_JOINER));
  }
  return groups.join(GROUP_JOINER);
}

export function stripHeadingNumber(text) {
  const match = NUMBER_PREFIX.exec(text);
  if (!match || match[1] !== formatHeadingNumber(match[1].split(/[-｜]/))) return text;
  const segments = match[1].split(/[-｜]/).map(Number);
  const isNumbering = segments.length <= MAX_HEADING_LEVEL && segments.every(value => value >= 1 && value <= MAX_NUMBER_SEGMENT);
  return isNumbering ? text.slice(match[0].length) : text;
}

function headingNumbers(headings) {
  const counters = [];
  return headings.map(({ level }) => {
    for (let depth = 0; depth < level - 1; depth++) {
      if (!counters[depth]) counters[depth] = 1;
    }
    counters[level - 1] = (counters[level - 1] || 0) + 1;
    counters.length = level;
    return counters.slice(0, level);
  });
}

function replaceTextRanges(lines, replacements) {
  const byLine = new Map();
  replacements.forEach(item => byLine.set(item.line, [...(byLine.get(item.line) || []), item]));
  return [...byLine.entries()].sort((a, b) => a[0] - b[0]).map(([line, items]) => {
    const text = items.sort((a, b) => b.from - a.from).reduce((current, item) => current.slice(0, item.from) + item.text + current.slice(item.to), lines[line]);
    return { start: line, end: line + 1, lines: [text] };
  });
}

const textRange = (heading) => ({ line: heading.line - 1, from: heading.textColumn, to: heading.textColumn + heading.text.length });

export function numberHeadings(src, fileName) {
  const { lines, headings } = parse(src, fileName);
  const numbers = headingNumbers(headings);
  const replacements = headings.map((heading, index) => {
    const bare = stripHeadingNumber(heading.text);
    return { ...textRange(heading), text: `${formatHeadingNumber(numbers[index])} ${bare}` };
  }).filter((item, index) => item.text !== headings[index].text);
  return { edits: replaceTextRanges(lines, replacements) };
}

export function unnumberHeadings(src, fileName) {
  const { lines, headings } = parse(src, fileName);
  const replacements = headings.map(heading => ({ ...textRange(heading), text: stripHeadingNumber(heading.text) }))
    .filter((item, index) => item.text !== headings[index].text);
  return { edits: replaceTextRanges(lines, replacements) };
}

export function renameHeading(src, fileName, index, newText) {
  const { lines, headings } = parse(src, fileName);
  const heading = headings[index];
  const text = String(newText ?? '').trim();
  if (!heading) return { edits: [], error: 'missing_heading' };
  if (!text || /[\r\n]/.test(text)) return { edits: [], error: 'invalid_name' };
  if (text === heading.text) return { edits: [] };
  return { edits: replaceTextRanges(lines, [{ ...textRange(heading), text }]) };
}

function checkSections(headings, keys) {
  const picked = [...new Set(keys)].map(Number).filter(index => headings[index]);
  if (picked.length === 0) return { error: 'missing_heading' };
  if (picked.some(index => headings[index].sourceType !== 'markdown' || !headings[index].wholeLine)) return { error: 'comment_heading' };
  return { picked: picked.sort((a, b) => a - b) };
}

function topLevelRanges(headings, picked, lineCount) {
  const ranges = [];
  picked.forEach(index => {
    const range = sectionRange(headings, index, lineCount);
    const covered = ranges.some(other => range.start >= other.start && range.end <= other.end);
    if (!covered) ranges.push({ ...range, index });
  });
  return ranges;
}

const isBlankLine = (line) => line.trim() === '';

function sectionGap(lines, headings) {
  const separated = headings.filter(heading => heading.line > 1 && heading.sourceType === 'markdown');
  const blankBefore = separated.filter(heading => isBlankLine(lines[heading.line - 2])).length;
  return blankBefore * 2 > separated.length ? 1 : 0;
}

function trimTrailingBlank(block) {
  let end = block.length;
  while (end > 0 && isBlankLine(block[end - 1])) end--;
  return block.slice(0, end);
}

function rewriteRegion(lines, headings, start, end, blocks) {
  const gap = sectionGap(lines, headings);
  const original = lines.slice(start, end);
  const trailing = original.length - trimTrailingBlank(original).length;
  const pieces = blocks.map(trimTrailingBlank).filter(block => block.length > 0);
  const joined = pieces.flatMap((block, index) => (index === 0 ? block : [...Array(gap).fill(''), ...block]));
  const trailingLines = joined.length > 0 ? lines.slice(end - trailing, end) : [];
  return { start, end, lines: [...joined, ...trailingLines] };
}

function unitsBetween(lines, start, end, boundaries) {
  const points = [...new Set([start, end, ...boundaries])].filter(point => point >= start && point <= end).sort((a, b) => a - b);
  return points.slice(0, -1).map((from, index) => ({ start: from, end: points[index + 1] })).filter(unit => unit.end > unit.start);
}

const insideAny = (point, ranges) => ranges.some(range => point >= range.start && point < range.end);

export function moveSections(src, fileName, keys, targetKey, position = 'before') {
  const { lines, headings } = parse(src, fileName);
  const checked = checkSections(headings, [...keys, targetKey]);
  if (checked.error) return { edits: [], error: checked.error };
  const picked = [...new Set(keys)].map(Number).filter(index => headings[index]).sort((a, b) => a - b);
  const ranges = topLevelRanges(headings, picked, lines.length);
  const target = sectionRange(headings, Number(targetKey), lines.length);
  const insertAt = position === 'after' ? target.end : target.start;
  if (insideAny(target.start, ranges) || ranges.some(range => insertAt > range.start && insertAt < range.end)) return { edits: [], error: 'into_self' };
  const start = Math.min(insertAt, ranges[0].start);
  const end = Math.max(insertAt, ranges[ranges.length - 1].end);
  const units = unitsBetween(lines, start, end, [insertAt, ...ranges.flatMap(range => [range.start, range.end])]);
  const moving = units.filter(unit => insideAny(unit.start, ranges));
  const staying = units.filter(unit => !insideAny(unit.start, ranges));
  const order = [...staying.filter(unit => unit.start < insertAt), ...moving, ...staying.filter(unit => unit.start >= insertAt)];
  const edit = rewriteRegion(lines, headings, start, end, order.map(unit => lines.slice(unit.start, unit.end)));
  const unchanged = edit.lines.length === end - start && edit.lines.every((line, index) => line === lines[start + index]);
  return { edits: unchanged ? [] : [edit] };
}

export function copySections(src, fileName, keys) {
  const { lines, headings } = parse(src, fileName);
  const checked = checkSections(headings, keys);
  if (checked.error) return { lines: [], text: '', error: checked.error };
  const blocks = topLevelRanges(headings, checked.picked, lines.length).map(range => trimTrailingBlank(lines.slice(range.start, range.end)));
  const gap = sectionGap(lines, headings);
  const copied = blocks.flatMap((block, index) => (index === 0 ? block : [...Array(gap).fill(''), ...block]));
  return { lines: copied, text: copied.join('\n') };
}

export function duplicateSections(src, fileName, keys) {
  const { lines, headings } = parse(src, fileName);
  const checked = checkSections(headings, keys);
  if (checked.error) return { edits: [], error: checked.error };
  const ranges = topLevelRanges(headings, checked.picked, lines.length);
  const edits = ranges.map(range => {
    const block = lines.slice(range.start, range.end);
    return rewriteRegion(lines, headings, range.start, range.end, [block, block]);
  });
  return { edits };
}

export function cutSections(src, fileName, keys) {
  const deleted = deleteSections(src, fileName, keys);
  if (deleted.error) return { edits: [], lines: [], error: deleted.error };
  const copied = copySections(src, fileName, keys);
  return { edits: deleted.edits, lines: copied.lines, text: copied.text };
}

export function deleteSections(src, fileName, keys) {
  const { lines, headings } = parse(src, fileName);
  const checked = checkSections(headings, keys);
  if (checked.error) return { edits: [], error: checked.error };
  const ranges = topLevelRanges(headings, checked.picked, lines.length);
  const start = ranges[0].start;
  const end = ranges[ranges.length - 1].end;
  const staying = unitsBetween(lines, start, end, ranges.flatMap(range => [range.start, range.end])).filter(unit => !insideAny(unit.start, ranges));
  const keptBlocks = staying.map(unit => lines.slice(unit.start, unit.end));
  let edit = rewriteRegion(lines, headings, start, end, keptBlocks);
  if (keptBlocks.length === 0 && end === lines.length) {
    let trimmedStart = start;
    while (trimmedStart > 0 && isBlankLine(lines[trimmedStart - 1])) trimmedStart--;
    edit = { start: trimmedStart, end, lines: [] };
  }
  return { edits: [edit] };
}

export function pasteSections(src, fileName, pastedLines, targetKey = null) {
  const { lines, headings } = parse(src, fileName);
  const pasted = trimTrailingBlank([...pastedLines]);
  if (pasted.length === 0) return { edits: [] };
  if (targetKey === null || targetKey === undefined) {
    const start = lines.length;
    const gap = lines.length > 0 && !isBlankLine(lines[lines.length - 1]) ? Array(sectionGap(lines, headings)).fill('') : [];
    return { edits: [{ start, end: start, lines: [...gap, ...pasted] }] };
  }
  const checked = checkSections(headings, [targetKey]);
  if (checked.error) return { edits: [], error: checked.error };
  const target = sectionRange(headings, Number(targetKey), lines.length);
  return { edits: [rewriteRegion(lines, headings, target.start, target.end, [lines.slice(target.start, target.end), pasted])] };
}
