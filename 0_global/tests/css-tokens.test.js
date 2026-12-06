import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseDeclarations, parseSettings } from '../src/config/csv.js';

const PROJECTS_ROOT = resolve('..');
const PROJECT_DIRS = ['0_global', '1_app/outline-panel', '1_app/Kaleidable', '2_lib/tab-switcher'];
const SKIPPED_DIRS = new Set(['generated', 'vendor']);
const EXTRA_FILES = { '0_global': ['preview.html'] };
const SCANNED_EXTENSIONS = ['.css', '.js', '.html'];
const STYLE_BLOCK = /<style[^>]*>([\s\S]*?)<\/style>/g;
const LITERAL_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|color-mix\(/g;
const VAR_WITH_FALLBACK = /var\((--[a-z0-9-]+)\s*,\s*(var\()?/g;

const settingRows = PROJECT_DIRS.flatMap(dir => parseSettings(readFileSync(join(PROJECTS_ROOT, dir, 'src/config/settings.csv'), 'utf8')));
const settingVars = new Set(settingRows.flatMap(row => parseDeclarations(row.value).map(([name]) => name).filter(name => name.startsWith('--'))));

const listFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : listFiles(path);
  return SCANNED_EXTENSIONS.some(ext => entry.name.endsWith(ext)) ? [path] : [];
});

const styleText = (path) => {
  const text = readFileSync(path, 'utf8');
  if (!path.endsWith('.html')) return text;
  const isStyleBody = (index) => index % 2 === 1;
  return text.split(STYLE_BLOCK).map((part, index) => isStyleBody(index) ? part : part.replace(/[^\n]/g, ' ')).join('');
};

const findViolations = (path) => styleText(path).split('\n').flatMap((line, index) => {
  const where = `${relative(PROJECTS_ROOT, path)}:${index + 1}`;
  const colors = (line.match(LITERAL_COLOR) || []).map(match => `${where} 寫死的顏色 ${match}`);
  const fallbacks = [...line.matchAll(VAR_WITH_FALLBACK)]
    .filter(([, name, nestedVar]) => nestedVar || settingVars.has(name))
    .map(([, name, nestedVar]) => `${where} ${nestedVar ? '兩種名稱' : '設定變數不寫後備值'} ${name}`);
  return [...colors, ...fallbacks];
});

for (const dir of PROJECT_DIRS) {
  const files = [...listFiles(join(PROJECTS_ROOT, dir, 'src')), ...(EXTRA_FILES[dir] || []).map(name => join(PROJECTS_ROOT, dir, name))];
  const violations = files.flatMap(findViolations);
  if (violations.length === 0) console.log('ok', `${dir} 的樣式只使用設定變數`);
  else violations.forEach(violation => console.log('FAIL', violation));
}
