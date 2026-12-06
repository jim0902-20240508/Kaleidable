import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.sources import api as config_api
from tests.test_workspace_api import LOCAL, FakeHandler

LISTS = {'settings': [{'path': 'D:/a.yaml', 'enabled': True}], 'locales': [], 'hotkeys': []}


def request(route: str, body: dict, project_root, headers=LOCAL) -> FakeHandler:
    handler = FakeHandler(headers, body)
    assert config_api.handle_config_request(handler, route, 'POST', project_root)
    return handler


class ConfigApiTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)

    def tearDown(self):
        self.directory.cleanup()

    def test_missing_file_reports_not_exists(self):
        handler = request(config_api.READ_ROUTE, {}, self.root)
        self.assertEqual((handler.status, handler.json()), (200, {'success': True, 'exists': False}))

    def test_save_then_read(self):
        saved = request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'ja'}, self.root)
        self.assertEqual(saved.status, 200)
        stored = json.loads((self.root / config_api.FILE_NAME).read_text(encoding='utf-8'))
        self.assertEqual(stored, {'language': 'ja', 'lists': LISTS})
        self.assertEqual(list(stored), ['language', 'lists'])
        self.assertFalse((self.root / f'{config_api.FILE_NAME}.tmp').exists())
        handler = request(config_api.READ_ROUTE, {}, self.root)
        self.assertEqual(handler.json(), {'success': True, 'exists': True, 'language': 'ja', 'lists': LISTS, 'pinnedTabs': None})

    def test_workspaces_are_saved_in_lists_and_kept_in_place_when_omitted(self):
        workspaces = [{'path': 'D:/work', 'enabled': True}]
        ordered = {'locales': [], 'settings': [], 'hotkeys': [], 'workspaces': workspaces, 'formats': []}
        request(config_api.SAVE_ROUTE, {'lists': ordered, 'language': 'ja'}, self.root)
        self.assertEqual(request(config_api.READ_ROUTE, {}, self.root).json()['lists'], ordered)
        without = {key: value for key, value in ordered.items() if key != 'workspaces'}
        request(config_api.SAVE_ROUTE, {'lists': without, 'language': 'en'}, self.root)
        stored = json.loads((self.root / config_api.FILE_NAME).read_text(encoding='utf-8'))
        self.assertEqual(list(stored['lists'].items()), list(ordered.items()))
        request(config_api.SAVE_ROUTE, {'lists': {**without, 'workspaces': []}, 'language': 'en'}, self.root)
        self.assertEqual(request(config_api.READ_ROUTE, {}, self.root).json()['lists']['workspaces'], [])

    def test_old_top_level_workspaces_move_into_lists(self):
        workspaces = [{'path': 'D:/work', 'enabled': True}]
        (self.root / config_api.FILE_NAME).write_text(json.dumps({'lists': LISTS, 'language': 'ja', 'workspaces': workspaces}), encoding='utf-8')
        self.assertEqual(request(config_api.READ_ROUTE, {}, self.root).json()['lists'], {**LISTS, 'workspaces': workspaces})
        request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'ja'}, self.root)
        stored = json.loads((self.root / config_api.FILE_NAME).read_text(encoding='utf-8'))
        self.assertEqual(stored, {'language': 'ja', 'lists': {**LISTS, 'workspaces': workspaces}})

    def test_pinned_tabs_are_saved_last_and_kept_when_omitted(self):
        request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'ja', 'pinnedTabs': ['D:/a.csv']}, self.root)
        request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'en'}, self.root)
        stored = json.loads((self.root / config_api.FILE_NAME).read_text(encoding='utf-8'))
        self.assertEqual((list(stored), stored['pinnedTabs']), (['language', 'lists', 'pinnedTabs'], ['D:/a.csv']))
        request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'en', 'pinnedTabs': []}, self.root)
        self.assertEqual(request(config_api.READ_ROUTE, {}, self.root).json()['pinnedTabs'], [])

    def test_rejects_invalid_workspaces_and_pinned_tabs(self):
        for body in ({'lists': {**LISTS, 'workspaces': 'D:/work'}, 'language': 'ja'}, {'lists': LISTS, 'language': 'ja', 'pinnedTabs': [1]}):
            handler = request(config_api.SAVE_ROUTE, body, self.root)
            self.assertEqual((handler.status, handler.json()['detail']), (400, 'invalid_body'))

    def test_invalid_file_is_reported_and_kept(self):
        path = self.root / config_api.FILE_NAME
        path.write_text('{broken', encoding='utf-8')
        handler = request(config_api.READ_ROUTE, {}, self.root)
        self.assertEqual(handler.status, 422)
        self.assertTrue(handler.json()['detail'].startswith('invalid_file'))
        self.assertEqual(path.read_text(encoding='utf-8'), '{broken')
        path.write_text('[1]', encoding='utf-8')
        self.assertEqual(request(config_api.READ_ROUTE, {}, self.root).status, 422)

    def test_read_drops_fields_with_wrong_types(self):
        (self.root / config_api.FILE_NAME).write_text(json.dumps({'lists': [1], 'language': 1}), encoding='utf-8')
        data = request(config_api.READ_ROUTE, {}, self.root).json()
        self.assertEqual((data['lists'], data['language']), (None, None))

    def test_concurrent_saves_leave_valid_file_without_temporaries(self):
        import threading
        errors = []

        def save(language):
            handler = request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': language}, self.root)
            if handler.status != 200:
                errors.append(handler.json())

        threads = [threading.Thread(target=save, args=(f'lang{index}',)) for index in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(errors, [])
        stored = json.loads((self.root / config_api.FILE_NAME).read_text(encoding='utf-8'))
        self.assertTrue(stored['language'].startswith('lang'))
        self.assertEqual([path.name for path in self.root.iterdir()], [config_api.FILE_NAME])

    def test_rejects_invalid_body(self):
        handler = request(config_api.SAVE_ROUTE, {'lists': [], 'language': 'ja'}, self.root)
        self.assertEqual((handler.status, handler.json()['detail']), (400, 'invalid_body'))
        self.assertFalse((self.root / config_api.FILE_NAME).exists())

    def test_rejects_foreign_origin(self):
        headers = {**LOCAL, 'Origin': 'http://evil.example'}
        handler = request(config_api.SAVE_ROUTE, {'lists': LISTS, 'language': 'ja'}, self.root, headers)
        self.assertEqual(handler.status, 403)
        self.assertFalse((self.root / config_api.FILE_NAME).exists())

    def test_without_project_root(self):
        self.assertEqual(request(config_api.READ_ROUTE, {}, None).status, 404)

    def test_other_routes_are_not_handled(self):
        handler = FakeHandler(LOCAL, {})
        self.assertFalse(config_api.handle_config_request(handler, '/api/config/other', 'POST', self.root))
        self.assertFalse(config_api.handle_config_request(handler, config_api.READ_ROUTE, 'GET', self.root))


if __name__ == '__main__':
    unittest.main()
