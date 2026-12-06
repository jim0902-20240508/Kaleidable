import os
import sys
from pathlib import Path

CONFIG_ENV = 'DEV_CONFIG_DIR'
DEV_MODULES_ENV = 'DEV_MODULES_DIR'
VENV_ENV = 'DEV_VENV_DIR'


def dev_modules_root() -> Path:
    custom = os.environ.get(DEV_MODULES_ENV)
    return Path(custom).expanduser() if custom else Path.home() / '.dev_modules'


def packages_dir() -> Path:
    return dev_modules_root() / 'node_modules'


def venv_dir() -> Path:
    custom = os.environ.get(VENV_ENV)
    return Path(custom).expanduser() if custom else Path.home() / '.dev_venv'


def venv_python() -> Path:
    return venv_dir() / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')


def user_data_dir(app: str) -> Path:
    if os.name == 'nt':
        base = Path(os.environ.get('APPDATA') or Path.home() / 'AppData' / 'Roaming')
    elif sys.platform == 'darwin':
        base = Path.home() / 'Library' / 'Application Support'
    else:
        base = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')
    return base / app


def config_dir(project_root: Path) -> Path:
    custom = os.environ.get(CONFIG_ENV)
    return Path(custom) if custom else project_root


def inject_build_environment():
    packages = str(packages_dir())
    existing = [entry for entry in os.environ.get('NODE_PATH', '').split(os.pathsep) if entry and entry != packages]
    os.environ['NODE_PATH'] = os.pathsep.join([packages, *existing])
    os.environ.setdefault('PYTHONUTF8', '1')
