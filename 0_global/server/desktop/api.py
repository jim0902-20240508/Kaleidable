import json
from pathlib import Path

from ..headings.api import read_body, send_json
from ..preview.request_guard import rejection_reason

OPEN_ROUTE = '/api/desktop/open'
PROBE_ROUTE = '/api/desktop/probe'
APP_HEADER = 'X-Desktop-App'


def open_files(body: dict, live_server) -> dict:
    paths = body.get('paths')
    if not isinstance(paths, list) or not all(isinstance(path, str) for path in paths):
        return {'success': False, 'detail': 'invalid_body'}
    existing = [str(Path(path).resolve()) for path in paths if Path(path).is_file()]
    for path in existing:
        live_server.send(f'open:{json.dumps(path, ensure_ascii=False)}')
    return {'success': True, 'opened': len(existing)}


def handle_desktop_request(handler, clean_path_text: str, method: str, live_server) -> bool:
    if method != 'POST' or clean_path_text not in (OPEN_ROUTE, PROBE_ROUTE):
        return False
    rejected = rejection_reason(handler.headers)
    if rejected:
        send_json(handler, 403, {'success': False, 'detail': f'forbidden_{rejected}'})
    elif clean_path_text == PROBE_ROUTE:
        send_json(handler, 200, {'success': True, 'app': getattr(live_server, 'app_name', '')})
    else:
        send_json(handler, 200, open_files(read_body(handler), live_server))
    return True
