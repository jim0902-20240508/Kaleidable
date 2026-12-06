import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.files import api as workspace_api
from server.headings import api as outline_api
from server.preview.request_guard import rejection_reason
from server.system import file_clipboard

LOCAL = {'Content-Type': 'application/json', 'Host': '127.0.0.1:8765', 'Origin': 'http://127.0.0.1:8765'}


class FakeHandler:
    def __init__(self, headers: dict, body: dict | str):
        raw = body if isinstance(body, str) else json.dumps(body)
        self.headers = {**headers, 'Content-Length': str(len(raw.encode('utf-8')))}
        self.rfile = io.BytesIO(raw.encode('utf-8'))
        self.wfile = io.BytesIO()
        self.status = None

    def send_response(self, status):
        self.status = status

    def send_header(self, *_):
        pass

    def end_headers(self):
        pass

    def json(self) -> dict:
        return json.loads(self.wfile.getvalue().decode('utf-8'))


class RequestGuardTest(unittest.TestCase):
    def test_accepts_same_origin_json(self):
        self.assertIsNone(rejection_reason(LOCAL))
        self.assertIsNone(rejection_reason({'Content-Type': 'application/json; charset=utf-8', 'Host': 'localhost:8765'}))

    def test_rejects_cross_site_requests(self):
        cases = {
            'content_type': {**LOCAL, 'Content-Type': 'text/plain'},
            'origin': {**LOCAL, 'Origin': 'https://evil.example'},
            'host': {**LOCAL, 'Host': 'evil.example:8765', 'Origin': 'http://evil.example:8765'},
        }
        for reason, headers in cases.items():
            with self.subTest(reason=reason):
                self.assertEqual(rejection_reason(headers), reason)

    def test_missing_folder_is_reported_without_error_status(self):
        with tempfile.TemporaryDirectory() as folder:
            missing = str(Path(folder) / 'gone')
            for route in ('list', 'count'):
                with self.subTest(route=route):
                    handler = FakeHandler(LOCAL, {'path': missing})
                    self.assertTrue(workspace_api.handle_workspace_request(handler, f'/api/workspace/{route}', 'POST'))
                    self.assertEqual((handler.status, handler.json()['missing']), (200, True))

    def test_workspace_route_refuses_cross_site_delete(self):
        with tempfile.TemporaryDirectory() as folder:
            victim = Path(folder) / 'keep.txt'
            victim.write_text('x', encoding='utf-8')
            handler = FakeHandler({**LOCAL, 'Content-Type': 'text/plain', 'Origin': 'https://evil.example'}, {'paths': [str(victim)]})
            self.assertTrue(workspace_api.handle_workspace_request(handler, '/api/workspace/delete', 'POST'))
            self.assertEqual((handler.status, handler.json()['detail']), (403, 'forbidden_content_type'))
            self.assertTrue(victim.exists())

    def test_outline_route_refuses_foreign_origin(self):
        handler = FakeHandler({**LOCAL, 'Origin': 'https://evil.example'}, {'path': 'x', 'expected': '', 'edits': []})
        self.assertTrue(outline_api.handle_outline_request(handler, '/api/outline/edit', 'POST'))
        self.assertEqual(handler.status, 403)

    def test_unexpected_errors_return_json(self):
        handler = FakeHandler(LOCAL, {'paths': ['x']})
        with mock.patch.dict(workspace_api.ROUTES, {'copy': lambda body: (_ for _ in ()).throw(ValueError('boom'))}):
            workspace_api.handle_workspace_request(handler, '/api/workspace/copy', 'POST')
        self.assertEqual((handler.status, handler.json()), (500, {'success': False, 'detail': 'boom'}))


class PlatformTest(unittest.TestCase):
    def test_reports_path_rule_of_server(self):
        for sensitive in (True, False):
            with self.subTest(sensitive=sensitive), mock.patch.object(workspace_api, 'filesystem_case_sensitive', return_value=sensitive):
                handler = FakeHandler(LOCAL, {})
                workspace_api.handle_workspace_request(handler, '/api/workspace/platform', 'POST')
                data = handler.json()
                self.assertEqual((handler.status, data['caseSensitive']), (200, sensitive))
                self.assertEqual(data['backslashSeparator'], workspace_api.os.sep == '\\')

    def test_probe_matches_current_filesystem(self):
        with tempfile.TemporaryDirectory() as directory:
            sample = Path(directory) / 'Sample.csv'
            sample.touch()
            independent = not (Path(directory) / 'sAMPLE.CSV').exists()
            self.assertEqual(workspace_api.probe_temporary_directory(), independent)
            self.assertEqual(workspace_api.filesystem_case_sensitive(sample), independent)
            self.assertEqual(workspace_api.probe_existing_path(Path(directory) / 'missing' / '123'), independent)

    def test_probe_falls_back_when_no_letters_to_swap(self):
        with mock.patch.object(workspace_api, 'probe_temporary_directory', return_value=True):
            self.assertTrue(workspace_api.filesystem_case_sensitive(Path('/')))

    def test_request_passes_sample_path(self):
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(workspace_api, 'filesystem_case_sensitive', return_value=False) as probe:
            handler = FakeHandler(LOCAL, {'path': directory})
            workspace_api.handle_workspace_request(handler, '/api/workspace/platform', 'POST')
            self.assertEqual(probe.call_args.args[0], Path(directory).resolve())


