import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
GLOBAL_DIR = PROJECT_ROOT.parent.parent / '0_global'
DESKTOP_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = PROJECT_ROOT / 'dist' / 'desktop'
PROJECT_KEY = 'kaleidable'
EXTENSION_SETTING = 'openExtensions'
VERSION_ENV = 'KALEIDABLE_VERSION'
PACKAGE_IGNORE = shutil.ignore_patterns('__pycache__', '*.pyc')
SOURCE_IGNORE = shutil.ignore_patterns('__pycache__', '*.pyc', 'tests', '.git', 'node_modules', 'config-lists.json', 'config.yaml', '.env')
MIME_TYPES = {
    'md': 'text/markdown',
    'csv': 'text/csv',
    'tsv': 'text/tab-separated-values',
    'json': 'application/json',
    'yaml': 'application/yaml',
    'yml': 'application/yaml',
    'toml': 'application/toml',
}

sys.path.insert(0, str(GLOBAL_DIR))
from server.system.paths import inject_build_environment, packages_dir


def open_extensions() -> list[str]:
    sys.path.insert(0, str(PROJECT_ROOT / 'server'))
    from config.settings import first_value
    declared = first_value(EXTENSION_SETTING)
    return [item.strip().lstrip('.').lower() for item in declared.split(';') if item.strip()]


def build_generated_files():
    from server.build.engine import GlobalBuilderEngine
    from server.hooks.hooks import trigger_hooks
    engine = GlobalBuilderEngine(GLOBAL_DIR)
    preview_cfg = engine.projects[PROJECT_KEY]['targets']['preview']
    trigger_hooks('before_build', PROJECT_ROOT, PROJECT_KEY, 'preview', preview_cfg)
    if not engine.build_app_items(PROJECT_ROOT, preview_cfg):
        raise SystemExit('打包前的建置失敗')


def imported_packages() -> list[str]:
    imports = json.loads((GLOBAL_DIR / 'src' / 'importmap.json').read_text(encoding='utf-8'))['imports']
    names = []
    for target in imports.values():
        if target.startswith('/@dev_modules/'):
            parts = target[len('/@dev_modules/'):].split('/')
            names.append('/'.join(parts[:2] if parts[0].startswith('@') else parts[:1]))
    return sorted(set(names))


def source_ignore(root: Path):
    def ignore(directory: str, names: list[str]) -> set[str]:
        skipped = set(SOURCE_IGNORE(directory, names))
        if Path(directory) == root:
            skipped.add('dist')
        return skipped
    return ignore


def stage_sources(stage: Path):
    shutil.rmtree(stage, ignore_errors=True)
    shutil.copytree(PROJECT_ROOT, stage / 'kaleidable', ignore=source_ignore(PROJECT_ROOT))
    shutil.copytree(GLOBAL_DIR, stage / '0_global', ignore=source_ignore(GLOBAL_DIR))
    for name in imported_packages():
        shutil.copytree(packages_dir() / name, stage / 'dev_modules' / 'node_modules' / name, ignore=PACKAGE_IGNORE)


def run_pyinstaller(stage: Path, extensions: list[str]):
    environment = {**os.environ, 'KALEIDABLE_STAGE': str(stage), 'KALEIDABLE_EXTENSIONS': ';'.join(extensions)}
    command = [sys.executable, '-m', 'PyInstaller', '--noconfirm', '--distpath', str(OUTPUT_DIR / 'app'), '--workpath', str(OUTPUT_DIR / 'work'), str(DESKTOP_DIR / 'kaleidable.spec')]
    subprocess.run(command, check=True, env=environment)


def windows_installer(version: str, extensions: list[str]) -> Path:
    registry = '\n'.join(
        f'Root: HKA; Subkey: "Software\\Classes\\.{extension}\\OpenWithProgids"; ValueType: string; ValueName: "Kaleidable.file"; ValueData: ""; Flags: uninsdeletevalue'
        for extension in extensions
    )
    script = (DESKTOP_DIR / 'windows.iss').read_text(encoding='utf-8').replace('{#Version}', version).replace('{#Registry}', registry)
    script = script.replace('{#Source}', str(OUTPUT_DIR / 'app' / 'Kaleidable')).replace('{#Output}', str(OUTPUT_DIR))
    generated = OUTPUT_DIR / 'windows.iss'
    generated.write_text(script, encoding='utf-8')
    subprocess.run(['iscc', str(generated)], check=True)
    return OUTPUT_DIR / f'Kaleidable-{version}-windows.exe'


def macos_installer(version: str) -> Path:
    target = OUTPUT_DIR / f'Kaleidable-{version}-macos.dmg'
    target.unlink(missing_ok=True)
    subprocess.run(['hdiutil', 'create', '-volname', 'Kaleidable', '-srcfolder', str(OUTPUT_DIR / 'app' / 'Kaleidable.app'), '-ov', '-format', 'UDZO', str(target)], check=True)
    return target


def linux_installer(version: str, extensions: list[str]) -> Path:
    root = OUTPUT_DIR / 'deb'
    shutil.rmtree(root, ignore_errors=True)
    shutil.copytree(OUTPUT_DIR / 'app' / 'Kaleidable', root / 'opt' / 'kaleidable')
    (root / 'usr' / 'bin').mkdir(parents=True)
    (root / 'usr' / 'bin' / 'kaleidable').symlink_to('/opt/kaleidable/Kaleidable')
    applications = root / 'usr' / 'share' / 'applications'
    applications.mkdir(parents=True)
    mime = ';'.join(sorted({MIME_TYPES[extension] for extension in extensions if extension in MIME_TYPES}))
    (applications / 'kaleidable.desktop').write_text(f'[Desktop Entry]\nType=Application\nName=Kaleidable\nExec=/opt/kaleidable/Kaleidable %F\nTerminal=false\nCategories=Office;Utility;\nMimeType={mime};\n', encoding='utf-8')
    (root / 'DEBIAN').mkdir()
    (root / 'DEBIAN' / 'control').write_text(f'Package: kaleidable\nVersion: {version}\nArchitecture: amd64\nMaintainer: Kaleidable\nDepends: libgl1, libxcb-cursor0\nDescription: Kaleidable desktop app\n', encoding='utf-8')
    target = OUTPUT_DIR / f'Kaleidable-{version}-linux.deb'
    subprocess.run(['dpkg-deb', '--build', '--root-owner-group', str(root), str(target)], check=True)
    return target


def main():
    parser = argparse.ArgumentParser(description='打包 Kaleidable 安裝版')
    parser.add_argument('--version', default=os.environ.get(VERSION_ENV, '0.0.0'))
    parser.add_argument('--skip-build', action='store_true', help='沿用已有的 generated 檔案')
    parser.add_argument('--no-installer', action='store_true', help='只做 PyInstaller 資料夾')
    arguments = parser.parse_args()
    inject_build_environment()
    extensions = open_extensions()
    if not arguments.skip_build:
        build_generated_files()
    stage = OUTPUT_DIR / 'stage'
    stage_sources(stage)
    run_pyinstaller(stage, extensions)
    if arguments.no_installer:
        return
    if sys.platform == 'win32':
        print(windows_installer(arguments.version, extensions))
    elif sys.platform == 'darwin':
        print(macos_installer(arguments.version))
    else:
        print(linux_installer(arguments.version, extensions))


if __name__ == '__main__':
    main()
