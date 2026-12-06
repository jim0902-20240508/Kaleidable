import json
import os
import re
import shutil
import tempfile
import threading
import uuid
from pathlib import Path

from ..preview.request_guard import rejection_reason
from ..system.file_clipboard import read_files, write_files
from ..system.opener import open_with_default_app
from ..system.trash import send_to_recycle_bin

ROUTE_PREFIX = '/api/workspace/'
IGNORED_NAMES = frozenset({'.git', 'node_modules', '.pnpm-store', '__pycache__'})
DIGIT_RUN = re.compile(r'(\d+)')
MAX_CACHED_DIRECTORIES = 5000
MAX_COUNT_ENTRIES = 1000
MAX_COUNT_REQUEST_ENTRIES = 20000
MAX_COUNT_DEPTH = 64
MAX_LOCATE_ENTRIES = 50000
INVALID_NAME_CHARS = frozenset(r'\/:*?"<>|')
MAX_COPY_SUFFIX = 9999
WINDOWS_RESERVED_NAMES = frozenset({'CON', 'PRN', 'AUX', 'NUL', *(f'COM{n}' for n in range(1, 10)), *(f'LPT{n}' for n in range(1, 10))})

_dir_cache: dict[str, tuple[int, list[dict]]] = {}
_cache_lock = threading.Lock()


def natural_key(name: str):
    return [int(part) if part.isdigit() else part.lower() for part in DIGIT_RUN.split(name)]


def clean_path(raw) -> Path | None:
    text = str(raw or '').strip().strip('"\'')
    return Path(text).resolve() if text else None


def scan_entries(directory: Path) -> list[dict]:
    with os.scandir(directory) as iterator:
        entries = [
            {'name': entry.name, 'path': entry.path, 'isDir': entry.is_dir()}
            for entry in iterator
            if entry.name not in IGNORED_NAMES
        ]
    entries.sort(key=lambda entry: (not entry['isDir'], natural_key(entry['name'])))
    return entries


def list_directory(directory: Path) -> list[dict]:
    key = os.path.normcase(str(directory))
    mtime = directory.stat().st_mtime_ns
    with _cache_lock:
        cached = _dir_cache.get(key)
        if cached and cached[0] == mtime:
            return cached[1]
    entries = scan_entries(directory)
    with _cache_lock:
        _dir_cache.pop(key, None)
        _dir_cache[key] = (mtime, entries)
        while len(_dir_cache) > MAX_CACHED_DIRECTORIES:
            _dir_cache.pop(next(iter(_dir_cache)))
    return entries


class CountWalk:
    def __init__(self, budget: int = MAX_COUNT_ENTRIES):
        self.budget = budget
        self.visited = 0
        self.active: set[str] = set()

    def count(self, directory: Path, depth: int = 0) -> tuple[int, int, bool]:
        key = os.path.normcase(os.path.realpath(directory))
        if key in self.active:
            return 0, 0, False
        self.active.add(key)
        try:
            return self._count_entries(directory, depth)
        finally:
            self.active.discard(key)

    def _count_entries(self, directory: Path, depth: int) -> tuple[int, int, bool]:
        try:
            entries = list_directory(directory)
        except OSError:
            return 0, 0, False
        direct = len(entries)
        total = direct
        truncated = False
        self.budget -= direct
        self.visited += direct
        for entry in entries:
            if not entry['isDir']:
                continue
            if self.budget <= 0 or depth >= MAX_COUNT_DEPTH:
                truncated = True
                break
            _, child_total, child_truncated = self.count(Path(entry['path']), depth + 1)
            total += child_total
            truncated = truncated or child_truncated
        return direct, total, truncated or total >= MAX_COUNT_ENTRIES


def count_tree(directory: Path, budget: int = MAX_COUNT_ENTRIES) -> tuple[dict, int]:
    walk = CountWalk(budget)
    direct, total, truncated = walk.count(directory)
    return {'direct': direct, 'total': total, 'truncated': truncated}, walk.visited


def count_listing_only(directory: Path) -> dict:
    try:
        entries = list_directory(directory)
    except OSError:
        return {'direct': 0, 'total': 0, 'truncated': False}
    has_subfolders = any(entry['isDir'] for entry in entries)
    return {'direct': len(entries), 'total': len(entries), 'truncated': has_subfolders}


