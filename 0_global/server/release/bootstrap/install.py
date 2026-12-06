import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

MIN_PYTHON = (3, 11)
ROOT = Path(__file__).resolve().parent
GLOBAL_DIR = ROOT / '1_project' / '0_global'
MODULES_SOURCE = GLOBAL_DIR / 'server' / 'release' / 'dev_modules'
REQUIREMENT_PATTERNS = ('1_project/*/requirements.txt', '1_project/*/*/requirements.txt')
PACKAGE_NAME = re.compile(r'^[A-Za-z0-9_.-]+')
PNPM_HOMES = ('Library/pnpm', '.local/share/pnpm')
MISSING_SCRIPT = '''import sys
from importlib.metadata import PackageNotFoundError, version
for name in sys.argv[1:]:
    try:
        version(name)
    except PackageNotFoundError:
        print(name)
'''
PNPM_SCRIPT = 'file=$(mktemp) && curl -fsSL https://get.pnpm.io/install.sh -o "$file" && sh "$file"'
WINGET = ('winget', 'install', '-e', '--id')
TOOL_COMMANDS = {
    'win32': {
        'node': [*WINGET, 'OpenJS.NodeJS.LTS'],
        'pnpm': [*WINGET, 'pnpm.pnpm'],
        'pandoc': [*WINGET, 'JohnMacFarlane.Pandoc'],
    },
    'darwin': {
        'pnpm': ['sh', '-c', PNPM_SCRIPT],
        'node': ['pnpm', 'runtime', 'set', 'node', 'lts', '-g'],
        'pandoc': ['brew', 'install', 'pandoc'],
    },
    'linux': {
        'pnpm': ['sh', '-c', PNPM_SCRIPT],
        'node': ['pnpm', 'runtime', 'set', 'node', 'lts', '-g'],
        'pandoc': ['sudo', 'apt-get', 'install', '-y', 'pandoc'],
    },
}


class InstallError(RuntimeError):
    pass


class Step:
    def __init__(self, label: str, command: list, cwd: Path = None, prepare=None):
        self.label = label
        self.command = [str(part) for part in command]
        self.cwd = cwd
        self.prepare = prepare

    def describe(self) -> str:
        location = f'（在 {self.cwd}）' if self.cwd else ''
        return f'{self.label}：{subprocess.list2cmdline(self.command)}{location}'

    def run(self):
        if self.prepare:
            self.prepare()
        refresh_path()
        program = shutil.which(self.command[0])
        if not program:
            raise InstallError(f'找不到 {self.command[0]}，請安裝它或重新開啟終端機後再執行一次')
        if subprocess.call([program, *self.command[1:]], cwd=self.cwd) != 0:
            raise InstallError(f'執行失敗：{self.describe()}')


def registry_paths() -> list:
    import winreg
    locations = (
        (winreg.HKEY_LOCAL_MACHINE, r'SYSTEM\CurrentControlSet\Control\Session Manager\Environment'),
        (winreg.HKEY_CURRENT_USER, 'Environment'),
    )
    found = []
    for hive, key_name in locations:
        try:
            with winreg.OpenKey(hive, key_name) as key:
                value, _ = winreg.QueryValueEx(key, 'Path')
        except OSError:
            continue
        found += os.path.expandvars(value).split(os.pathsep)
    return found


def refresh_path():
    if sys.platform == 'win32':
        extra = registry_paths()
    else:
        homes = [Path.home() / name for name in PNPM_HOMES]
        extra = [str(folder) for home in homes for folder in (home, home / 'bin') if folder.is_dir()]
    current = os.environ.get('PATH', '').split(os.pathsep)
    added = [entry for entry in dict.fromkeys(extra) if entry and entry not in current]
    os.environ['PATH'] = os.pathsep.join(current + added)


def platform_commands() -> dict:
    return TOOL_COMMANDS.get(sys.platform, TOOL_COMMANDS['linux'])


def tool_steps() -> list:
    commands = platform_commands()
    return [Step(f'安裝 {name}', command) for name, command in commands.items() if name != 'pandoc' and not shutil.which(name)]


def requirement_files() -> list:
    return [path for pattern in REQUIREMENT_PATTERNS for path in sorted(ROOT.glob(pattern))]


def requirement_names(files: list) -> list:
    lines = (line.strip() for path in files for line in path.read_text(encoding='utf-8').splitlines())
    return list(dict.fromkeys(match.group() for match in map(PACKAGE_NAME.match, lines) if match))


