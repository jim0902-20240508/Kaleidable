import GLOBAL_CSV from './settings.csv';
import { SETTING_FIELDS, mergeValue, mergeValues, parseDeclarations, parseSettings, settingValues } from './csv.js';
import { applyHierarchyStyles } from '../ui/hierarchy.js';
import { applyButtonDisplay } from '../ui/icons.js';
import { configureScroll } from '../list/scroll.js';
import { configureTree } from '../list/tree.js';
import { getTooltipConfig, setTooltipCssVars, setTooltipOptions } from '../overlay/tooltip.js';
import { t } from './locales.js';

const documentRoot = () => (typeof document !== 'undefined' ? document.documentElement : null);
const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;
const BOOLEAN_PATTERN = /^(true|false)$/i;
const isBlank = value => String(value ?? '').trim() === '';
const ANNOTATION_FIELDS = SETTING_FIELDS.filter(field => field !== 'value');

export const TOOLTIP_SECTION = '樣式/控制項/提示框';
export const GLOBAL_SETTINGS = parseSettings(GLOBAL_CSV);

export const isPathInSection = (path, section) => !section || path === section || path.startsWith(`${section}/`);

export function convertConstant(value, type) {
  const text = String(value ?? '').trim();
  if (type === 'toggle') return text === '1' || text.toLowerCase() === 'true';
  if (type === 'number' || (!type && NUMBER_PATTERN.test(text))) return Number(text);
  if (!type && BOOLEAN_PATTERN.test(text)) return text.toLowerCase() === 'true';
  return text;
}

export function mergeSettings(...tables) {
  const merged = new Map();
  for (const row of tables.flat()) {
    const base = merged.get(row.path);
    if (!base) {
      merged.set(row.path, { ...row });
      continue;
    }
    const next = { ...base, value: mergeValue(base.value, row.value) };
    ANNOTATION_FIELDS.forEach((field) => { if (row[field]) next[field] = row[field]; });
    merged.set(row.path, next);
  }
  return [...merged.values()];
}

const readSettings = input => (Array.isArray(input) ? input : input ? parseSettings(input) : []);

const isCssName = name => name.startsWith('--');

function assignDeclared(key, declarations, constants, cssVars) {
  for (const [name, value] of declarations) {
    if (!isCssName(name)) constants[name] = convertConstant(value, key.type);
    else if (!isBlank(value)) cssVars[name] = `${value}${key.unit || ''}`;
  }
}

export function compileDefaults(rows) {
  const keys = {};
  const constants = {};
  const cssVars = {};
  for (const row of rows) {
    const declarations = parseDeclarations(row.value);
    if (declarations.length === 0) continue;
    const key = { names: declarations.map(([name]) => name), unit: row.unit || undefined, type: row.type || undefined };
    keys[row.path] = key;
    assignDeclared(key, declarations, constants, cssVars);
  }
  const declarations = Object.entries(cssVars).map(([name, value]) => `${name}:${value}`).join(';');
  return { declarations, constants, keys, cssVars };
}

export function resolveUserConfig({ constants: defaults, keys }, userValues) {
  const constants = { ...defaults };
  const cssVars = {};
  for (const [path, value] of Object.entries(userValues || {})) {
    const key = keys[path];
    if (!key) continue;
    const known = parseDeclarations(value).filter(([name, declared]) => key.names.includes(name) && !isBlank(declared));
    assignDeclared(key, known, constants, cssVars);
  }
  return { constants, cssVars };
}

export const compiledCss = (selector, declarations) => `${selector}{${declarations}}`;

export function mountCompiledStyle(selector, declarations) {
  const style = document.createElement('style');
  style.textContent = compiledCss(selector, declarations);
  document.head.appendChild(style);
  return style;
}

export function applyCssVars(root, cssVars, previousNames = []) {
  previousNames.filter(name => !(name in cssVars)).forEach(name => root.style.removeProperty(name));
  Object.entries(cssVars).forEach(([name, value]) => root.style.setProperty(name, value));
  return Object.keys(cssVars);
}

function sectionCssVars({ keys, cssVars }, section) {
  const names = new Set(Object.entries(keys).filter(([path]) => isPathInSection(path, section)).flatMap(([, key]) => key.names));
  return Object.fromEntries(Object.entries(cssVars).filter(([name]) => names.has(name)));
}

