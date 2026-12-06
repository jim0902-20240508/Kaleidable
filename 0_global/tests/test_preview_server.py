import http.client
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.preview import server as preview_server
from server.preview.server import LiveReloadServer, load_project_api_module

SLOW_API = '''
import time
time.sleep(0.1)
LOADED = []
LOADED.append(1)
PRELOADED = []


def preload():
    PRELOADED.append(1)
'''


class ProjectApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.api = self.root / 'api.py'
        self.api.write_text(SLOW_API, encoding='utf-8')

    def test_concurrent_requests_share_one_module(self):
        modules = []
        threads = [threading.Thread(target=lambda: modules.append(load_project_api_module(self.api))) for _ in range(6)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(modules), 6)
        self.assertEqual(len({id(module) for module in modules}), 1)

    def test_preload_uses_the_same_module(self):
        server = LiveReloadServer(self.root, '')
        server.load_api(self.api)
        self.assertEqual(load_project_api_module(self.api).PRELOADED, [1])

    def test_preload_without_api_does_nothing(self):
        self.api.unlink()
        LiveReloadServer(self.root, '').preload_api()


class RootRedirectTest(unittest.TestCase):
    def get(self, preview_rel_url, path):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ('index.html', 'preview.html'):
                (root / name).write_text('<html><head></head><body></body></html>', encoding='utf-8')
            server = LiveReloadServer(root, preview_rel_url)
            self.assertTrue(server.start())
            try:
                connection = http.client.HTTPConnection('127.0.0.1', server.port, timeout=5)
                connection.request('GET', path)
                response = connection.getresponse()
                body = response.read().decode('utf-8')
                connection.close()
                return response.status, response.getheader('Location'), body
            finally:
                server.stop()

    def test_root_redirects_to_preview_page(self):
        for page in ('index.html', 'preview.html'):
            with self.subTest(page=page):
                self.assertEqual(self.get(page, '/')[:2], (302, f'/{page}'))

    def test_preview_page_is_served_with_importmap(self):
        for page in ('index.html', 'preview.html'):
            with self.subTest(page=page):
                status, location, body = self.get(page, f'/{page}')
                self.assertEqual((status, location), (200, None))
                self.assertIn('@preact/signals', body)

    def test_index_redirects_when_preview_is_another_page(self):
        self.assertEqual(self.get('preview.html', '/index.html')[:2], (302, '/preview.html'))


class HoldRequestsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        (root / 'index.html').write_text('<html><head></head><body></body></html>', encoding='utf-8')
        self.server = LiveReloadServer(root, 'index.html')

    def test_requests_wait_until_released(self):
        self.server.hold_requests()
        self.assertTrue(self.server.start())
        self.addCleanup(self.server.stop)
        finished = []

        def request():
            connection = http.client.HTTPConnection('127.0.0.1', self.server.port, timeout=5)
            connection.request('GET', '/index.html')
            finished.append(connection.getresponse().status)

        thread = threading.Thread(target=request)
        thread.start()
        time.sleep(0.2)
        self.assertEqual(finished, [])
        self.assertEqual(self.server.api_write_state()[0], 1)
        self.server.release_requests()
        thread.join(5)
        self.assertEqual(finished, [200])
        self.assertEqual(self.server.api_write_state()[0], 0)

    def test_requests_are_not_held_by_default(self):
        self.assertTrue(self.server.released.is_set())

    def test_queue_accepts_many_connections(self):
        self.assertGreaterEqual(preview_server.CustomHTTPServer.request_queue_size, 128)


if __name__ == '__main__':
    unittest.main()