def missing_python_packages(python: str, names: list) -> list:
    result = subprocess.run([python, '-c', MISSING_SCRIPT, *names], capture_output=True, text=True)
    return result.stdout.split() if result.returncode == 0 else names


def python_steps(venv_dir: Path, venv_python: Path) -> list:
    files = requirement_files()
    has_venv = venv_python.is_file()
    missing = missing_python_packages(str(venv_python) if has_venv else sys.executable, requirement_names(files))
    if not missing:
        return []
    steps = [] if has_venv else [Step('建立 Python 虛擬環境', [sys.executable, '-m', 'venv', venv_dir])]
    options = [part for path in files for part in ('-r', path)]
    return [*steps, Step('安裝 Python 套件（' + '、'.join(missing) + '）', [venv_python, '-m', 'pip', 'install', *options])]


def read_manifest(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8'))


def copy_manifests(target: Path):
    target.mkdir(parents=True, exist_ok=True)
    for source in MODULES_SOURCE.iterdir():
        shutil.copyfile(source, target / source.name)


def module_steps(root: Path) -> list:
    wanted = read_manifest(MODULES_SOURCE / 'package.json')
    if not (root / 'package.json').is_file():
        return [Step('建立集中套件庫', ['pnpm', 'install', '--frozen-lockfile'], root, lambda: copy_manifests(root))]
    existing = read_manifest(root / 'package.json')
    declared = {**existing.get('dependencies', {}), **existing.get('devDependencies', {})}
    steps, reinstall = [], False
    for group, flags in (('dependencies', []), ('devDependencies', ['-D'])):
        absent = {name: spec for name, spec in wanted.get(group, {}).items() if not (root / 'node_modules' / name / 'package.json').is_file()}
        reinstall = reinstall or any(name in declared for name in absent)
        added = [f'{name}@{spec}' for name, spec in absent.items() if name not in declared]
        if added:
            steps.append(Step('補齊集中套件庫', ['pnpm', 'add', *flags, *added], root))
    return [Step('安裝集中套件庫', ['pnpm', 'install'], root), *steps] if reinstall else steps


def pending_steps(paths) -> list:
    return [*tool_steps(), *python_steps(paths.venv_dir(), paths.venv_python()), *module_steps(paths.dev_modules_root())]


def confirm(question: str) -> bool:
    try:
        return input(f'{question} [y/N] ').strip().lower() in ('y', 'yes')
    except (EOFError, KeyboardInterrupt):
        return False


def install(steps: list, assume_yes: bool):
    print('缺少的項目與將執行的指令：')
    for step in steps:
        print(f'  - {step.describe()}')
    if not assume_yes and not confirm('開始安裝？'):
        raise InstallError('已取消安裝')
    for step in steps:
        print(f'\n▌{step.label}')
        step.run()


def offer_pandoc(wanted: bool, assume_yes: bool):
    if shutil.which('pandoc'):
        return
    step = Step('安裝 pandoc', platform_commands()['pandoc'])
    print(f'\n選用：輸出 docx、html、LaTeX 需要 pandoc。\n  - {step.describe()}')
    if wanted or (not assume_yes and confirm('要安裝嗎？')):
        try:
            step.run()
        except InstallError as error:
            print(error)


def parse_options(argv: list = None):
    parser = argparse.ArgumentParser(description='檢查並安裝執行所需的工具')
    parser.add_argument('--yes', action='store_true', help='不詢問直接安裝必要項目')
    parser.add_argument('--dry-run', action='store_true', help='只列出缺少的項目')
    parser.add_argument('--pandoc', action='store_true', help='一併安裝 pandoc')
    parser.add_argument('--run', metavar='專案', help='完成後啟動專案')
    return parser.parse_args(argv)


def main(argv: list = None) -> int:
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    if sys.version_info < MIN_PYTHON:
        print('需要 Python %d.%d 以上版本' % MIN_PYTHON)
        return 1
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(GLOBAL_DIR))
    from server.system import paths

    options = parse_options(argv)
    refresh_path()
    try:
        steps = pending_steps(paths)
        if options.dry_run:
            print('\n'.join(step.describe() for step in steps) or '必要項目都已安裝')
            return 0
        if steps:
            install(steps, options.yes)
            offer_pandoc(options.pandoc, options.yes)
        elif options.pandoc:
            offer_pandoc(True, options.yes)
    except InstallError as error:
        print(error)
        return 1
    build = GLOBAL_DIR / 'build.py'
    if options.run:
        return subprocess.call([sys.executable, str(build), options.run])
    print(f'必要項目都已安裝。啟動方式：python "{build}"')
    return 0


if __name__ == '__main__':
    sys.exit(main())