def count_with_children(directory: Path) -> dict[str, dict]:
    try:
        entries = list_directory(directory)
    except OSError:
        return {str(directory): {'direct': 0, 'total': 0, 'truncated': False}}
    results: dict[str, dict] = {}
    total = len(entries)
    truncated = False
    remaining = MAX_COUNT_REQUEST_ENTRIES - len(entries)
    for entry in entries:
        if not entry['isDir']:
            continue
        child_path = Path(entry['path'])
        if remaining > 0:
            child, visited = count_tree(child_path, min(MAX_COUNT_ENTRIES, remaining))
            remaining -= visited
        else:
            child = count_listing_only(child_path)
        results[str(child_path)] = child
        total += child['total']
        truncated = truncated or child['truncated']
    results[str(directory)] = {
        'direct': len(entries),
        'total': total,
        'truncated': truncated or total >= MAX_COUNT_ENTRIES,
    }
    return results


def handle_list(body: dict) -> tuple[int, dict]:
    directory = clean_path(body.get('path'))
    if not directory or not directory.is_dir():
        return 200, {'success': True, 'missing': True, 'entries': []}
    try:
        return 200, {'success': True, 'path': str(directory), 'entries': list_directory(directory)}
    except OSError as error:
        return 500, {'success': False, 'detail': str(error)}


def handle_count(body: dict) -> tuple[int, dict]:
    directory = clean_path(body.get('path'))
    if not directory or not directory.is_dir():
        return 200, {'success': True, 'missing': True, 'counts': {}}
    return 200, {'success': True, 'counts': count_with_children(directory)}


def handle_open(body: dict) -> tuple[int, dict]:
    target = clean_path(body.get('path'))
    if not target or not target.exists():
        return 404, {'success': False, 'detail': 'not found'}
    try:
        open_with_default_app(target)
        return 200, {'success': True}
    except OSError as error:
        return 500, {'success': False, 'detail': str(error)}



def invalidate_directories(*directories: Path) -> None:
    with _cache_lock:
        for directory in directories:
            _dir_cache.pop(os.path.normcase(str(directory)), None)


def same_path(a: Path, b: Path) -> bool:
    return os.path.normcase(str(a)) == os.path.normcase(str(b))


def is_inside(path: Path, parent: Path) -> bool:
    child_key = os.path.normcase(str(path))
    parent_key = os.path.normcase(str(parent)).rstrip(r'\/')
    return child_key == parent_key or child_key.startswith(parent_key + os.sep)


def valid_name(name: str) -> bool:
    if not name or name in ('.', '..') or name[-1] in ' .':
        return False
    if any(char in INVALID_NAME_CHARS or ord(char) < 32 for char in name):
        return False
    return name.split('.')[0].upper() not in WINDOWS_RESERVED_NAMES


def unique_target(directory: Path, name: str) -> Path:
    target = directory / name
    if not target.exists():
        return target
    source = Path(name)
    stem, suffix = (source.stem, source.suffix) if source.suffix and source.stem else (name, '')
    for number in range(2, MAX_COPY_SUFFIX + 1):
        target = directory / f'{stem} ({number}){suffix}'
        if not target.exists():
            return target
    raise FileExistsError(name)


def copy_entry(source: Path, target: Path) -> None:
    if source.is_dir():
        shutil.copytree(source, target)
    else:
        shutil.copy2(source, target)


def result(source: Path, target: Path | None, ok: bool, detail: str = '') -> dict:
    return {'from': str(source), 'to': str(target) if target else '', 'ok': ok, 'detail': detail}


def source_paths(body: dict) -> list[Path]:
    raw = body.get('paths')
    return [path for path in (clean_path(item) for item in raw) if path] if isinstance(raw, list) else []


def finish(results: list[dict], directories: set[Path]) -> tuple[int, dict]:
    invalidate_directories(*directories)
    return 200, {'success': True, 'results': results}


