import json
import os
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.desktop import instance, shell
from server.preview.server import LiveReloadServer
from server.sources import api as config_api
from server.system import paths


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


class HandOverTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.port = free_port()
        self.server = LiveReloadServer(Path(self.folder.name), 'index.html', fixed_port=self.port)
        self.server.app_name = 'Demo'
        self.assertTrue(self.server.start())

    def tearDown(self):
        self.server.stop()
        self.folder.cleanup()

    def test_probe_matches_app_name_only(self):
        self.assertTrue(instance.is_running(self.port, 'Demo'))
        self.assertFalse(instance.is_running(self.port, 'Other'))
        self.assertFalse(instance.is_running(free_port(), 'Demo'))

    def test_hand_over_queues_only_existing_files(self):
        note = Path(self.folder.name) / 'note.md'
        note.write_text('x', encoding='utf-8')
        self.assertTrue(instance.hand_over(self.port, [str(note), str(Path(self.folder.name) / 'missing.md')]))
        queued = [json.loads(message[len('open:'):]) for message in self.server.pending_messages]
        self.assertEqual(queued, [str(note.resolve())])

    def test_hand_over_reaches_connected_window(self):
        window = self.server.add_client()
        note = Path(self.folder.name) / 'note.md'
        note.write_text('x', encoding='utf-8')
        instance.hand_over(self.port, [str(note)])
        self.assertEqual(window.get_nowait(), f'open:{json.dumps(str(note.resolve()), ensure_ascii=False)}')
        self.assertEqual(self.server.pending_messages, [])


class ConfigLocationTest(unittest.TestCase):
    def test_lists_file_follows_config_dir(self):
        with tempfile.TemporaryDirectory() as project, tempfile.TemporaryDirectory() as data:
            self.assertEqual(config_api.config_file(Path(project)), Path(project) / 'config-lists.json')
            with mock.patch.dict(os.environ, {paths.CONFIG_ENV: data}):
                self.assertEqual(config_api.config_file(Path(project)), Path(data) / 'config-lists.json')
                config_api.save_config(Path(project), {'language': 'zh-TW', 'lists': {}})
                self.assertTrue((Path(data) / 'config-lists.json').is_file())
                self.assertFalse((Path(project) / 'config-lists.json').exists())

    def test_launch_url_carries_resolved_paths(self):
        url = shell.launch_url('http://127.0.0.1:8821/index.html', ['a b.md'])
        self.assertTrue(url.startswith('http://127.0.0.1:8821/index.html?open='))
        self.assertIn('a+b.md', url)
        self.assertEqual(shell.launch_url('http://x/', []), 'http://x/')


if __name__ == '__main__':
    unittest.main()
