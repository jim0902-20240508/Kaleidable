import importlib
import importlib.util
import inspect
import json
import os
import queue
import re
import socket
import sys
import threading
import time
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from ..build.tui import C_CYAN, C_GREEN, C_RESET
from ..desktop import api as desktop_api
from ..files import api as workspace_api
from ..headings import api as outline_api
from ..sources import api as config_api
from ..system.paths import packages_dir

PORT_RANGE = range(8765, 8800)
POLL_INTERVAL_SEC = 0.15
SETTLE_DELAY_SEC = 0.12
WATCHED_SUFFIXES = ('.js', '.css', '.html', '.yaml', '.yml', '.json', '.svg', '.csv')
REQUEST_QUEUE_SIZE = 128
HOLD_TIMEOUT_SEC = 15
TEXT_MODULE_SUFFIXES = ('.csv', '.css')
IGNORED_PARTS =('node_modules', '.git', '__pycache__', 'dist')
DEV_MODULES_DIR = packages_dir()
CONTENT_TYPES = {
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.yaml': 'text/yaml; charset=utf-8',
    '.yml': 'text/yaml; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png'
}
LIVE_RELOAD_SCRIPT = '''<script>(() => {
  const s = new EventSource("/_live_reload_stream");
  let reloading = false;
  s.onmessage = (e) => {
    if (e.data === "reload:css") {
      document.querySelectorAll('link[rel="stylesheet"]').forEach(l => {
        const u = new URL(l.href, location.origin);
        u.searchParams.set('_t', String(Date.now()));
        l.href = u.toString();
      });
      return;
    }
    if (e.data.startsWith("open:")) {
      (window.desktopBacklog ||= []).push(JSON.parse(e.data.slice(5)));
      window.dispatchEvent(new CustomEvent("desktop-open"));
      return;
    }
    if ((e.data === "reload" || e.data === "reload:full") && !reloading) {
      reloading = true;
      location.reload();
    }
  };
})();</script>'''
GLOBAL_DIR = Path(__file__).resolve().parents[2]
IMPORTMAP_TAG_PATTERN = re.compile(r'<script\s+type=["\']importmap["\']\s*>(.*?)</script>', re.S | re.I)
HEAD_TAG_PATTERN = re.compile(r'<head[^>]*>', re.I)

_PROJECT_API_CACHE: dict[str, tuple[float, object]] = {}
_project_api_lock = threading.Lock()


def inject_global_importmap(content: str, global_dir: Path) -> str:
    try:
        global_imports = json.loads((global_dir / 'src' / 'importmap.json').read_text(encoding='utf-8')).get('imports', {})
    except (OSError, ValueError):
        return content
    match = IMPORTMAP_TAG_PATTERN.search(content)
    local_imports = {}
    if match:
        try:
            local_imports = json.loads(match.group(1)).get('imports', {})
        except ValueError:
            local_imports = {}
    tag = '<script type="importmap">' + json.dumps({"imports": {**global_imports, **local_imports}}, ensure_ascii=False) + '</script>'
    if match:
        return content[:match.start()] + tag + content[match.end():]
    head = HEAD_TAG_PATTERN.search(content)
    if head:
        return content[:head.end()] + '\n' + tag + content[head.end():]
    return tag + content


def load_project_api_module(api_py: Path):
    key = str(api_py)
    try:
        mtime = api_py.stat().st_mtime
    except OSError:
        return None
    with _project_api_lock:
        cached = _PROJECT_API_CACHE.get(key)
        if cached and cached[0] == mtime:
            return cached[1]
        spec = importlib.util.spec_from_file_location("project_api", key)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _PROJECT_API_CACHE[key] = (mtime, mod)
        return mod


def file_mtime(module) -> float | None:
    try:
        return Path(module.__file__).stat().st_mtime
    except (OSError, TypeError, AttributeError):
        return None


def loaded_builder_modules() -> dict:
    return {name: module for name, module in list(sys.modules.items()) if name.startswith('server.') and name != __name__ and module}


_loaded_mtimes = {name: file_mtime(module) for name, module in loaded_builder_modules().items()}
_reload_lock = threading.Lock()


def builder_dependencies(module) -> list:
    names = set()
    for value in vars(module).values():
        name = value.__name__ if inspect.ismodule(value) else getattr(value, '__module__', None)
        if isinstance(name, str) and name.startswith('server.') and name not in (module.__name__, __name__):
            names.add(name)
    modules = loaded_builder_modules()
    return [modules[name] for name in sorted(names) if name in modules]


