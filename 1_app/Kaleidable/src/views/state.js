import { signal } from '@preact/signals';
import { pathsCaseSensitive } from '@global/workspace/path-rule.js';
import { fileTitle, tableSettings } from '../filter/settings.js';
import { saveViewColumn, saveViewName, tableRules, tablesFile, updateFileRow } from '../filter/tables.js';
import { activePath } from '../tabs/active.js';
import { isViewId } from './registry.js';

const STORAGE_PREFIX = 'kaleidable_views:';
const NO_VIEWS = '-';
const EMPTY_STATE = { open: [], active: '', columns: {}, names: {}, calendarFormat: '' };

const revision = signal(0);

const ruleOptions = () => ({ ignoreCase: !pathsCaseSensitive() });

function readViewState(path) {
  try {
    return { ...EMPTY_STATE, ...JSON.parse(localStorage.getItem(STORAGE_PREFIX + path) || '{}') };
  } catch {
    return EMPTY_STATE;
  }
}

function writeViewState(path, patch) {
  localStorage.setItem(STORAGE_PREFIX + path, JSON.stringify({ ...readViewState(path), ...patch }));
  revision.value = revision.peek() + 1;
}

export function viewsOf(path = activePath.value) {
  revision.value;
  const stored = readViewState(path);
  const fromFile = tablesFile.value ? tableSettings.views(tableRules.value, path, ruleOptions()) : null;
  const open = [...new Set(fromFile?.open ?? stored.open)].filter(isViewId);
  return {
    open,
    active: open.includes(stored.active) ? stored.active : '',
    columns: { ...stored.columns, ...fromFile?.columns },
    names: fromFile ? fromFile.names : stored.names,
    calendarFormat: fromFile?.calendarFormat ?? stored.calendarFormat,
  };
}

export const activeViewOf = path => viewsOf(path).active;

function saveOpen(path, open) {
  if (tablesFile.value) updateFileRow(fileTitle(path), { views: open.length > 0 ? open : [NO_VIEWS] }, ruleOptions());
}

export function setActiveView(id, path = activePath.peek()) {
  const { open } = viewsOf(path);
  const next = !id || open.includes(id) ? open : [...open, id];
  writeViewState(path, { open: next, active: id });
  if (next !== open) saveOpen(path, next);
}

export function removeView(id, path = activePath.peek()) {
  const { open, active } = viewsOf(path);
  const next = open.filter(item => item !== id);
  writeViewState(path, { open: next, active: active === id ? '' : active });
  saveOpen(path, next);
}

export function setViewName(id, text, path = activePath.peek()) {
  const name = text.trim();
  const { [id]: previous, ...others } = readViewState(path).names;
  writeViewState(path, { names: name ? { ...others, [id]: name } : others });
  if (tablesFile.value) saveViewName(fileTitle(path), id, name || null, ruleOptions());
}

export function setCalendarFormat(name, path = activePath.peek()) {
  writeViewState(path, { calendarFormat: name });
  if (tablesFile.value) updateFileRow(fileTitle(path), { calendarFormat: name }, ruleOptions());
}

export function setViewColumn(id, name, path = activePath.peek()) {
  writeViewState(path, { columns: { ...readViewState(path).columns, [id]: name } });
  if (tablesFile.value) saveViewColumn(fileTitle(path), id, name, ruleOptions());
}
