import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { setDeclaration } from '@global/config/csv.js';
import { api } from '../environment/api.js';
import { showCopyToast } from '../environment/dom.js';
import { initConversions } from '../convert/rules.js';
import { initMarkups } from '../edit/markup-hotkeys.js';
import { initFormats } from '../cell-format/formats.js';
import { initTables } from '../filter/tables.js';
import { initReplacements } from '../search/batch/profiles.js';
import { parseMacros } from '../markdown/math-source.js';
import { initTypeChecks } from '../schema/check.js';
import { initCalendarFormats } from '../views/calendar-formats.js';

const MIN_SCALE = 50;
const MAX_SCALE = 200;
const SETTING_PATHS = {
  showReplaceWindow: '功能/文件',
  customBullets: '功能/文件/Markdown',
};

export const savedSettings = signal({ showReplaceWindow: true, customBullets: false });
let settingsFile = '';
let lastSave = Promise.resolve();

export function withSetting({ columns, rows }, path, name, value) {
  const pathColumn = columns.findIndex(column => column.name === 'path');
  const valueColumn = columns.findIndex(column => column.name === 'value');
  if (pathColumn < 0 || valueColumn < 0) throw new Error(t('replace.setting_columns'));
  const index = rows.findIndex(cells => cells[pathColumn]?.trim() === path);
  const base = index >= 0 ? rows[index] : columns.map((_, column) => (column === pathColumn ? path : ''));
  const updated = base.map((cell, column) => (column === valueColumn ? setDeclaration(cell, name, value) : cell));
  return { columns, rows: index >= 0 ? rows.with(index, updated) : [...rows, updated] };
}

async function writeSetting(path, name, value) {
  if (!settingsFile) {
    showCopyToast(t('replace.setting_no_file'));
    return;
  }
  try {
    const { columns, rows, mtime } = await api.load(settingsFile);
    await api.save(settingsFile, withSetting({ columns, rows }, path, name, value), { expectedMtime: mtime });
  } catch (error) {
    showCopyToast(t('replace.setting_failed', { error: error.message }));
  }
}

export function toggleSetting(name) {
  const enabled = !savedSettings.value[name];
  savedSettings.value = { ...savedSettings.value, [name]: enabled };
  lastSave = lastSave.then(() => writeSetting(SETTING_PATHS[name], name, String(enabled)));
  return enabled;
}

const splitPresets = value => String(value ?? '').split(';').map(item => item.trim()).filter(Boolean);

const positiveInteger = value => Math.max(1, Math.floor(Number(value)) || 1);

const parseExtensions = (value) => String(value ?? '')
  .split(';')
  .map(item => item.trim().replace(/^\./, '').toLowerCase())
  .filter(Boolean);

export function applyConfig(constants) {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(constants.scale) || 100));

  window.APP_STATE = {
    ...window.APP_STATE,
    scale,
    sidebarWidths: { left: Number(constants.leftSidebarWidth) || null },
    tableContentMaxWidth: Number(constants.tableContentMaxWidth) || null,
    typeMenu: splitPresets(constants.typeMenu),
    viewMenu: splitPresets(constants.viewMenu),
    widthPresets: splitPresets(constants.widthPresets).map(Number).filter(width => width > 0),
    displayPresets: { duration: splitPresets(constants.displayPresetsDuration), date: splitPresets(constants.displayPresetsDate) },
    openExtensions: parseExtensions(constants.openExtensions),
    autoSave: constants.autoSave !== false,
    watchInterval: Math.max(0, Number(constants.watchInterval) || 0),
    tableMarks: { rowHover: constants.tableRowHover !== false, currentRow: constants.tableCurrentRow !== false, currentColumn: constants.tableCurrentColumn !== false },
    tagLevelColors: constants.tagLevelColors !== false,
    editableTooltip: constants.editableTooltip === true,
    calendar: {
      mode: constants.calendarMode,
      weekStart: Math.min(7, positiveInteger(constants.calendarWeekStart))
    },
    dry: { childLimit: positiveInteger(constants.dryChildLimit), allowed: splitPresets(constants.dryAllowed) },
    hoverExpandHideDelay: Math.max(0, Number(constants.hoverExpandHideDelay) || 0),
    jumpMarkDuration: Math.max(0, Number(constants.jumpMarkDuration) || 0),
    linkTitle: {
      onPaste: constants.linkTitleOnPaste !== false,
      onDrop: constants.linkTitleOnDrop !== false,
      keepSelection: constants.linkTitleKeepSelection === true,
      maxLength: Math.max(0, Math.floor(Number(constants.linkTitleMaxLength)) || 0),
      blacklist: splitPresets(constants.linkTitleBlacklist)
    },
    markdown: {
      lineNumbers: constants.showLineNumbers !== false,
      tabSize: positiveInteger(constants.markdownTabSize),
      newTable: { rows: positiveInteger(constants.newTableRows), columns: positiveInteger(constants.newTableColumns) },
      bullets: splitPresets(constants.customBulletMarks),
      numberScheme: constants.numberScheme,
      sortLocale: constants.sortLocale,
      calloutType: constants.calloutType,
      borderWidths: splitPresets(constants.tableBorderWidths),
      math: { macros: parseMacros(constants.mathMacros), arrayDisplayStyle: constants.mathArrayDisplayStyle !== false, cellDisplayStyle: constants.mathCellDisplayStyle !== false }
    }
  };
  savedSettings.value = { showReplaceWindow: constants.showReplaceWindow !== false, customBullets: constants.customBullets === true };
  settingsFile = constants.settingsFile;
  initReplacements(constants.replacements, constants.replacementsFiles[0], constants.replacementsFiles);
  initConversions(constants.conversions);
  initMarkups(constants.markups);
  initTypeChecks(constants.typeChecks);
  initCalendarFormats(constants.calendarFormats);
  initFormats(constants.formats, constants.formatsFile, constants.formatsFiles);
  initTables(constants.tables, constants.tablesFile, constants.tablesFiles);
  return { ...constants, scale };
}

export function applyScale(scaleVal) {
  const scale = scaleVal / 100;
  document.querySelectorAll('#document-content, #row-detail-root, .outline-sidebar .outline-panel').forEach((element) => {
    if (scale === 1) element.style.removeProperty('zoom');
    else element.style.zoom = String(scale);
  });
}
