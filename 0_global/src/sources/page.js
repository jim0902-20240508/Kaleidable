import { html } from '../ui/preact.js';
import { AUTO_LANGUAGE, addStrings, chooseLanguage, t } from '../config/locales.js';
import { addHotkeys } from '../config/hotkeys.js';
import { ConfigPanel, configPanelCss, createConfigPanelState } from './panel.js';
import { applySettings, describeSources, settingKeys } from '../config/settings.js';
import { SOURCE_KINDS, WORKSPACES_KIND, applySourceTables, loadSources, normalizeLists } from './sources.js';
import { workspaceApi } from '../files/api.js';

const LISTS_KEY = 'config_lists';
const LANGUAGE_KEY = 'config_language';
const READ_TEXT_URL = '/api/read-text';
const CONFIG_READ_URL = '/api/config/lists';
const CONFIG_SAVE_URL = '/api/config/lists/save';

const state = createConfigPanelState();
const systemLanguage = () => globalThis.navigator?.language || '';

async function postJson(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.detail || `HTTP ${response.status}`);
  return data;
}

export const configFileApi = {
  read: () => postJson(CONFIG_READ_URL, {}),
  save: config => postJson(CONFIG_SAVE_URL, config)
};

function orderedLists(lists, workspaces) {
  const shared = Object.fromEntries(SOURCE_KINDS.map(kind => [kind, lists?.[kind] ?? []]));
  const others = Object.fromEntries(Object.entries(lists || {}).filter(([kind]) => !SOURCE_KINDS.includes(kind) && kind !== WORKSPACES_KIND));
  return Array.isArray(workspaces) ? { ...shared, [WORKSPACES_KIND]: workspaces, ...others } : { ...shared, ...others };
}

const fileBody = ({ language, lists, workspaces, pinnedTabs }) => ({ language, lists: orderedLists(lists, workspaces), ...(Array.isArray(pinnedTabs) ? { pinnedTabs } : {}) });

function readLocalConfig(storage) {
  let lists;
  try {
    lists = normalizeLists(JSON.parse(storage.getItem(LISTS_KEY) || 'null'));
  } catch {
    lists = normalizeLists();
  }
  return { lists, language: storage.getItem(LANGUAGE_KEY) || AUTO_LANGUAGE };
}

function writeLocalConfig(storage, { lists, language }) {
  storage.setItem(LISTS_KEY, JSON.stringify(lists));
  storage.setItem(LANGUAGE_KEY, language);
}

let fileWritable = true;
let pendingSave = Promise.resolve({ ok: true });

const isEmptyConfig = ({ lists, language }) => language === AUTO_LANGUAGE && Object.values(lists).every(entries => entries.length === 0);
const isInvalidFile = error => String(error?.message || '').startsWith('invalid_file');

export async function loadStoredConfig(api = configFileApi, storage = localStorage) {
  const local = readLocalConfig(storage);
  const fromLocal = { lists: local.lists, language: local.language };
  let file;
  try {
    file = await api.read();
  } catch (error) {
    fileWritable = !isInvalidFile(error);
    return fileWritable ? fromLocal : { ...fromLocal, fileError: error.message };
  }
  fileWritable = true;
  const workspaces = Array.isArray(file.lists?.workspaces) ? file.lists.workspaces : null;
  const pinnedTabs = Array.isArray(file.pinnedTabs) ? file.pinnedTabs : null;
  const fromFile = file.exists ? { lists: normalizeLists(file.lists), language: file.language || AUTO_LANGUAGE } : null;
  if (fromFile && !(isEmptyConfig(fromFile) && !isEmptyConfig(fromLocal))) {
    writeLocalConfig(storage, fromFile);
    return { ...fromFile, workspaces, pinnedTabs };
  }
  if (isEmptyConfig(fromLocal)) return { ...(fromFile || fromLocal), workspaces, pinnedTabs };
  const saved = await api.save(fileBody(fromLocal)).then(() => null, error => error.message);
  return { ...fromLocal, workspaces, pinnedTabs, ...(saved ? { saveError: saved } : {}) };
}

