import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PACKAGE_NAME = 'material-icon-theme';
const OUTPUT_FILE = 'src/generated/material-icons.json';
const LANGUAGE_EXTENSIONS = {
  bat: ['bat', 'cmd'],
  c: ['c', 'h'],
  cpp: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
  csharp: ['cs'],
  css: ['css'],
  dockerfile: ['dockerfile'],
  go: ['go'],
  html: ['html', 'htm'],
  ini: ['ini'],
  java: ['java'],
  javascript: ['js', 'mjs', 'cjs'],
  javascriptreact: ['jsx'],
  json: ['json'],
  jsonc: ['jsonc'],
  less: ['less'],
  lua: ['lua'],
  markdown: ['md', 'markdown'],
  php: ['php'],
  powershell: ['ps1', 'psm1', 'psd1'],
  python: ['py', 'pyw'],
  ruby: ['rb'],
  rust: ['rs'],
  scss: ['scss'],
  shellscript: ['sh', 'bash', 'zsh'],
  sql: ['sql'],
  typescript: ['ts', 'mts', 'cts'],
  typescriptreact: ['tsx'],
  xml: ['xml'],
  yaml: ['yaml', 'yml']
};

const globalRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outputPath = join(globalRoot, OUTPUT_FILE);

function findPackageDir() {
  const modulesDirs = (process.env.NODE_PATH || '').split(delimiter).filter(Boolean);
  return modulesDirs.map(dir => join(dir, PACKAGE_NAME)).find(dir => existsSync(join(dir, 'package.json')));
}

async function loadPackage(packageDir) {
  const require = createRequire(join(packageDir, '..', 'noop.js'));
  try {
    return require(PACKAGE_NAME);
  } catch {
    return import(pathToFileURL(require.resolve(PACKAGE_NAME)).href);
  }
}

const iconFile = (manifest, id) => (id && manifest.iconDefinitions[id] ? basename(manifest.iconDefinitions[id].iconPath) : undefined);

function mapIcons(manifest, table = {}) {
  return Object.fromEntries(
    Object.entries(table)
      .map(([name, id]) => [name.toLowerCase(), iconFile(manifest, id)])
      .filter(([, file]) => file)
  );
}

function languageExtensions(manifest) {
  const mapped = {};
  for (const [language, extensions] of Object.entries(LANGUAGE_EXTENSIONS)) {
    const file = iconFile(manifest, manifest.languageIds?.[language]);
    if (file) extensions.forEach(extension => { mapped[extension] = file; });
  }
  return mapped;
}

const packageDir = findPackageDir();
if (!packageDir) {
  console.log(`略過圖示主題：集中套件庫沒有 ${PACKAGE_NAME}`);
  process.exit(0);
}
const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
if (existsSync(outputPath)) {
  const previous = JSON.parse(readFileSync(outputPath, 'utf8'));
  if (previous.version === version) {
    console.log(`圖示主題 ${PACKAGE_NAME} ${version} 未變更，略過`);
    process.exit(0);
  }
}

const { generateManifest } = await loadPackage(packageDir);
const manifest = generateManifest();
const output = {
  version,
  file: iconFile(manifest, manifest.file),
  folder: iconFile(manifest, manifest.folder),
  folderExpanded: iconFile(manifest, manifest.folderExpanded),
  fileNames: mapIcons(manifest, manifest.fileNames),
  fileExtensions: { ...languageExtensions(manifest), ...mapIcons(manifest, manifest.fileExtensions) },
  folderNames: mapIcons(manifest, manifest.folderNames),
  folderNamesExpanded: mapIcons(manifest, manifest.folderNamesExpanded)
};
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(output)}\n`);
const counts = [output.fileNames, output.fileExtensions, output.folderNames].map(table => Object.keys(table).length);
console.log(`成功產出 ${OUTPUT_FILE}（${PACKAGE_NAME} ${version}：檔名 ${counts[0]}、副檔名 ${counts[1]}、資料夾 ${counts[2]}）`);