class NameTest(unittest.TestCase):
    def test_valid_names(self):
        for name in ('a.txt', 'CONFIG', 'console.log', 'notes (2).md'):
            with self.subTest(name=name):
                self.assertTrue(workspace_api.valid_name(name))

    def test_invalid_names(self):
        for name in ('', '.', '..', 'a/b', 'a\\b', 'a\0b', 'tab\tname', 'trailing.', 'trailing ', 'CON', 'nul.txt', 'COM3', 'lpt9.md'):
            with self.subTest(name=repr(name)):
                self.assertFalse(workspace_api.valid_name(name))


class CreateTest(unittest.TestCase):
    def request(self, route: str, body: dict) -> dict:
        handler = FakeHandler(LOCAL, body)
        self.assertTrue(workspace_api.handle_workspace_request(handler, f'/api/workspace/{route}', 'POST'))
        return handler.json()

    def test_creates_empty_file_without_overwriting(self):
        with tempfile.TemporaryDirectory() as folder:
            first = self.request('create', {'dir': folder, 'name': 'new.md'})['results'][0]
            self.assertTrue(first['ok'])
            self.assertEqual(Path(first['to']).read_bytes(), b'')
            Path(first['to']).write_text('keep', encoding='utf-8')
            again = self.request('create', {'dir': folder, 'name': 'new.md'})['results'][0]
            self.assertEqual((again['ok'], again['detail']), (False, 'exists'))
            self.assertEqual(Path(first['to']).read_text(encoding='utf-8'), 'keep')

    def test_creates_file_with_initial_content(self):
        with tempfile.TemporaryDirectory() as folder:
            made = self.request('create', {'dir': folder, 'name': 'data.csv', 'content': 'name\n'})['results'][0]
            self.assertEqual(Path(made['to']).read_bytes(), b'name\n')

    def test_locates_moved_file_by_identity(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            (root / 'inner').mkdir()
            original = root / 'a.md'
            original.write_text('x', encoding='utf-8')
            decoy = root / 'b.md'
            decoy.write_text('x', encoding='utf-8')
            identity = self.request('stamps', {'paths': [str(original)], 'identities': True})['identities'][str(original)]
            original.rename(root / 'inner' / 'moved.md')
            found = self.request('locate', {'identity': identity, 'roots': [folder]})['path']
            self.assertEqual(Path(found), root / 'inner' / 'moved.md')
            self.assertEqual(self.request('locate', {'identity': identity, 'roots': []})['path'], '')
            self.assertEqual(self.request('stamps', {'paths': [str(original)], 'identities': True})['identities'][str(original)], '')

    def test_rejects_names_with_separators(self):
        with tempfile.TemporaryDirectory() as folder:
            outcome = self.request('create', {'dir': folder, 'name': '../out.md'})['results'][0]
            self.assertEqual(outcome['detail'], 'invalid_name')

    def test_clipboard_routes_pass_paths_and_mode(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(workspace_api, 'write_files', return_value=True) as write:
            self.assertTrue(self.request('clipboard-write', {'paths': [folder], 'mode': 'cut'})['written'])
            self.assertEqual(write.call_args.args, ([str(Path(folder).resolve())], 'cut'))
        found = {'supported': True, 'mode': 'copy', 'paths': ['x']}
        with mock.patch.object(workspace_api, 'read_files', return_value=found):
            self.assertEqual(self.request('clipboard-read', {}), {'success': True, **found})


class ClipboardFormatTest(unittest.TestCase):
    def test_drop_files_payload(self):
        payload = file_clipboard.drop_files_payload(['a', '檔'])
        self.assertEqual(payload[:20], bytes([20]) + bytes(15) + bytes([1, 0, 0, 0]))
        self.assertEqual(payload[20:].decode('utf-16-le'), 'a\0檔\0\0')

    def test_linux_uri_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder).resolve() / 'a b.md')
            text = file_clipboard.format_file_uris([path], 'cut', file_clipboard.GNOME_TYPE)
            self.assertTrue(text.startswith('cut\nfile://'))
            self.assertEqual(file_clipboard.parse_file_uris(text), [path])


class CountCapTest(unittest.TestCase):
    def test_request_budget_limits_total_scan(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for index in range(4):
                sub = root / f'd{index}'
                (sub / 'inner').mkdir(parents=True)
                for file_index in range(600):
                    (sub / f'{file_index}.txt').touch()
            (root / 'flat').mkdir()
            (root / 'flat' / 'a.txt').touch()
            with mock.patch.object(workspace_api, 'MAX_COUNT_REQUEST_ENTRIES', 1500):
                counts = {Path(path).name: value for path, value in workspace_api.count_with_children(root).items()}
        self.assertEqual(counts['d0'], {'direct': 601, 'total': 601, 'truncated': False})
        self.assertTrue(counts['d3']['truncated'])
        self.assertEqual(counts['d3']['direct'], 601)
        self.assertEqual(counts['flat'], {'direct': 1, 'total': 1, 'truncated': False})
        self.assertTrue(counts[root.name]['truncated'])


class TempCleanupTest(unittest.TestCase):
    def test_failed_replace_removes_temporary_file(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'note.md'
            target.write_text('# A\n', encoding='utf-8')
            with mock.patch.object(outline_api.os, 'replace', side_effect=PermissionError('locked')):
                with self.assertRaises(PermissionError):
                    outline_api.apply_edit_request({'path': str(target), 'expected': '# A\n', 'edits': [{'start': 0, 'end': 1, 'lines': ['# 1 A']}]})
            self.assertEqual(sorted(path.name for path in Path(folder).iterdir()), ['note.md'])


if __name__ == '__main__':
    unittest.main()