def handle_create(body: dict) -> tuple[int, dict]:
    directory = clean_path(body.get('dir'))
    name = str(body.get('name') or '').strip()
    content = str(body.get('content') or '')
    if not directory or not directory.is_dir():
        return 404, {'success': False, 'detail': 'not a directory'}
    if not valid_name(name):
        return 200, {'success': True, 'results': [result(directory, None, False, 'invalid_name')]}
    target = directory / name
    try:
        with target.open('x', encoding='utf-8', newline='') as created:
            created.write(content)
    except FileExistsError:
        return finish([result(target, target, False, 'exists')], {directory})
    except OSError as error:
        return finish([result(target, None, False, str(error))], {directory})
    return finish([result(target, target, True)], {directory})


def handle_clipboard_read(body: dict) -> tuple[int, dict]:
    return 200, {'success': True, **read_files()}


def handle_clipboard_write(body: dict) -> tuple[int, dict]:
    mode = 'cut' if body.get('mode') == 'cut' else 'copy'
    paths = [str(path) for path in source_paths(body)]
    return 200, {'success': True, 'written': write_files(paths, mode)}


def rename_entry(source: Path, target: Path) -> None:
    if same_path(source, target):
        temporary = source.with_name(f'{source.name}.{uuid.uuid4().hex[:8]}.rename')
        source.rename(temporary)
        temporary.rename(target)
    else:
        source.rename(target)


def handle_rename(body: dict) -> tuple[int, dict]:
    source = clean_path(body.get('path'))
    name = str(body.get('name') or '').strip()
    if not source or not source.exists():
        return 404, {'success': False, 'detail': 'not found'}
    if not valid_name(name):
        return 200, {'success': True, 'results': [result(source, None, False, 'invalid_name')]}
    target = source.with_name(name)
    if target.name == source.name:
        return 200, {'success': True, 'results': [result(source, source, True)]}
    if target.exists() and not same_path(source, target):
        return finish([result(source, target, False, 'exists')], set())
    try:
        rename_entry(source, target)
        return finish([result(source, target, True)], {source.parent})
    except OSError as error:
        return finish([result(source, target, False, str(error))], {source.parent})


def transfer(body: dict, operation: str) -> tuple[int, dict]:
    destination = clean_path(body.get('dest'))
    if not destination or not destination.is_dir():
        return 404, {'success': False, 'detail': 'not a directory'}
    results, touched = [], {destination}
    for source in source_paths(body):
        if not source.exists():
            results.append(result(source, None, False, 'not found'))
            continue
        if source.is_dir() and is_inside(destination, source):
            results.append(result(source, None, False, 'into_self'))
            continue
        try:
            if operation == 'move':
                target = destination / source.name
                if same_path(source.parent, destination):
                    results.append(result(source, source, True))
                    continue
                if target.exists():
                    results.append(result(source, target, False, 'exists'))
                    continue
                shutil.move(str(source), str(target))
                touched.add(source.parent)
            else:
                target = unique_target(destination, source.name)
                copy_entry(source, target)
            results.append(result(source, target, True))
        except OSError as error:
            results.append(result(source, None, False, str(error)))
    return finish(results, touched)


def handle_copy(body: dict) -> tuple[int, dict]:
    return transfer(body, 'copy')


def handle_move(body: dict) -> tuple[int, dict]:
    return transfer(body, 'move')


def handle_duplicate(body: dict) -> tuple[int, dict]:
    results, touched = [], set()
    for source in source_paths(body):
        if not source.exists():
            results.append(result(source, None, False, 'not found'))
            continue
        try:
            target = unique_target(source.parent, source.name)
            copy_entry(source, target)
            touched.add(source.parent)
            results.append(result(source, target, True))
        except OSError as error:
            results.append(result(source, None, False, str(error)))
    return finish(results, touched)


def handle_delete(body: dict) -> tuple[int, dict]:
    results, touched = [], set()
    for source in source_paths(body):
        if not source.exists():
            results.append(result(source, None, False, 'not found'))
            continue
        recycled = send_to_recycle_bin(str(source)) and not source.exists()
        touched.add(source.parent)
        results.append(result(source, None, recycled, '' if recycled else 'recycle_failed'))
    return finish(results, touched)


def probe_existing_path(path: Path) -> bool | None:
    for candidate in (path, *path.parents):
        swapped_name = candidate.name.swapcase()
        if not candidate.name or swapped_name == candidate.name or not candidate.exists():
            continue
        swapped = candidate.with_name(swapped_name)
        try:
            return not (swapped.exists() and os.path.samefile(candidate, swapped))
        except OSError:
            return None
    return None


