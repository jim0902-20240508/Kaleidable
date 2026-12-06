import os
import sys
from pathlib import Path
from urllib.parse import urlencode

from ..system.paths import CONFIG_ENV, DEV_MODULES_ENV, user_data_dir
from . import instance

DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 800


def bundle_root() -> Path | None:
    root = getattr(sys, '_MEIPASS', None)
    return Path(root) if root else None


def prepare_environment(app_name: str) -> Path:
    data_dir = user_data_dir(app_name)
    data_dir.mkdir(parents=True, exist_ok=True)
    os.environ[CONFIG_ENV] = str(data_dir)
    bundled = bundle_root()
    if bundled and (bundled / 'dev_modules').is_dir():
        os.environ[DEV_MODULES_ENV] = str(bundled / 'dev_modules')
    os.environ.setdefault('PYTHONUTF8', '1')
    return data_dir


def launch_url(base: str, paths: list[str]) -> str:
    query = urlencode([('open', str(Path(path).resolve())) for path in paths])
    return f'{base}?{query}' if query else base


def existing_files(arguments: list[str]) -> list[str]:
    return [argument for argument in arguments if Path(argument).is_file()]


def run(app_name: str, title: str, project_root: Path, global_dir: Path, port: int, arguments: list[str]) -> int:
    paths = existing_files(arguments)
    if instance.is_running(port, app_name):
        instance.hand_over(port, paths)
        return 0
    data_dir = prepare_environment(app_name)
    from ..preview.server import LiveReloadServer
    server = LiveReloadServer(project_root, 'index.html', global_dir=global_dir, serve_root=project_root / 'src', fixed_port=port)
    server.app_name = app_name
    url = server.start()
    if not url:
        print(f'連接埠 {port} 已被其他程式佔用', file=sys.stderr)
        return 1
    server.preload_api()
    try:
        import webview
        webview.create_window(title, launch_url(url, paths), width=DEFAULT_WIDTH, height=DEFAULT_HEIGHT)
        webview.start(storage_path=str(data_dir / 'webview'), private_mode=False)
    finally:
        server.stop()
    return 0
