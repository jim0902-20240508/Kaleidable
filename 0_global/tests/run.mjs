import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const modulesDir = (process.env.NODE_PATH || '').split(delimiter).find(Boolean);
if (!modulesDir) {
  console.log('找不到 NODE_PATH，無法載入集中套件庫的 esbuild');
  process.exit(1);
}
const esbuild = createRequire(join(modulesDir, 'noop.js'))('esbuild');

const testsDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(testsDir, '..');
const outDir = mkdtempSync(join(tmpdir(), 'global-tests-'));
const filter = process.argv[2] || '';
const testFiles = readdirSync(testsDir).filter(name => name.endsWith('.test.js') && name.includes(filter)).sort();

let passed = 0;
let failed = 0;

for (const name of testFiles) {
  const bundle = join(outDir, name.replace(/\.js$/, '.cjs'));
  try {
    esbuild.buildSync({
      entryPoints: [join(testsDir, name)],
      bundle: true,
      loader: { '.csv': 'text', '.css': 'text' },
      platform: 'node',
      format: 'cjs',
      outfile: bundle,
      absWorkingDir: projectRoot,
      nodePaths: [modulesDir],
      logLevel: 'silent'
    });
  } catch (error) {
    console.log(`✘ ${name}：打包失敗\n${error.message}`);
    failed++;
    continue;
  }

  const run = spawnSync(process.execPath, [bundle], { cwd: projectRoot, encoding: 'utf8' });
  const lines = (run.stdout || '').split('\n').filter(Boolean);
  const okCount = lines.filter(line => line.startsWith('ok')).length;
  const failures = lines.filter(line => line.startsWith('FAIL'));
  passed += okCount;
  failed += failures.length + (run.status !== 0 && failures.length === 0 ? 1 : 0);

  const mark = failures.length === 0 && run.status === 0 ? '✔' : '✘';
  console.log(`${mark} ${name}：${okCount} 項通過${failures.length ? `，${failures.length} 項失敗` : ''}`);
  failures.forEach(line => console.log(`    ${line}`));
  if (run.status !== 0 && failures.length === 0) console.log(`    執行錯誤：\n${run.stderr}`);
}

rmSync(outDir, { recursive: true, force: true });
console.log(`\n合計：${passed} 項通過，${failed} 項失敗`);
process.exitCode = failed > 0 || testFiles.length === 0 ? 1 : 0;