const globalDefaults = compileDefaults(GLOBAL_SETTINGS);
let current = globalDefaults;
let tooltipConfigured = false;

function useConfig(config) {
  current = config;
  tooltipConfigured = true;
  setTooltipOptions(config.constants);
  setTooltipCssVars(sectionCssVars(config, TOOLTIP_SECTION));
}

export function applyGlobalConfigToCssVars(target) {
  const targetElement = target || documentRoot();
  if (targetElement) applyCssVars(targetElement, globalDefaults.cssVars);
}

export function applyTooltipConfig(target) {
  if (!tooltipConfigured) useConfig(current);
  const targetElement = target || documentRoot();
  if (targetElement) applyCssVars(targetElement, sectionCssVars(current, TOOLTIP_SECTION));
  return getTooltipConfig();
}

export function settingKeys(defaultSettings = '') {
  return compileDefaults(mergeSettings(GLOBAL_SETTINGS, readSettings(defaultSettings))).keys;
}

export function applySettings({ defaultSettings = '', userValues = {}, target } = {}) {
  const defaultRows = mergeSettings(GLOBAL_SETTINGS, readSettings(defaultSettings));
  const defaults = compileDefaults(defaultRows);
  const { constants, cssVars } = resolveUserConfig(defaults, userValues);
  const config = { keys: defaults.keys, constants, cssVars: { ...defaults.cssVars, ...cssVars } };
  const targetElement = target || documentRoot();
  if (targetElement) {
    applyCssVars(targetElement, config.cssVars);
    applyHierarchyStyles();
    applyButtonDisplay(constants.buttonDisplay, targetElement, constants.menuButtonDisplay);
  }
  useConfig(config);
  configureTree({ iconTheme: constants.iconTheme, workspaceCounts: constants.workspaceCounts, newFileName: constants.newFileName, newFileColumn: constants.newFileColumn });
  configureScroll(constants);
  return { constants, values: mergeValues(settingValues(defaultRows), userValues) };
}

export function countKnownSettings(values, keys, openSections = []) {
  const isOpen = path => openSections.some(section => path.startsWith(`${section}/`));
  return Object.keys(values || {}).filter(path => path in keys || isOpen(path)).length;
}

const KINDS = ['settings', 'locales', 'hotkeys'];

function summaryPart(kind, items) {
  const label = t(`config.kind_${kind}`);
  const loaded = items.filter(item => item.ok);
  if (loaded.length === 0) return t('config.summary_builtin', { kind: label });
  return t('config.summary_part', { kind: label, count: loaded.length });
}

function kindStatus(kind, items, known) {
  const loaded = items.filter(item => item.ok).length;
  const base = loaded === 0 ? t('config.builtin') : t('config.count', { count: loaded });
  if (kind !== 'settings' || loaded === 0) return { ok: true, text: base };
  return known > 0
    ? { ok: true, text: t('config.detail', { count: base, detail: t('config.applied_keys', { count: known }) }) }
    : { ok: false, text: t('config.detail', { count: base, detail: t('config.no_known') }) };
}

export function describeSources(report, values, keys, openSections = [], extraKinds = []) {
  const known = countKnownSettings(values, keys, openSections);
  const failed = report.filter(item => !item.ok).length;
  const itemsOf = kind => report.filter(item => item.kind === kind);
  const kinds = Object.fromEntries([...KINDS, ...extraKinds].map(kind => [kind, kindStatus(kind, itemsOf(kind), known)]));
  const files = Object.fromEntries(report.map(({ kind, index, path, ok, error }) => [`${kind}:${index}`, { path, ok, error }]));
  const baseParts = t('config.summary', Object.fromEntries(KINDS.map(kind => [kind, summaryPart(kind, itemsOf(kind))])));
  const parts = extraKinds.reduce((summary, kind) => t('config.summary_extra', { summary, part: summaryPart(kind, itemsOf(kind)) }), baseParts);
  const failedText = t('config.failed_count', { count: failed });
  const headline = failed > 0 ? failedText : kinds.settings.ok ? t('config.reloaded') : t('config.reloaded_no_known');
  return {
    ok: failed === 0 && kinds.settings.ok,
    summary: failed > 0 ? t('config.summary_failed', { summary: parts, failed: failedText }) : parts,
    headline,
    kinds,
    files
  };
}