def reload_if_changed(module) -> bool:
    mtime = file_mtime(module)
    known = _loaded_mtimes.setdefault(module.__name__, mtime)
    if mtime is None or known == mtime:
        return False
    try:
        importlib.reload(module)
        print(f'   {C_GREEN}[熱重載]{C_RESET} 重新載入 {Path(module.__file__).name}')
    except Exception:
        traceback.print_exc()
    _loaded_mtimes[module.__name__] = mtime
    return True


def current_module(module):
    with _reload_lock:
        dependencies_changed = any([reload_if_changed(dependency) for dependency in builder_dependencies(module)])
        if not reload_if_changed(module) and dependencies_changed:
            try:
                importlib.reload(module)
            except Exception:
                traceback.print_exc()
    return module


READ_ONLY_ROUTES = frozenset({'/api/workspace/stamps'})


def strip_query(path: str) -> str:
    return path.split('?')[0].split('#')[0]


class CustomHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False
    request_queue_size = REQUEST_QUEUE_SIZE

    def __init__(self, server_address, RequestHandlerClass, live_reload=None):
        self.live_reload = live_reload
        super().__init__(server_address, RequestHandlerClass)

    def server_bind(self):
        if os.name == 'nt':
            so_exclusive = getattr(socket, 'SO_EXCLUSIVEADDRUSE', -5)
            try:
                self.socket.setsockopt(socket.SOL_SOCKET, so_exclusive, 1)
            except Exception:
                pass
        super().server_bind()

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], ConnectionError):
            return
        super().handle_error(request, client_address)


class LiveReloadHTTPHandler(SimpleHTTPRequestHandler):
    def __init__(self, request, client_address, server):
        directory = str(server.live_reload.serve_root) if getattr(server, 'live_reload', None) else None
        super().__init__(request, client_address, server, directory=directory)

    @property
    def live_server(self) -> 'LiveReloadServer | None':
        return getattr(self.server, 'live_reload', None)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def send_empty(self, status: int):
        self.send_response(status)
        self.end_headers()

    def send_bytes(self, data: bytes, content_type: str):
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_sse(self, live_server: 'LiveReloadServer'):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Connection', 'keep-alive')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()

        q = live_server.add_client()
        try:
            while live_server.running:
                try:
                    self.wfile.write(f'data: {q.get(timeout=1.0)}\n\n'.encode('utf-8'))
                except queue.Empty:
                    self.wfile.write(b': keepalive\n\n')
                self.wfile.flush()
        except Exception:
            pass
        finally:
            live_server.remove_client(q)

    def handle_redirect(self, live_server: 'LiveReloadServer', clean_path: str) -> bool:
        if not live_server.preview_rel_url or clean_path == f'/{live_server.preview_rel_url}':
            return False
        if clean_path not in ('/', '/index.html'):
            return False
        self.send_response(302)
        self.send_header('Location', f'/{live_server.preview_rel_url}')
        self.end_headers()
        return True

    def handle_html(self, clean_path: str) -> bool:
        if not clean_path.endswith('.html'):
            return False
        file_path = Path(self.translate_path(self.path))
        if not file_path.is_file():
            return False
        try:
            content = file_path.read_text(encoding='utf-8', errors='replace')
            content = inject_global_importmap(content, getattr(self.live_server, 'global_dir', None) or GLOBAL_DIR)
            if '</body>' in content:
                content = content.replace('</body>', f'{LIVE_RELOAD_SCRIPT}\n</body>', 1)
            else:
                content += LIVE_RELOAD_SCRIPT
            self.send_bytes(content.encode('utf-8'), 'text/html; charset=utf-8')
            return True
        except Exception:
            return False

    def is_module_import(self) -> bool:
        return self.headers.get('Sec-Fetch-Dest', '') == 'script'

    def serve_text_module(self, file_path: Path) -> bool:
        if file_path.suffix.lower() not in TEXT_MODULE_SUFFIXES or not self.is_module_import() or not file_path.is_file():
            return False
        text = file_path.read_text(encoding='utf-8')
        self.send_bytes(f'export default {json.dumps(text, ensure_ascii=False)};\n'.encode('utf-8'), CONTENT_TYPES['.js'])
        return True

    def serve_custom_file(self, file_path: Path):
        if not file_path.is_file():
            self.send_empty(404)
            return
        try:
            if self.serve_text_module(file_path):
                return
            data = file_path.read_bytes()
        except Exception:
            self.send_empty(500)
            return
        self.send_bytes(data, CONTENT_TYPES.get(file_path.suffix.lower(), 'application/octet-stream'))

    def dispatch_project_api(self, clean_path: str, method: str) -> bool:
        live_server = self.live_server
        if not live_server or not live_server.project_root:
            return False
        api_py = live_server.project_root / 'api.py'
        if not api_py.is_file():
            return False
        try:
            mod = load_project_api_module(api_py)
            if hasattr(mod, 'handle_api_request'):
                return bool(mod.handle_api_request(self, clean_path, live_server, method))
        except Exception:
            traceback.print_exc()
        return False

    def do_POST(self):
        live_server = self.live_server
        if live_server:
            live_server.wait_until_released()
        if not live_server or strip_query(self.path) in READ_ONLY_ROUTES:
            self.handle_post()
            return
        live_server.begin_api_write()
        try:
            self.handle_post()
        finally:
            live_server.end_api_write()

    def handle_post(self):
        clean_path = strip_query(self.path)
        if current_module(workspace_api).handle_workspace_request(self, clean_path, 'POST'):
            return
        if current_module(outline_api).handle_outline_request(self, clean_path, 'POST'):
            return
        if current_module(desktop_api).handle_desktop_request(self, clean_path, 'POST', self.live_server):
            return
        live_server = self.live_server
        if current_module(config_api).handle_config_request(self, clean_path, 'POST', live_server.project_root if live_server else None):
            return
        if clean_path.startswith('/api/') and self.dispatch_project_api(clean_path, 'POST'):
            return
        self.send_empty(404)

    def do_GET(self):
        live_server = self.live_server
        if live_server:
            live_server.wait_until_released()
        clean_path = strip_query(self.path)

        if clean_path.startswith('/@global/'):
            global_dir = getattr(live_server, 'global_dir', None) or GLOBAL_DIR
            self.serve_custom_file((global_dir / 'src' / clean_path[len('/@global/'):]).resolve())
            return

        if clean_path.startswith('/@dev_modules/'):
            self.serve_custom_file((DEV_MODULES_DIR / clean_path[len('/@dev_modules/'):]).resolve())
            return

        if clean_path.startswith('/api/'):
            if not self.dispatch_project_api(clean_path, 'GET'):
                self.send_empty(404)
            return

        if clean_path == '/_live_reload_stream' and live_server:
            self.handle_sse(live_server)
            return

        if clean_path == '/favicon.ico':
            self.send_empty(204)
            return

        if live_server and self.handle_redirect(live_server, clean_path):
            return

        if self.handle_html(clean_path):
            return

        if self.serve_text_module(Path(self.translate_path(self.path))):
            return

        super().do_GET()

    def log_message(self, format, *args):
        pass


