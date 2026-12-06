import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHotkeys, parseLocales } from '../../src/config/csv.js';

const LOCALES_CSV = 'src/config/locales.csv';
const HOTKEYS_CSV = 'src/config/hotkeys.csv';
const LOCALES_JS = 'src/generated/locales.js';
const HOTKEYS_JS = 'src/generated/hotkeys.js';
const CHROME_LOCALES_DIR = 'dist/browser/_locales';
const BROWSER_MANIFEST = 'manifest-browser.json';
const CHROME_DESCRIPTION_LIMIT = 132;

const globalRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const projectRoot = resolve(process.argv[2] || globalRoot);
const targetName = process.argv[3] || '';
const isGlobal = projectRoot === globalRoot;
const report = [];
const warnings = [];

const readIfExists = (root, path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);

function writeModule(root, path, exports) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const lines = Object.entries(exports).map(([name, value]) => `export const ${name} = ${JSON.stringify(value, null, 2)};`);
  writeFileSync(file, `${lines.join('\n')}\n`);
}

function compileRoot(root, label) {
  const result = { languages: [], strings: {}, hotkeys: {} };
  const localesText = readIfExists(root, LOCALES_CSV);
  if (localesText !== null) {
    const { LANGUAGES, STRINGS } = parseLocales(localesText, `${label}/${LOCALES_CSV}`);
    writeModule(root, LOCALES_JS, { LANGUAGES, STRINGS });
    Object.assign(result, { languages: LANGUAGES, strings: STRINGS });
    report.push(`${label} 字串 ${Object.keys(STRINGS).length} 個`);
  }
  const hotkeysText = readIfExists(root, HOTKEYS_CSV);
  if (hotkeysText !== null) {
    const HOTKEYS = parseHotkeys(hotkeysText, `${label}/${HOTKEYS_CSV}`);
    writeModule(root, HOTKEYS_JS, { HOTKEYS });
    result.hotkeys = HOTKEYS;
    report.push(`${label} 快捷鍵 ${Object.keys(HOTKEYS).length} 個`);
  }
  return result;
}

function writeChromeLocales(languages, strings) {
  const outputDir = join(projectRoot, CHROME_LOCALES_DIR);
  rmSync(outputDir, { recursive: true, force: true });
  for (const language of languages) {
    const messages = Object.fromEntries(Object.entries(strings)
      .filter(([, texts]) => texts[language])
      .map(([id, texts]) => [id.replace('.', '_'), { message: texts[language].replaceAll('$', '$$$$') }]));
    const description = messages.manifest_description?.message || '';
    if (description.length > CHROME_DESCRIPTION_LIMIT) warnings.push(`${language} 的 manifest.description 有 ${description.length} 字元，超過 ${CHROME_DESCRIPTION_LIMIT}`);
    mkdirSync(join(outputDir, language.replace('-', '_')), { recursive: true });
    writeFileSync(join(outputDir, language.replace('-', '_'), 'messages.json'), JSON.stringify(messages, null, 2));
  }
}

function checkManifestHotkeys(hotkeys) {
  const manifestText = readIfExists(projectRoot, BROWSER_MANIFEST);
  if (manifestText === null) return;
  const normalize = text => text.replace(/\s+/g, '').toLowerCase();
  const known = new Set(Object.values(hotkeys).flat().map(normalize));
  for (const [command, { suggested_key: suggested }] of Object.entries(JSON.parse(manifestText).commands || {})) {
    if (suggested?.default && !known.has(normalize(suggested.default))) {
      warnings.push(`${BROWSER_MANIFEST} 的 ${command} 預設 ${suggested.default} 不在 hotkeys.csv 中`);
    }
  }
}

const globalTables = compileRoot(globalRoot, '全域');
const projectTables = isGlobal ? { languages: [], strings: {}, hotkeys: {} } : compileRoot(projectRoot, '專案');
const languages = [...new Set([...globalTables.languages, ...projectTables.languages])];
const strings = { ...globalTables.strings, ...projectTables.strings };
const hotkeys = { ...globalTables.hotkeys, ...projectTables.hotkeys };
if (!isGlobal && targetName === 'browser') {
  writeChromeLocales(languages, strings);
  checkManifestHotkeys(hotkeys);
}

console.log(`已產生：${report.join('、')}`);
warnings.forEach(message => console.log(`警告：${message}`));
