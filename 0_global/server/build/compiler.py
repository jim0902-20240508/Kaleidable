import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from .tui import C_BLUE, C_ERROR, C_GREEN, C_RESET, C_TEXT
from ..system.paths import dev_modules_root, packages_dir

USE_SHELL = os.name == 'nt'
PACKAGES_LOCK = dev_modules_root() / 'pnpm-lock.yaml'
MODIFIED_MARGIN_NS = 1_000_000_000
PLATFORM_EXTERNALS = {
    'obsidian': ('obsidian', 'electron'),
    'vscode': ('vscode',),
}


def get_esbuild_command(project_root: Path, global_dir: Path) -> list[str]:
    bin_name = 'esbuild.cmd' if os.name == 'nt' else 'esbuild'
    candidate_paths = [
        project_root / 'node_modules' / '.bin' / bin_name,
        project_root.parent / 'node_modules' / '.bin' / bin_name,
        global_dir / 'node_modules' / '.bin' / bin_name,
        packages_dir() / '.bin' / bin_name
    ]
    for p in candidate_paths:
        if p.exists():
            return [str(p)]

    return [shutil.which('esbuild') or bin_name]


SHARED_ITEM_KEYS = ('format', 'minify', 'external', 'platform', 'cwd', 'footer', 'type', 'project')


def get_build_items(target_cfg: dict) -> list[dict]:
    shared = {key: target_cfg[key] for key in SHARED_ITEM_KEYS if key in target_cfg}
    return [{**shared, **item} for item in target_cfg.get('build', [])]


def get_output(item: dict) -> str | None:
    return item.get('output') or item.get('outfile')


def resolve_externals(item: dict, target_name: str) -> list[str]:
    externals = list(item.get('external', []))
    target_lower = target_name.lower()
    for platform, modules in PLATFORM_EXTERNALS.items():
        if platform in target_lower:
            externals += [m for m in modules if m not in externals]
            break
    return externals


def resolve_cwd(project_root: Path, item: dict) -> Path:
    cwd_rel = item.get('cwd')
    return (project_root / cwd_rel).resolve() if cwd_rel else project_root


def build_esbuild_args(item: dict, externals: list[str], watch: bool = False) -> list[str]:
    fmt = item['format']
    platform = item.get('platform', 'node' if fmt == 'cjs' else 'browser')
    args = [
        item['entry'],
        '--bundle',
        f'--outfile={get_output(item)}',
        f'--format={fmt}',
        f'--platform={platform}',
    ]
    if watch:
        args.append('--watch')
    args += ['--tree-shaking=true', '--loader:.css=text', '--loader:.csv=text']
    if item.get('minify', False):
        args.append('--minify')
    args += [f'--external:{ext}' for ext in externals]
    return args


def run_command(cmd: list[str], cwd: Path) -> tuple[subprocess.CompletedProcess, int]:
    start_time = time.time()
    proc = subprocess.run(cmd, cwd=cwd, shell=USE_SHELL, capture_output=True, text=True, encoding='utf-8', errors='replace')
    return proc, int((time.time() - start_time) * 1000)


def report_failure(proc: subprocess.CompletedProcess):
    print(f'{C_ERROR}編譯失敗：{proc.stderr.strip() or proc.stdout.strip()}{C_RESET}', file=sys.stderr)


def compile_with_tsc(cwd: Path, item: dict) -> bool:
    proj_arg = item.get('project', 'tsconfig.json')
    proc, duration_ms = run_command([shutil.which('tsc') or 'tsc', '--project', proj_arg], cwd)
    if proc.returncode != 0:
        report_failure(proc)
        return False
    print(f'{C_TEXT}編譯成果：tsc {proj_arg} Done in {C_BLUE}{duration_ms}ms{C_RESET}')
    return True


def extract_compiled_size(stdout: str, stderr: str, out_file: Path) -> str:
    combined = (stdout or '') + '\n' + (stderr or '')
    m = re.search(r'([0-9]+(?:\.[0-9]+)?\s*[kKmMgG]?b)', combined, re.IGNORECASE)
    if m:
        return m.group(1).strip()
    if out_file.exists():
        return f'{out_file.stat().st_size / 1024:.1f}kb'
    return ''


def file_state(path: Path) -> list[int] | None:
    try:
        info = path.stat()
    except OSError:
        return None
    return [info.st_size, info.st_mtime_ns]


def file_states(paths: list[str]) -> dict:
    return {path: file_state(Path(path)) for path in paths}


def record_path(out_file: Path) -> Path:
    return out_file.with_name(f'{out_file.name}.build.json')


