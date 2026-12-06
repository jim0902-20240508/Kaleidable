import sys
from pathlib import Path

APP_NAME = 'Kaleidable'
PORT_SETTING = 'desktopPort'
FALLBACK_PORT = 8821


def locate_roots() -> tuple[Path, Path]:
    bundled = getattr(sys, '_MEIPASS', None)
    if bundled:
        return Path(bundled) / 'kaleidable', Path(bundled) / '0_global'
    project_root = Path(__file__).resolve().parents[3]
    return project_root, project_root.parent.parent / '0_global'


def configured_port(project_root: Path) -> int:
    sys.path.insert(0, str(project_root / 'server'))
    from config.settings import first_value
    value = first_value(PORT_SETTING)
    return int(value) if value.isdigit() else FALLBACK_PORT


def main() -> int:
    project_root, global_dir = locate_roots()
    sys.path.insert(0, str(global_dir))
    from server.desktop import shell
    shell.prepare_environment(APP_NAME)
    port = configured_port(project_root)
    return shell.run(APP_NAME, APP_NAME, project_root, global_dir, port, sys.argv[1:])


if __name__ == '__main__':
    sys.exit(main())