def probe_temporary_directory() -> bool:
    with tempfile.TemporaryDirectory() as directory:
        probe = Path(directory) / 'CaseProbe'
        probe.touch()
        return not (Path(directory) / 'caseprobe').exists()


def filesystem_case_sensitive(sample: Path | None = None) -> bool:
    result = probe_existing_path(sample) if sample else None
    return probe_temporary_directory() if result is None else result


def handle_platform(body: dict) -> tuple[int, dict]:
    return 200, {
        'success': True,
        'caseSensitive': filesystem_case_sensitive(clean_path(body.get('path'))),
        'backslashSeparator': os.sep == '\\' or os.altsep == '\\',
    }


def modification_stamp(raw) -> str:
    path = clean_path(raw)
    try:
        return str(path.stat().st_mtime_ns) if path else ''
    except OSError:
        return ''


def identity_of(info: os.stat_result) -> str:
    return f'{info.st_dev}:{info.st_ino}:{info.st_size}:{info.st_mtime_ns}'


def file_identity(raw) -> str:
    path = clean_path(raw)
    try:
        return identity_of(path.stat()) if path and path.is_file() else ''
    except OSError:
        return ''


def string_list(raw) -> list[str]:
    return [item for item in raw if isinstance(item, str)] if isinstance(raw, list) else []


def handle_stamps(body: dict) -> tuple[int, dict]:
    paths = string_list(body.get('paths'))
    response = {'success': True, 'stamps': {item: modification_stamp(item) for item in paths}}
    if body.get('identities'):
        response['identities'] = {item: file_identity(item) for item in paths}
    return 200, response


def find_by_identity(identity: str, roots: list[Path]) -> str:
    _, _, size, mtime = identity.split(':')
    budget = MAX_LOCATE_ENTRIES
    pending = list(roots)
    while pending and budget > 0:
        try:
            with os.scandir(pending.pop()) as iterator:
                for entry in iterator:
                    budget -= 1
                    if entry.name in IGNORED_NAMES:
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        pending.append(Path(entry.path))
                        continue
                    shallow = entry.stat(follow_symlinks=False)
                    if str(shallow.st_size) == size and str(shallow.st_mtime_ns) == mtime and identity_of(os.stat(entry.path)) == identity:
                        return entry.path
        except OSError:
            continue
    return ''


def handle_locate(body: dict) -> tuple[int, dict]:
    identity = str(body.get('identity') or '')
    roots = [path for path in (clean_path(item) for item in string_list(body.get('roots'))) if path and path.is_dir()]
    if identity.count(':') != 3 or not roots:
        return 200, {'success': True, 'path': ''}
    return 200, {'success': True, 'path': find_by_identity(identity, roots)}


ROUTES = {
    'stamps': handle_stamps,
    'locate': handle_locate,
    'platform': handle_platform,
    'list': handle_list,
    'count': handle_count,
    'open': handle_open,
    'create': handle_create,
    'clipboard-read': handle_clipboard_read,
    'clipboard-write': handle_clipboard_write,
    'rename': handle_rename,
    'copy': handle_copy,
    'move': handle_move,
    'duplicate': handle_duplicate,
    'delete': handle_delete,
}


def read_body(handler) -> dict:
    length = int(handler.headers.get('Content-Length') or 0)
    if length <= 0:
        return {}
    try:
        data = json.loads(handler.rfile.read(length).decode('utf-8'))
        return data if isinstance(data, dict) else {}
    except (ValueError, UnicodeDecodeError):
        return {}


def handle_workspace_request(handler, clean_path_text: str, method: str) -> bool:
    if method != 'POST' or not clean_path_text.startswith(ROUTE_PREFIX):
        return False
    route = ROUTES.get(clean_path_text[len(ROUTE_PREFIX):])
    if not route:
        return False
    rejected = rejection_reason(handler.headers)
    if rejected:
        status, data = 403, {'success': False, 'detail': f'forbidden_{rejected}'}
    else:
        try:
            status, data = route(read_body(handler))
        except Exception as error:
            status, data = 500, {'success': False, 'detail': str(error) or type(error).__name__}
    payload = json.dumps(data, ensure_ascii=False).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)
    return True