export function saveStoredConfig(config, api = configFileApi, storage = localStorage) {
  writeLocalConfig(storage, config);
  if (!fileWritable) return Promise.resolve({ ok: false, error: 'invalid_file' });
  pendingSave = pendingSave.then(() => api.save(fileBody(config))).then(() => ({ ok: true }), error => ({ ok: false, error: error.message }));
  return pendingSave;
}

function showStorageProblem(text) {
  state.status.value = { ...state.status.value, ok: false, headline: text };
}

function reportSave(result) {
  if (result.ok || result.error === 'invalid_file') return true;
  showStorageProblem(t('config.lists_save_failed', { error: result.error }));
  return false;
}

let resolveFileConfig;
const fileConfigLoaded = new Promise((resolve) => { resolveFileConfig = resolve; });
const fileExtras = { workspaces: undefined, pinnedTabs: undefined };

const currentConfig = () => ({ lists: state.lists.value, language: state.languageChoice.value, ...fileExtras });

async function saveExtra(key, value) {
  fileExtras[key] = value;
  try {
    return reportSave(await saveStoredConfig(currentConfig()));
  } catch (error) {
    return reportSave({ ok: false, error: error.message });
  }
}

const fileStore = key => ({
  load: () => fileConfigLoaded.then(stored => stored?.[key]),
  save: value => saveExtra(key, value)
});

export const fileStores = {
  workspaces: fileStore('workspaces'),
  pinnedTabs: fileStore('pinnedTabs')
};

export async function readTextFromApi(path) {
  let response;
  try {
    response = await fetch(READ_TEXT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
  } catch {
    throw new Error(t('config.read_failed', { path }));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || t('config.read_failed', { path }));
  return String(data.text ?? '');
}

const builtinRules = ({ parse, builtin = '' }) => (builtin ? parse(builtin).map(row => ({ ...row, source: '' })) : []);

export async function loadPageConfig({ defaultSettings = '', ruleKinds = {}, strings, hotkeys, openSections = [] } = {}) {
  if (strings) addStrings(strings);
  if (hotkeys) addHotkeys(hotkeys);
  let stored;
  try {
    stored = await loadStoredConfig();
  } finally {
    fileExtras.workspaces = stored?.workspaces ?? undefined;
    fileExtras.pinnedTabs = stored?.pinnedTabs ?? undefined;
    resolveFileConfig(stored);
  }
  const extraKinds = Object.keys(ruleKinds);
  state.kinds.value = [...SOURCE_KINDS, ...extraKinds];
  state.lists.value = normalizeLists(stored.lists, state.kinds.value);
  state.languageChoice.value = stored.language;
  const parsers = Object.fromEntries(Object.entries(ruleKinds).map(([kind, { parse }]) => [kind, parse]));
  const { settingsConfig, rules, tables, report } = await loadSources(state.lists.value, readTextFromApi, parsers);
  applySourceTables(tables);
  chooseLanguage(state.languageChoice.value, systemLanguage());
  const { constants, values } = applySettings({ defaultSettings, userValues: settingsConfig });
  state.status.value = describeSources(report, settingsConfig, settingKeys(defaultSettings), openSections, extraKinds);
  if (stored.fileError) showStorageProblem(t('config.lists_file_invalid', { error: stored.fileError }));
  if (stored.saveError) showStorageProblem(t('config.lists_save_failed', { error: stored.saveError }));
  return { constants, values, lists: state.lists.value, report, rules: Object.fromEntries(extraKinds.map(kind => [kind, rules[kind] ?? builtinRules(ruleKinds[kind])])) };
}

async function changeLanguage(choice) {
  if (reportSave(await saveStoredConfig({ ...currentConfig(), language: choice }))) location.reload();
}

const saveLists = async (lists) => reportSave(await saveStoredConfig({ ...currentConfig(), lists }));

async function reloadPage() {
  await pendingSave;
  location.reload();
}

export function ConfigPage({ children }) {
  return html`
    <style>${configPanelCss}</style>
    <${ConfigPanel} state=${state} onLanguageChange=${changeLanguage} onListsChange=${saveLists} onReload=${reloadPage} listFolder=${workspaceApi.list}>${children}<//>
  `;
}
