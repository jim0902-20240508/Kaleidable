import argparse
import csv
import io
import subprocess
import sys
import zipfile
from fnmatch import fnmatch
from pathlib import Path

GLOBAL_DIR = Path(__file__).resolve().parents[2]

if __package__ in (None, ''):
    sys.path.insert(0, str(GLOBAL_DIR))

from server.build.config import parse_build_csv
from server.system.paths import dev_modules_root

RELEASE_DIR = Path('server') / 'release'
CONFIG_FILE = RELEASE_DIR / 'release.csv'
MODULES_DIR = RELEASE_DIR / 'dev_modules'
BOOTSTRAP_DIR = RELEASE_DIR / 'bootstrap'
OUTPUT_FILE = Path('dist') / 'release' / '1_dev.zip'
ARCHIVE_ROOT = '1_dev'
BUILD_FILE = 'build.csv'
LINE_ENDINGS = {'.bat': b'\r\n', '.sh': b'\n', '.command': b'\n', '.py': b'\n'}
EXECUTABLE_SUFFIXES = ('.sh', '.command')
UNIX_SYSTEM = 3
EXECUTABLE_MODE = 0o100755


class PackError(RuntimeError):
    pass


def read_config(global_dir: Path) -> dict[str, list[str]]:
    config: dict[str, list[str]] = {}
    for row in csv.DictReader(io.StringIO((global_dir / CONFIG_FILE).read_text(encoding='utf-8-sig'))):
        config.setdefault(row['category'], []).append(row['id'])
    return config


def project_roots(global_dir: Path, keys: list[str]) -> list[Path]:
    projects = parse_build_csv((global_dir / BUILD_FILE).read_text(encoding='utf-8'))
    unknown = [key for key in keys if key not in projects]
    if unknown:
        raise PackError('build.csv 沒有這些專案：' + '、'.join(unknown))
    return [(global_dir / projects[key]['root']).resolve() for key in keys]


def git_files(root: Path, *options: str) -> list[str]:
    result = subprocess.run(['git', '-C', str(root), 'ls-files', '-z', *options], capture_output=True)
    if result.returncode != 0:
        raise PackError(f'無法讀取 git 檔案清單：{root}\n{result.stderr.decode("utf-8", "replace").strip()}')
    return [name for name in result.stdout.decode('utf-8').split('\0') if name]


def source_files(roots: list[Path], excluded: list[str], handled: set[Path], include_untracked: bool) -> list[tuple[Path, str]]:
    def wanted(root: Path, names: list[str]) -> list[str]:
        return [name for name in names if root / name not in handled and not any(fnmatch(Path(name).name, pattern) for pattern in excluded)]

    found, untracked = [], []
    for root in roots:
        extra = wanted(root, git_files(root, '--others', '--exclude-standard'))
        untracked += [str(root / name) for name in extra]
        names = wanted(root, git_files(root)) + (extra if include_untracked else [])
        found += [(root, name) for name in names if (root / name).is_file()]
    if untracked and not include_untracked:
        raise PackError('以下檔案尚未加入 git，打包會漏掉；請先提交，或加上 --include-untracked：\n' + '\n'.join(untracked))
    return found


def filter_build_csv(data: bytes, keys: list[str]) -> bytes:
    header, *rows = data.splitlines(keepends=True)
    return header + b''.join(row for row in rows if row.split(b'/', 1)[0].decode('utf-8') in keys)


def refresh_modules(global_dir: Path, names: list[str], source: Path) -> list[str]:
    target = global_dir / MODULES_DIR
    if all((source / name).is_file() for name in names):
        target.mkdir(parents=True, exist_ok=True)
        for name in names:
            (target / name).write_bytes((source / name).read_bytes())
    missing = [name for name in names if not (target / name).is_file()]
    if missing:
        raise PackError('缺少集中套件庫的清單檔：' + '、'.join(missing))
    return [(MODULES_DIR / name).as_posix() for name in names]


def private_markers(dev_root: Path) -> list[str]:
    markers = []
    for folder in (Path.home(), dev_root):
        text = folder.as_posix()
        markers += [text, text.replace('/', '\\'), text.replace('/', '\\\\')]
    return [marker.lower() for marker in markers]


def private_findings(entries: dict[str, bytes], markers: list[str]) -> list[str]:
    findings = []
    for name, data in entries.items():
        if Path(name).name.startswith('.env'):
            findings.append(f'{name}（環境變數檔）')
            continue
        if b'\0' in data:
            continue
        text = data.decode('utf-8', 'replace').lower()
        findings += [f'{name}（含本機路徑 {marker}）' for marker in markers if marker in text][:1]
    return findings


def bootstrap_entries(global_dir: Path) -> dict[str, bytes]:
    entries = {}
    for path in sorted((global_dir / BOOTSTRAP_DIR).iterdir()):
        if path.is_file():
            ending = LINE_ENDINGS.get(path.suffix, b'\n')
            entries[f'{ARCHIVE_ROOT}/{path.name}'] = path.read_bytes().replace(b'\r\n', b'\n').replace(b'\n', ending)
    return entries


def collect_entries(global_dir: Path, modules_source: Path, include_untracked: bool) -> dict[str, bytes]:
    config = read_config(global_dir)
    keys = config.get('project', [])
    dev_root = global_dir.parents[1]
    modules = refresh_modules(global_dir, config.get('modules', []), modules_source)
    handled = {global_dir / name for name in modules}
    files = source_files(project_roots(global_dir, keys), config.get('exclude', []), handled, include_untracked)
    files += [(global_dir, name) for name in modules]
    entries = bootstrap_entries(global_dir)
    for root, name in files:
        data = (root / name).read_bytes()
        if root == global_dir and name == BUILD_FILE:
            data = filter_build_csv(data, keys)
        entries[f'{ARCHIVE_ROOT}/{(root / name).relative_to(dev_root).as_posix()}'] = data
    findings = private_findings(entries, private_markers(dev_root))
    if findings:
        raise PackError('打包內容含有私人資料，已中止：\n' + '\n'.join(findings))
    return entries


def write_zip(output: Path, entries: dict[str, bytes]):
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            if name.endswith(EXECUTABLE_SUFFIXES):
                info.create_system = UNIX_SYSTEM
                info.external_attr = EXECUTABLE_MODE << 16
            archive.writestr(info, data)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='打包 1_dev.zip')
    parser.add_argument('--output', type=Path, default=GLOBAL_DIR / OUTPUT_FILE)
    parser.add_argument('--include-untracked', action='store_true', help='一併收入尚未加入 git 的檔案')
    options = parser.parse_args(argv)
    try:
        entries = collect_entries(GLOBAL_DIR, dev_modules_root(), options.include_untracked)
    except PackError as error:
        print(error, file=sys.stderr)
        return 1
    write_zip(options.output, entries)
    print(f'完成：{options.output}（{len(entries)} 個檔案，{options.output.stat().st_size / 1024 / 1024:.1f} MB）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
