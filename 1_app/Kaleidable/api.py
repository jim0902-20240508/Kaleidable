import importlib.util
import sys
import threading
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
SERVER_DIR = BASE_DIR / "server"

if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

PACKAGES = {"config", "document", "schema", "convert", "table_formats", "tree_formats"}

_APP = None
_CLIENT = None
_SOURCE_SIGNATURE = None
_CLIENT_LOCK = threading.Lock()


def _source_signature() -> tuple:
    # 收集後端原始檔的修改時間，用於偵測 Python 檔異動並重建應用程式
    entries = []
    for path in sorted(SERVER_DIR.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        try:
            entries.append((str(path), path.stat().st_mtime))
        except OSError:
            continue
    return tuple(entries)


def _load_app():
    for name in [name for name in sys.modules if name.split(".")[0] in PACKAGES]:
        del sys.modules[name]
    spec = importlib.util.spec_from_file_location("app_server", str(SERVER_DIR / "app.py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules["app_server"] = module
    spec.loader.exec_module(module)
    return module.app


def _get_client():
    global _APP, _CLIENT, _SOURCE_SIGNATURE
    with _CLIENT_LOCK:
        signature = _source_signature()
        if _CLIENT is None or signature != _SOURCE_SIGNATURE:
            from starlette.testclient import TestClient
            _APP = _load_app()
            _CLIENT = TestClient(_APP, raise_server_exceptions=False)
            _SOURCE_SIGNATURE = signature
        return _CLIENT


def _is_local_request(handler) -> bool:
    try:
        from server.preview.request_guard import rejection_reason
    except ImportError:
        return False
    return rejection_reason(handler.headers) is None


def preload():  # 預先建立應用程式，減少第一個請求的等待
    _get_client()


def handle_api_request(handler, clean_path: str, live_server, method: str) -> bool:
    client = _get_client()

    query = ""
    if "?" in handler.path:
        query = handler.path.split("?", 1)[1]
    target = clean_path + (("?" + query) if query else "")

    body = b""
    try:
        length = int(handler.headers.get("Content-Length") or 0)
    except (TypeError, ValueError):
        length = 0
    if length > 0:
        body = handler.rfile.read(length)

    headers = {}
    for key in ("Content-Type", "Accept"):
        value = handler.headers.get(key)
        if value:
            headers[key] = value

    if _is_local_request(handler):
        headers["X-Local-Request"] = "1"

    resp = client.request(method, target, content=body, headers=headers)

    payload = resp.content
    handler.send_response(resp.status_code)
    handler.send_header("Content-Type", resp.headers.get("content-type", "application/json"))
    handler.send_header("Content-Length", str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)
    return True