class LiveReloadServer:
    def __init__(self, project_root: Path, preview_rel_url: str, out_file: Path | None = None, watch_src: bool = False, global_dir: Path | None = None, serve_root: Path | None = None, fixed_port: int | None = None):
        self.fixed_port = fixed_port
        self.project_root = project_root
        self.preview_rel_url = preview_rel_url
        self.out_file = out_file
        self.watch_src = watch_src
        self.global_dir = global_dir
        self.serve_root = serve_root or project_root
        self.server = None
        self.server_thread = None
        self.monitor_thread = None
        self.running = False
        self.clients = []
        self.clients_lock = threading.Lock()
        self.pending_messages = []
        self.api_writes = 0
        self.api_write_generation = 0
        self.api_write_lock = threading.Lock()
        self.released = threading.Event()
        self.released.set()
        self.port = fixed_port or PORT_RANGE.start
        self.auto_reload = True
        self.pending_reload = None
        self.reload_lock = threading.Lock()

    def start(self) -> str | None:
        for port in ([self.fixed_port] if self.fixed_port else PORT_RANGE):
            try:
                self.server = CustomHTTPServer(('127.0.0.1', port), LiveReloadHTTPHandler, live_reload=self)
                self.port = port
                break
            except OSError:
                continue

        if not self.server:
            return None

        self.running = True
        self.server_thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.server_thread.start()

        monitor = self.monitor_changes if self.out_file else (self.monitor_src_changes if self.watch_src else None)
        if monitor:
            self.monitor_thread = threading.Thread(target=monitor, daemon=True)
            self.monitor_thread.start()

        preview_path = f'/{self.preview_rel_url}' if self.preview_rel_url else '/'
        return f'http://127.0.0.1:{self.port}{preview_path}'

    def hold_requests(self):
        self.released.clear()
        self.begin_api_write()

    def release_requests(self):
        self.end_api_write()
        self.released.set()

    def wait_until_released(self):
        self.released.wait(HOLD_TIMEOUT_SEC)

    def preload_api(self):
        api_py = self.project_root / 'api.py'
        if api_py.is_file():
            threading.Thread(target=self.load_api, args=(api_py,), daemon=True).start()

    def load_api(self, api_py: Path):
        try:
            mod = load_project_api_module(api_py)
            if hasattr(mod, 'preload'):
                mod.preload()
        except Exception:
            traceback.print_exc()

    def add_client(self) -> queue.Queue:
        q = queue.Queue()
        with self.clients_lock:
            self.clients.append(q)
            for message in self.pending_messages:
                q.put(message)
            self.pending_messages.clear()
        return q

    def remove_client(self, q: queue.Queue):
        with self.clients_lock:
            if q in self.clients:
                self.clients.remove(q)

    def begin_api_write(self):
        with self.api_write_lock:
            self.api_writes += 1
            self.api_write_generation += 1

    def end_api_write(self):
        with self.api_write_lock:
            self.api_writes -= 1
            self.api_write_generation += 1

    def api_write_state(self) -> tuple[int, int]:
        with self.api_write_lock:
            return self.api_writes, self.api_write_generation

    def broadcast(self, message: str):
        with self.clients_lock:
            for q in list(self.clients):
                q.put(message)

    def send(self, message: str):
        with self.clients_lock:
            if not self.clients:
                self.pending_messages.append(message)
                return
        self.broadcast(message)

    def push_reload(self, reload_type: str, detail: str):
        with self.reload_lock:
            if not self.auto_reload:
                self.pending_reload = 'reload:full' if 'reload:full' in (self.pending_reload, reload_type) else reload_type
                print(f'   {C_CYAN}[熱重載暫停]{C_RESET} {detail}，恢復後再重新整理')
                return
        print(f'   {C_GREEN}[熱重載]{C_RESET} {detail}，推送 {reload_type}')
        self.broadcast(reload_type)

    def set_auto_reload(self, enabled: bool):
        with self.reload_lock:
            self.auto_reload = enabled
            pending = self.pending_reload if enabled else None
            if enabled:
                self.pending_reload = None
        if pending:
            print(f'   {C_GREEN}[熱重載]{C_RESET} 套用暫停期間的變更，推送 {pending}')
            self.broadcast(pending)

    def reload_now(self):
        with self.reload_lock:
            self.pending_reload = None
        print(f'   {C_GREEN}[熱重載]{C_RESET} 手動重新整理')
        self.broadcast('reload:full')

    def get_watch_dirs(self) -> list[Path]:
        dirs = [self.project_root]
        if self.global_dir and self.global_dir != self.project_root:
            dirs.append(self.global_dir / 'src')
        return [d for d in dirs if d.exists()]

    def get_src_mtimes(self) -> dict:
        mtimes = {}
        for d in self.get_watch_dirs():
            for p in d.rglob('*'):
                if p.name.startswith('.') or p.name == config_api.FILE_NAME or p.suffix.lower() not in WATCHED_SUFFIXES or any(part in p.parts for part in IGNORED_PARTS):
                    continue
                try:
                    if p.is_file():
                        mtimes[p] = p.stat().st_mtime
                except OSError:
                    pass
        return mtimes

    def monitor_src_changes(self):
        last_mtimes = self.get_src_mtimes()
        _, seen_generation = self.api_write_state()
        while self.running:
            time.sleep(POLL_INTERVAL_SEC)
            try:
                _, generation_before_scan = self.api_write_state()
                cur_mtimes = self.get_src_mtimes()
                if cur_mtimes == last_mtimes:
                    seen_generation = generation_before_scan
                    continue
                time.sleep(SETTLE_DELAY_SEC)
                settled_mtimes = self.get_src_mtimes()
                changed = {p for p, m in settled_mtimes.items() if last_mtimes.get(p) != m}
                last_mtimes = settled_mtimes
                writes, generation = self.api_write_state()
                written_by_api = writes > 0 or generation != seen_generation
                seen_generation = generation
                if not changed or written_by_api:
                    continue
                reload_type = 'reload:css' if all(p.suffix.lower() == '.css' for p in changed) else 'reload:full'
                changed_names = ', '.join(p.name for p in list(changed)[:3])
                self.push_reload(reload_type, f'偵測到原始檔變更 ({changed_names})')
            except Exception:
                pass

    def monitor_changes(self):
        last_mtime = self.out_file.stat().st_mtime if self.out_file.exists() else 0
        while self.running:
            time.sleep(POLL_INTERVAL_SEC)
            try:
                if not self.out_file.exists() or self.out_file.stat().st_mtime == last_mtime:
                    continue
                time.sleep(SETTLE_DELAY_SEC)
                last_mtime = self.out_file.stat().st_mtime
                reload_type = 'reload:css' if self.out_file.suffix.lower() == '.css' else 'reload:full'
                self.push_reload(reload_type, f'偵測到產物檔案更新 ({self.out_file.name})')
            except OSError:
                pass

    def stop(self):
        self.running = False
        if self.server:
            try:
                self.server.shutdown()
                self.server.server_close()
            except Exception:
                pass
