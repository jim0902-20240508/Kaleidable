import json
import os
import tempfile
import threading
from pathlib import Path

from ..headings.api import read_body, send_json
from ..preview.request_guard import rejection_reason
from ..system.paths import config_dir

READ_ROUTE = '/api/config/lists'
SAVE_ROUTE = '/api/config/lists/save'
FILE_NAME = 'config-lists.json'
_save_lock = threading.Lock()


class ConfigFileError(Exception):
    def __init__(self, detail: str, status: int = 400):
        super().__init__(detail)
        self.detail = detail
        self.status = status


def config_file(project_root: Path) -> Path:
    return config_dir(project_root) / FILE_NAME


WORKSPACES_KIND = 'workspaces'


def read_data(path: Path) -> dict:
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(data, dict):
        raise ValueError('not an object')
    return data


def lists_with_workspaces(data: dict) -> dict | None:
    lists = data.get('lists')
    if not isinstance(lists, dict):
        return None
    old_workspaces = data.get(WORKSPACES_KIND)
    if WORKSPACES_KIND not in lists and isinstance(old_workspaces, list):
        return {**lists, WORKSPACES_KIND: old_workspaces}
    return lists


def is_path_list(value) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def read_config(project_root: Path) -> dict:
    path = config_file(project_root)
    if not path.exists():
        return {'success': True, 'exists': False}
    try:
        data = read_data(path)
    except (ValueError, UnicodeDecodeError) as error:
        raise ConfigFileError(f'invalid_file: {error}', 422)
    language = data.get('language')
    pinned_tabs = data.get('pinnedTabs')
    return {
        'success': True,
        'exists': True,
        'language': language if isinstance(language, str) else None,
        'lists': lists_with_workspaces(data),
        'pinnedTabs': pinned_tabs if is_path_list(pinned_tabs) else None,
    }


def stored_data(path: Path) -> dict:
    try:
        return read_data(path)
    except (OSError, ValueError, UnicodeDecodeError):
        return {}


def keep_stored_workspaces(lists: dict, stored: dict) -> dict:
    stored_lists = lists_with_workspaces(stored) or {}
    if WORKSPACES_KIND in lists or not isinstance(stored_lists.get(WORKSPACES_KIND), list):
        return lists
    position = list(stored_lists).index(WORKSPACES_KIND)
    items = list(lists.items())
    items.insert(min(position, len(items)), (WORKSPACES_KIND, stored_lists[WORKSPACES_KIND]))
    return dict(items)


def save_config(project_root: Path, body: dict) -> dict:
    lists = body.get('lists')
    language = body.get('language')
    pinned_tabs = body.get('pinnedTabs')
    if not isinstance(lists, dict) or not isinstance(language, str) or not isinstance(lists.get(WORKSPACES_KIND, []), list) or not (pinned_tabs is None or is_path_list(pinned_tabs)):
        raise ConfigFileError('invalid_body')
    path = config_file(project_root)
    path.parent.mkdir(parents=True, exist_ok=True)
    with _save_lock:
        stored = stored_data(path)
        if pinned_tabs is None and is_path_list(stored.get('pinnedTabs')):
            pinned_tabs = stored['pinnedTabs']
        data = {'language': language, 'lists': keep_stored_workspaces(lists, stored)}
        if pinned_tabs is not None:
            data['pinnedTabs'] = pinned_tabs
        content = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
        with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, prefix='.config-lists-', suffix='.tmp', delete=False) as temporary:
            temporary.write(content)
        try:
            os.replace(temporary.name, path)
        except OSError:
            Path(temporary.name).unlink(missing_ok=True)
            raise
    return {'success': True}


ROUTES = {
    READ_ROUTE: lambda project_root, body: read_config(project_root),
    SAVE_ROUTE: save_config,
}


def handle_config_request(handler, clean_path_text: str, method: str, project_root: Path | None) -> bool:
    route = ROUTES.get(clean_path_text)
    if method != 'POST' or not route:
        return False
    rejected = rejection_reason(handler.headers)
    if rejected:
        send_json(handler, 403, {'success': False, 'detail': f'forbidden_{rejected}'})
    elif not project_root:
        send_json(handler, 404, {'success': False, 'detail': 'no_project'})
    else:
        try:
            send_json(handler, 200, route(project_root, read_body(handler)))
        except ConfigFileError as error:
            send_json(handler, error.status, {'success': False, 'detail': error.detail})
        except OSError as error:
            send_json(handler, 500, {'success': False, 'detail': str(error) or type(error).__name__})
    return True
