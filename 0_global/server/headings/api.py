import json
import os
import time
from pathlib import Path

from ..preview.request_guard import rejection_reason

ROUTE = '/api/outline/edit'
UTF8_BOM = b'\xef\xbb\xbf'


class EditError(Exception):
    def __init__(self, detail: str, status: int = 400):
        super().__init__(detail)
        self.detail = detail
        self.status = status


def split_source(text: str) -> tuple[list[str], bool]:
    lines = text.replace('\r\n', '\n').split('\n')
    final_newline = len(lines) > 1 and lines[-1] == ''
    if final_newline:
        lines.pop()
    return lines, final_newline


def normalize_edits(raw, line_count: int) -> list[dict]:
    if not isinstance(raw, list):
        raise EditError('invalid_edits')
    edits = []
    for item in raw:
        try:
            start, end = int(item['start']), int(item['end'])
            new_lines = [str(line) for line in item['lines']]
        except (KeyError, TypeError, ValueError):
            raise EditError('invalid_edits')
        if any('\n' in line or '\r' in line for line in new_lines):
            raise EditError('invalid_edits')
        edits.append({'start': start, 'end': end, 'lines': new_lines})
    edits.sort(key=lambda edit: (edit['start'], edit['end']))
    previous_end = 0
    for edit in edits:
        if edit['start'] < previous_end or edit['start'] > edit['end'] or edit['end'] > line_count:
            raise EditError('invalid_edits')
        previous_end = edit['end']
    return edits


def apply_line_edits(lines: list[str], edits: list[dict]) -> list[str]:
    result = list(lines)
    for edit in reversed(edits):
        result[edit['start']:edit['end']] = edit['lines']
    return result


def decode_file(data: bytes) -> tuple[str, bool]:
    has_bom = data.startswith(UTF8_BOM)
    try:
        return (data[len(UTF8_BOM):] if has_bom else data).decode('utf-8'), has_bom
    except UnicodeDecodeError:
        raise EditError('encoding', 415)


def dominant_eol(text: str) -> str:
    crlf = text.count('\r\n')
    return '\r\n' if crlf > text.count('\n') - crlf else '\n'


def write_file_directly(target: Path, expected: str, edits_raw) -> dict:
    text, has_bom = decode_file(target.read_bytes())
    if text.replace('\r\n', '\n') != expected.lstrip('﻿').replace('\r\n', '\n'):
        raise EditError('conflict', 409)
    eol = dominant_eol(text)
    lines, final_newline = split_source(text)
    new_lines = apply_line_edits(lines, normalize_edits(edits_raw, len(lines)))
    output = eol.join(new_lines) + (eol if final_newline else '')
    replace_atomically(target, (UTF8_BOM if has_bom else b'') + output.encode('utf-8'))
    return {'success': True}


def replace_atomically(target: Path, data: bytes) -> None:
    temporary = target.with_name(f'.{target.name}.{time.time_ns()}.tmp')
    try:
        temporary.write_bytes(data)
        os.replace(temporary, target)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def apply_edit_request(data: dict) -> dict:
    raw_path = str(data.get('path') or '').strip().strip('"\'')
    target = Path(raw_path)
    if not raw_path or not target.is_file():
        raise EditError('not_found', 404)
    return write_file_directly(target, str(data.get('expected') or ''), data.get('edits'))


def read_body(handler) -> dict:
    length = int(handler.headers.get('Content-Length') or 0)
    if length <= 0:
        return {}
    try:
        data = json.loads(handler.rfile.read(length).decode('utf-8'))
        return data if isinstance(data, dict) else {}
    except (ValueError, UnicodeDecodeError):
        return {}


def send_json(handler, status: int, data: dict) -> None:
    payload = json.dumps(data, ensure_ascii=False).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)


def handle_outline_request(handler, clean_path_text: str, method: str) -> bool:
    if method != 'POST' or clean_path_text != ROUTE:
        return False
    rejected = rejection_reason(handler.headers)
    if rejected:
        send_json(handler, 403, {'success': False, 'detail': f'forbidden_{rejected}'})
        return True
    try:
        send_json(handler, 200, apply_edit_request(read_body(handler)))
    except EditError as error:
        send_json(handler, error.status, {'success': False, 'detail': error.detail})
    except Exception as error:
        send_json(handler, 500, {'success': False, 'detail': str(error) or type(error).__name__})
    return True
