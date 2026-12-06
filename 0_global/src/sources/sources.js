import { mergeValues, parseHotkeys, parseLocales, parseSettings, settingValues } from '../config/csv.js';
import { setCustomStrings } from '../config/locales.js';
import { setCustomHotkeys } from '../config/hotkeys.js';

export const SOURCE_KINDS = ['locales', 'settings', 'hotkeys'];
export const WORKSPACES_KIND = 'workspaces';

export const cleanPath = (text) => String(text || '').trim().replace(/^["']+|["']+$/g, '').trim().replace(/\\/g, '/');

export function splitPaths(input) {
  return String(input || '').split(/[;；]/).map(cleanPath).filter(Boolean);
}

export function entriesFromPaths(input) {
  return splitPaths(input).reverse().map(path => ({ path, enabled: true }));
}

const cleanEntry = (entry) => ({ ...entry, path: cleanPath(entry?.path), enabled: entry?.enabled !== false });

export function normalizeLists(stored, kinds = SOURCE_KINDS) {
  const lists = Array.isArray(stored) ? { settings: stored } : stored || {};
  const listKinds = [...new Set([...SOURCE_KINDS, ...kinds, ...Object.keys(lists).filter(kind => Array.isArray(lists[kind]))])].filter(kind => kind !== WORKSPACES_KIND);
  return Object.fromEntries(listKinds.map(kind => [kind, Array.isArray(lists[kind]) ? lists[kind].map(cleanEntry) : []]));
}

export function prioritySources(entries) {
  return entries.filter(entry => entry.enabled && (entry.path || entry.text !== undefined)).reverse();
}

export async function readSource(source) {
  if (typeof source !== 'string' || !source.trim()) return '';
  if (source.includes('\n')) return source;
  if (typeof fetch === 'undefined') return '';
  try {
    const response = await fetch(source);
    return response.ok ? await response.text() : '';
  } catch {
    return '';
  }
}

function valuesOrEmpty(text, label) {
  try {
    return settingValues(parseSettings(text, label));
  } catch {
    return {};
  }
}

export function configFromSources(sources) {
  return sources.reduce((merged, { path, text }) => mergeValues(merged, valuesOrEmpty(text, path)), {});
}

function mergeLocaleTables(tables) {
  if (tables.length === 0) return null;
  const strings = {};
  for (const table of tables) {
    Object.entries(table.STRINGS).forEach(([id, texts]) => { strings[id] = { ...strings[id], ...texts }; });
  }
  return { LANGUAGES: [...new Set(tables.flatMap(table => table.LANGUAGES))], STRINGS: strings };
}

const mergeHotkeyTables = (tables) => (tables.length === 0 ? null : Object.assign({}, ...tables));

const PARSERS = { settings: parseSettings, locales: parseLocales, hotkeys: parseHotkeys };
const errorText = (error) => error?.message || String(error);

async function loadKind(kind, parse, entries, readText, report) {
  const loaded = [];
  for (const entry of entries) {
    const item = { kind, index: entry.index, path: entry.path, ok: true };
    try {
      const text = entry.text !== undefined ? entry.text : await readText(entry.path);
      loaded.push({ path: entry.path, value: parse(text, entry.path) });
    } catch (error) {
      Object.assign(item, { ok: false, error: errorText(error) });
    }
    report.push(item);
  }
  return loaded;
}

const withSource = loaded => [...loaded].reverse().flatMap(({ path, value }) => value.map(row => ({ ...row, source: path })));

export async function loadSources(lists, readText, ruleKinds = {}) {
  const parsers = { ...PARSERS, ...ruleKinds };
  const normalized = normalizeLists(lists, Object.keys(parsers));
  const report = [];
  const loaded = {};
  for (const [kind, parse] of Object.entries(parsers)) {
    loaded[kind] = await loadKind(kind, parse, prioritySources(normalized[kind].map((entry, index) => ({ ...entry, index }))), readText, report);
  }
  return {
    settingsConfig: loaded.settings.reduce((merged, { value }) => mergeValues(merged, settingValues(value)), {}),
    rules: Object.fromEntries(Object.keys(ruleKinds).map(kind => [kind, loaded[kind].length > 0 ? withSource(loaded[kind]) : null])),
    tables: {
      locales: mergeLocaleTables(loaded.locales.map(({ value }) => value)),
      hotkeys: mergeHotkeyTables(loaded.hotkeys.map(({ value }) => value))
    },
    report
  };
}

export function applySourceTables(tables) {
  setCustomStrings(tables?.locales || null);
  setCustomHotkeys(tables?.hotkeys || null);
}
