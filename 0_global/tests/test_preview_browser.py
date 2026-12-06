import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.preview import browser

URL = 'http://127.0.0.1:8811/index.html'


class WebAppIdTest(unittest.TestCase):
    def test_id_is_32_letters_a_to_p(self):
        app_id = browser.web_app_id(URL)
        self.assertEqual(len(app_id), 32)
        self.assertTrue(set(app_id) <= set('abcdefghijklmnop'))

    def test_id_differs_by_url(self):
        self.assertNotEqual(browser.web_app_id(URL), browser.web_app_id('http://127.0.0.1:8812/index.html'))


class AppWindowArgsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        patcher = mock.patch.dict(browser.USER_DATA_DIRS, {'chrome': self.temp.name})
        patcher.start()
        self.addCleanup(patcher.stop)

    def install(self, profile):
        os.makedirs(os.path.join(self.temp.name, profile, 'Web Applications', 'Manifest Resources', browser.web_app_id(URL)))

    def test_not_installed_uses_app_url(self):
        args = browser.build_app_window_args('C:/x/chrome.exe', URL, 380, 850, False)
        self.assertEqual(args, ['C:/x/chrome.exe', f'--app={URL}', '--window-size=380,850'])

    def test_installed_uses_app_id_and_profile(self):
        self.install('Profile 1')
        args = browser.build_app_window_args('C:/x/chrome.exe', URL, 380, 850, True)
        self.assertEqual(args, ['C:/x/chrome.exe', '--profile-directory=Profile 1', f'--app-id={browser.web_app_id(URL)}', '--start-maximized', '--window-position=0,0'])

    def test_saved_bounds_replace_default_position(self):
        args = browser.build_app_window_args('C:/x/chrome.exe', URL, 380, 850, True, [2100, 100, 1000, 700])
        self.assertEqual(args, ['C:/x/chrome.exe', f'--app={URL}', '--start-maximized', '--window-position=2100,100', '--window-size=1000,700'])
        self.install('Default')
        args = browser.build_app_window_args('C:/x/chrome.exe', URL, 380, 850, False, [10, 20, 300, 400])
        self.assertEqual(args[2:], [f'--app-id={browser.web_app_id(URL)}', '--window-position=10,20', '--window-size=300,400'])

    def test_unknown_browser_uses_app_url(self):
        self.install('Default')
        args = browser.build_app_window_args('C:/x/opera.exe', URL, 380, 850, False)
        self.assertIn(f'--app={URL}', args)


if __name__ == '__main__':
    unittest.main()
