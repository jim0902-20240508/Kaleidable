import { loadPageConfig } from '@global/sources/page.js';
import { readSource } from '@global/sources/sources.js';
import { ruleTables } from '@global/config/csv.js';
import * as PROJECT_STRINGS from '../generated/locales.js';
import { HOTKEYS } from '../generated/hotkeys.js';
import { parseTypeChecks } from '../schema/type-rules.js';
import { parseCalendarFormats } from '../views/calendar-formats.js';

const DEFAULT_PATH = '/config/settings.csv';
const DEFAULT_FORMATS_PATH = '/config/formats.csv';
const DEFAULT_TABLES_PATH = '/config/tables.csv';
const DEFAULT_REPLACEMENTS_PATH = '/config/replacements.csv';
const DEFAULT_CONVERSIONS_PATH = '/config/conversions.csv';
const DEFAULT_MARKUPS_PATH = '/config/markups.csv';
const DEFAULT_TYPE_CHECKS_PATH = '/config/type-checks.csv';
const DEFAULT_CALENDAR_FORMATS_PATH = '/config/calendar-formats.csv';

function editableFile(entries, report, kind) {
  const index = (entries || []).findIndex(entry => entry.enabled && entry.path);
  const loaded = report.some(item => item.kind === kind && item.index === index && item.ok);
  return loaded ? entries[index].path : '';
}

function loadedFiles(entries, report, kind) {
  return (entries || [])
    .filter((entry, index) => entry.enabled && entry.path && report.some(item => item.kind === kind && item.index === index && item.ok))
    .map(entry => entry.path);
}

export async function loadConfig() {
  const [defaultSettings, defaultFormats, defaultTables, defaultReplacements, defaultConversions, defaultMarkups, defaultTypeChecks, defaultCalendarFormats] = await Promise.all([DEFAULT_PATH, DEFAULT_FORMATS_PATH, DEFAULT_TABLES_PATH, DEFAULT_REPLACEMENTS_PATH, DEFAULT_CONVERSIONS_PATH, DEFAULT_MARKUPS_PATH, DEFAULT_TYPE_CHECKS_PATH, DEFAULT_CALENDAR_FORMATS_PATH].map(readSource));
  const { constants, rules, lists, report } = await loadPageConfig({
    defaultSettings,
    ruleKinds: {
      formats: { parse: ruleTables.formats, builtin: defaultFormats },
      tables: { parse: ruleTables.tables, builtin: defaultTables },
      replacements: { parse: ruleTables.replacements, builtin: defaultReplacements },
      conversions: { parse: ruleTables.conversions, builtin: defaultConversions },
      markups: { parse: ruleTables.markups, builtin: defaultMarkups },
      type_checks: { parse: parseTypeChecks, builtin: defaultTypeChecks },
      calendar_formats: { parse: parseCalendarFormats, builtin: defaultCalendarFormats }
    },
    strings: PROJECT_STRINGS,
    hotkeys: HOTKEYS
  });
  const replacementsFiles = loadedFiles(lists.replacements, report, 'replacements');
  const [settingsFile = ''] = loadedFiles(lists.settings, report, 'settings');
  return { constants: { ...constants, settingsFile, replacements: rules.replacements, replacementsFiles, conversions: rules.conversions, markups: rules.markups, typeChecks: rules.type_checks, calendarFormats: rules.calendar_formats, formats: rules.formats, formatsFile: editableFile(lists.formats, report, 'formats'), formatsFiles: loadedFiles(lists.formats, report, 'formats'), tables: rules.tables, tablesFile: editableFile(lists.tables, report, 'tables'), tablesFiles: loadedFiles(lists.tables, report, 'tables') } };
}
