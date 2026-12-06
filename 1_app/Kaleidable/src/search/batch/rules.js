import { unusedCharacter } from '../search.js';

const ESCAPED_CHARACTERS = { n: '\n', t: '\t', r: '\r', '\\': '\\' };

const unescapeText = text => text.replace(/\\([ntr\\])/g, (_, character) => ESCAPED_CHARACTERS[character]);

function ruleError(rule) {
  if (rule.type !== 'regex' || !rule.search) return '';
  try {
    RegExp(rule.search, 'gm');
    return '';
  } catch (error) {
    return error.message;
  }
}

function textChanges(text, { search, replace }) {
  const changes = [];
  for (let from = text.indexOf(search); from >= 0; from = text.indexOf(search, from + search.length)) {
    changes.push({ from, to: from + search.length, insert: replace });
  }
  return changes;
}

function regexChanges(text, { search, replace }) {
  const pattern = new RegExp(search, 'gm');
  const found = [...text.matchAll(pattern)];
  if (found.length === 0) return found;
  const replacement = unescapeText(replace);
  const separator = unusedCharacter(text + replacement);
  const inserts = text.replace(pattern, `${separator}${replacement}${separator}`).split(separator).filter((_, index) => index % 2 === 1);
  return found.map((match, index) => ({ from: match.index, to: match.index + match[0].length, insert: inserts[index] }));
}

export function ruleChanges(text, rule) {
  if (rule.enabled === false || !rule.search || ruleError(rule)) return [];
  return rule.type === 'regex' ? regexChanges(text, rule) : textChanges(text, rule);
}

function applyChanges(text, changes) {
  let last = 0;
  const parts = changes.map(({ from, to, insert }) => {
    const part = text.slice(last, from) + insert;
    last = to;
    return part;
  });
  return parts.join('') + text.slice(last);
}

export function runRules(text, rules) {
  return rules.reduce(({ value, count }, rule) => {
    const changes = ruleChanges(value, rule);
    return { value: applyChanges(value, changes), count: count + changes.length };
  }, { value: String(text ?? ''), count: 0 });
}

function ruleRanges(value, rules) {
  const found = rules.flatMap(rule => ruleChanges(value, rule)).filter(({ from, to }) => to > from).sort((a, b) => a.from - b.from || b.to - a.to);
  return found.reduce((ranges, { from, to }) => {
    const last = ranges.at(-1);
    if (last && from < last.to) last.to = Math.max(last.to, to);
    else ranges.push({ from, to });
    return ranges;
  }, []);
}

function ruleSegments(value, rules) {
  const parts = [];
  let last = 0;
  ruleRanges(value, rules).forEach(({ from, to }) => {
    if (from > last) parts.push({ text: value.slice(last, from), match: false });
    parts.push({ text: value.slice(from, to), match: true });
    last = to;
  });
  if (last < value.length) parts.push({ text: value.slice(last), match: false });
  return parts;
}

export function ruleMatcher(rules) {
  return {
    invalid: false,
    matches: value => ruleRanges(String(value ?? ''), rules),
    segments: value => ruleSegments(String(value ?? ''), rules),
  };
}

export const regexCheck = {
  error: ruleError,
  findInvalid: rules => rules.filter(rule => rule.enabled !== false && ruleError(rule)),
};

export const profileId = rule => [rule.category, rule.profile].filter(Boolean).join('/');

export function groupProfiles(rules) {
  const profiles = new Map();
  rules.forEach((rule) => {
    const id = profileId(rule);
    if (!profiles.has(id)) profiles.set(id, { id, source: rule.source, rules: [] });
    const profile = profiles.get(id);
    if (profile.source === rule.source) profile.rules.push(rule);
  });
  return [...profiles.values()].map(profile => ({ ...profile, hotkey: profile.rules.find(rule => rule.hotkey)?.hotkey ?? '' }));
}
