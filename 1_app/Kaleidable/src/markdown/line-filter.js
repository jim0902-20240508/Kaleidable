import { CURRENT_CELL, formatCondition, joinRuleList, parseCondition, splitRuleList } from '../filter/rule-text.js';
import { matchesCondition } from '../table/rows.js';

export const SECTION_FIELD = 'section';

const SECTION_COLUMN = 0;
const LINE_COLUMN = 1;
const MATCH_COLUMNS = [{ type: 'text' }, { type: 'text' }];
const DISABLED_MARK = '#';
const HEADING = /^ {0,3}(#{1,9})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^[ \t]*(?:> ?)*[ \t]*(`{3,}|~{3,})/;
const MATH_FENCE = /^[ \t]*\$\$/;
const TABLE_LINE = /^[ \t]*\|/;
const HTML_TABLE_START = /^[ \t]*<table\b/i;
const HTML_TABLE_END = /<\/table>/i;
const FRONTMATTER = /^---[ \t]*$/;

const closingIndex = (lines, from, closes) => {
  for (let index = from; index < lines.length; index++) if (closes(lines[index])) return index;
  return lines.length - 1;
};

function blockEnd(lines, index) {
  const line = lines[index];
  if (index === 0 && FRONTMATTER.test(line)) {
    const end = lines.findIndex((next, at) => at > 0 && FRONTMATTER.test(next));
    return end > 0 ? end : index;
  }
  const fence = FENCE.exec(line)?.[1];
  if (fence) return closingIndex(lines, index + 1, next => FENCE.exec(next)?.[1].startsWith(fence));
  if (MATH_FENCE.test(line)) {
    return line.trim().length > 2 && line.trim().endsWith('$$') ? index : closingIndex(lines, index + 1, next => next.includes('$$'));
  }
  if (HTML_TABLE_START.test(line)) return closingIndex(lines, index, next => HTML_TABLE_END.test(next));
  if (!TABLE_LINE.test(line)) return index;
  let end = index;
  while (end + 1 < lines.length && TABLE_LINE.test(lines[end + 1])) end++;
  return end;
}

export function analyzeLines(text) {
  const lines = String(text).split('\n');
  const units = [];
  const stack = [];
  for (let index = 0; index < lines.length;) {
    const end = blockEnd(lines, index);
    const heading = end === index ? HEADING.exec(lines[index]) : null;
    if (heading) {
      while (stack.length > 0 && stack.at(-1).level >= heading[1].length) stack.pop();
    }
    const ancestors = stack.map(item => item.index);
    if (heading) stack.push({ level: heading[1].length, title: (heading[2] ?? '').trim(), index });
    units.push({ from: index, to: end, level: heading ? heading[1].length : 0, title: heading ? stack.at(-1).title : '', section: stack.map(item => item.title).join('/'), ancestors });
    index = end + 1;
  }
  return { lines, units };
}

export function parseLineRule(text, preferred = []) {
  const rule = parseCondition(text, [SECTION_FIELD], preferred, { implicitColumn: true });
  return rule && rule.terms.every(term => term.column === SECTION_COLUMN || term.column === CURRENT_CELL) ? rule : null;
}

export function formatLineRule(rule) {
  const terms = (rule.terms ?? []).map(term => (term.column === CURRENT_CELL ? { ...term, column: LINE_COLUMN } : term));
  return formatCondition(terms, [SECTION_FIELD, '']).replace(/(^| (?:AND|OR) ) /g, '$1');
}

export function parseLineRules(text) {
  const rules = [];
  const unmatched = [];
  splitRuleList(text).forEach((item) => {
    const disabled = item.startsWith(DISABLED_MARK);
    const rule = parseLineRule(disabled ? item.slice(DISABLED_MARK.length).trim() : item);
    if (rule) rules.push({ ...rule, enabled: !disabled });
    else unmatched.push(item);
  });
  return { rules, unmatched };
}

export const formatLineRules = (rules, unmatched = []) => joinRuleList([...rules
  .filter(rule => rule.terms?.length > 0)
  .map(rule => (rule.enabled === false ? `${DISABLED_MARK} ${formatLineRule(rule)}` : formatLineRule(rule))), ...unmatched]);

export const activeLineRules = rules => rules.filter(rule => rule.enabled !== false && rule.terms?.length > 0);

const matchable = rule => rule.terms.map(term => (term.column === CURRENT_CELL ? { ...term, column: LINE_COLUMN } : term));

export function hiddenLineRanges(text, rules) {
  const active = activeLineRules(rules).map(matchable);
  if (active.length === 0) return [];
  const { lines, units } = analyzeLines(text);
  const matches = (unit, line) => active.every(terms => matchesCondition({ cells: [unit.section, line] }, terms, MATCH_COLUMNS));
  const shown = new Set();
  units.forEach((unit) => {
    if (!lines.slice(unit.from, unit.to + 1).some(line => matches(unit, line))) return;
    for (let index = unit.from; index <= unit.to; index++) shown.add(index);
    unit.ancestors.forEach(index => shown.add(index));
  });
  const ranges = [];
  lines.forEach((_, index) => {
    if (shown.has(index)) return;
    const last = ranges.at(-1);
    if (last && last[1] === index) last[1] = index + 1;
    else ranges.push([index + 1, index + 1]);
  });
  return ranges;
}

export const hasSections = text => analyzeLines(text).units.some(unit => unit.level > 0);

const isBlank = line => line.trim() === '';

function trimmedLength(lines) {
  let length = lines.length;
  while (length > 0 && isBlank(lines[length - 1])) length--;
  return length;
}

export function sortSections(text, direction) {
  const { lines, units } = analyzeLines(text);
  const starts = units.filter(unit => unit.level > 0);
  if (starts.length === 0) return text;
  const contentEnd = trimmedLength(lines);
  const root = { level: 0, children: [] };
  const open = [root];
  const sections = starts.map((unit, position) => {
    const own = lines.slice(unit.from, Math.min(starts[position + 1]?.from ?? contentEnd, contentEnd));
    const length = trimmedLength(own);
    const section = { level: unit.level, title: unit.title, body: own.slice(0, length), gap: own.slice(length), children: [] };
    while (open.at(-1).level >= section.level) open.pop();
    open.at(-1).children.push(section);
    open.push(section);
    return section;
  });
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sign = direction === 'desc' ? -1 : 1;
  const ordered = list => [...list]
    .sort((a, b) => sign * collator.compare(a.title, b.title))
    .flatMap(section => [section, ...ordered(section.children)]);
  const body = ordered(root.children).flatMap((section, position) => [...section.body, ...sections[position].gap]);
  return [...lines.slice(0, starts[0].from), ...body, ...lines.slice(contentEnd)].join('\n');
}
