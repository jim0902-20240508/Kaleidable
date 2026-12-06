import json
import urllib.error
import urllib.request
from pathlib import Path

from .api import OPEN_ROUTE, PROBE_ROUTE

TIMEOUT_SEC = 3


def post(port: int, route: str, body: dict) -> dict | None:
    request = urllib.request.Request(
        f'http://127.0.0.1:{port}{route}',
        data=json.dumps(body).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SEC) as response:
            return json.loads(response.read().decode('utf-8'))
    except (urllib.error.URLError, OSError, ValueError):
        return None


def is_running(port: int, app_name: str) -> bool:
    answer = post(port, PROBE_ROUTE, {})
    return bool(answer and answer.get('success') and answer.get('app') == app_name)


def hand_over(port: int, paths: list[str]) -> bool:
    absolute = [str(Path(path).resolve()) for path in paths]
    answer = post(port, OPEN_ROUTE, {'paths': absolute})
    return bool(answer and answer.get('success'))