def read_record(out_file: Path) -> dict:
    try:
        record = json.loads(record_path(out_file).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return record if isinstance(record, dict) and isinstance(record.get('files'), dict) else {}


def is_unchanged(out_file: Path, cmd: list[str]) -> bool:
    record = read_record(out_file)
    files = record.get('files')
    return bool(files) and record.get('command') == cmd and str(out_file) in files and None not in files.values() and file_states(list(files)) == files


def write_record(out_file: Path, cmd: list[str], cwd: Path, meta_file: Path, started_ns: int):
    record_path(out_file).unlink(missing_ok=True)
    inputs = json.loads(meta_file.read_text(encoding='utf-8'))['inputs']
    sources = [str((cwd / name.removeprefix('(disabled):')).resolve()) for name in inputs] + [str(PACKAGES_LOCK)]
    files = file_states(sources)
    if None in files.values() or any(modified >= started_ns - MODIFIED_MARGIN_NS for _, modified in files.values()):
        return
    files[str(out_file)] = file_state(out_file)
    record_path(out_file).write_text(json.dumps({'command': cmd, 'files': files}, ensure_ascii=False), encoding='utf-8')


def compile_with_esbuild(project_root: Path, global_dir: Path, cwd: Path, item: dict, target_name: str = '', skip_unchanged: bool = False) -> bool:
    output = get_output(item)
    if not item.get('entry') or not output:
        return True

    if not item.get('format'):
        print(f'{C_ERROR}編譯失敗：打包項目 {item["entry"]} 沒有填 format（iife、cjs 或 esm）{C_RESET}', file=sys.stderr)
        return False

    out_file = cwd / output
    out_file.parent.mkdir(parents=True, exist_ok=True)

    cmd = get_esbuild_command(project_root, global_dir) + build_esbuild_args(item, resolve_externals(item, target_name))
    if item.get('footer'):
        cmd.append(f'--footer:js={item["footer"]}')

    if skip_unchanged and is_unchanged(out_file, cmd):
        print(f'{C_TEXT}編譯成果：{output} 沒有變更，略過打包{C_RESET}')
        return True

    with tempfile.TemporaryDirectory() as folder:
        meta_file = Path(folder) / 'meta.json'
        started_ns = time.time_ns()
        proc, duration_ms = run_command(cmd + ([f'--metafile={meta_file}'] if skip_unchanged else []), cwd)
        if proc.returncode != 0:
            report_failure(proc)
            return False
        if skip_unchanged:
            write_record(out_file, cmd, cwd, meta_file, started_ns)

    size_str = extract_compiled_size(proc.stdout, proc.stderr, out_file)
    print(f'{C_TEXT}編譯成果：{output} {C_GREEN}{size_str}{C_RESET}{C_TEXT} Done in {C_BLUE}{duration_ms}ms{C_RESET}')
    return True


def compile_item(project_root: Path, global_dir: Path, item: dict, target_name: str = '', skip_unchanged: bool = False) -> bool:
    b_type = item.get('type', 'esbuild')
    cwd = resolve_cwd(project_root, item)
    if b_type == 'tsc':
        return compile_with_tsc(cwd, item)
    if b_type == 'esbuild':
        return compile_with_esbuild(project_root, global_dir, cwd, item, target_name, skip_unchanged)
    return True


def clean_build_artifacts(project_root: Path, target_cfg: dict):
    for d in target_cfg.get('clean_dirs', []):
        dp = project_root / d
        if dp.exists():
            shutil.rmtree(dp)
            print(f'   {C_TEXT}清除目錄：{d}{C_RESET}')
    for f in target_cfg.get('clean_files', []):
        fp = project_root / f
        if fp.exists():
            fp.unlink()
            print(f'   {C_TEXT}清除檔案：{f}{C_RESET}')


def start_esbuild_watch(project_root: Path, global_dir: Path, preview_cfg: dict, target_name: str) -> tuple[subprocess.Popen | None, Path | None]:
    items = get_build_items(preview_cfg)
    primary_item = items[0] if items else {}
    output = get_output(primary_item)
    if not primary_item.get('entry') or not output or not primary_item.get('format'):
        return None, None

    cwd = resolve_cwd(project_root, primary_item)
    out_file = cwd / output
    cmd = get_esbuild_command(project_root, global_dir) + build_esbuild_args(primary_item, resolve_externals(primary_item, target_name), watch=True)
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=cwd,
            shell=USE_SHELL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding='utf-8',
            errors='replace'
        )
        return proc, out_file
    except Exception as e:
        print(f'{C_ERROR}啟動 esbuild --watch 失敗：{e}{C_RESET}', file=sys.stderr)
        return None, out_file
