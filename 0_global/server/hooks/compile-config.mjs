import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_PATH = 'src/config/settings.csv';
const OUTPUT_PATH = 'src/generated/config.js';
const CSS_OUTPUT_PATH = 'src/generated/config.css';

const projectRoot = resolve(process.argv[2] || '.');
const globalSrc = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');
const modulesDir = (process.env.NODE_PATH || '').split(delimiter).find(Boolean);
if (!modulesDir) {
  console.error('找不到 NODE_PATH，無法載入集中套件庫');
  process.exit(1);
}

const toImportPath = (path) => JSON.stringify(path.replace(/\\/g, '/'));
const esbuild = createRequire(join(modulesDir, 'noop.js'))('esbuild');
const { outputFiles } = esbuild.buildSync({
  stdin: {
    contents: `
      import { parseSettings } from ${toImportPath(join(globalSrc, 'config/csv.js'))};
      import { GLOBAL_SETTINGS, compileDefaults, mergeSettings } from ${toImportPath(join(globalSrc, 'config/settings.js'))};
      export const compile = (projectCsv) => compileDefaults(mergeSettings(GLOBAL_SETTINGS, parseSettings(projectCsv)));
    `,
    resolveDir: globalSrc,
    loader: 'js'
  },
  bundle: true,
  loader: { '.csv': 'text', '.css': 'text' },
  format: 'cjs',
  platform: 'node',
  write: false,
  nodePaths: [modulesDir],
  logLevel: 'silent'
});

const loaded = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(loaded, loaded.exports, createRequire(import.meta.url));

const projectCsv = readFileSync(join(projectRoot, SOURCE_PATH), 'utf8');
const { declarations, constants, keys } = loaded.exports.compile(projectCsv);

const outputFile = join(projectRoot, OUTPUT_PATH);
mkdirSync(dirname(outputFile), { recursive: true });
writeFileSync(outputFile, [
  `export const CONFIG_DECLARATIONS = ${JSON.stringify(declarations)};`,
  `export const DEFAULT_CONSTANTS = ${JSON.stringify(constants)};`,
  `export const CONFIG_KEYS = ${JSON.stringify(keys)};`,
  ''
].join('\n'));
writeFileSync(join(projectRoot, CSS_OUTPUT_PATH), `:root{${declarations}}\n`);
console.log(`已產生 ${OUTPUT_PATH} 與 ${CSS_OUTPUT_PATH}：${Object.keys(keys).length} 個設定鍵`);
