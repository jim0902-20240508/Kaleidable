import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.build import keys, tui
from server.system import paths, trash


class PathsTest(unittest.TestCase):
    def test_defaults_to_home(self):
        with mock.patch.dict(os.environ, {paths.DEV_MODULES_ENV: ''}):
            self.assertEqual(paths.packages_dir(), Path.home() / '.dev_modules' / 'node_modules')

    def test_environment_overrides_location(self):
        with mock.patch.dict(os.environ, {paths.DEV_MODULES_ENV: 'custom'}):
            self.assertEqual(paths.dev_modules_root(), Path('custom'))

    def test_build_environment_puts_packages_first_once(self):
        packages = str(paths.packages_dir())
        with mock.patch.dict(os.environ, {'NODE_PATH': os.pathsep.join(['other', packages])}):
            paths.inject_build_environment()
            self.assertEqual(os.environ['NODE_PATH'].split(os.pathsep), [packages, 'other'])


class TrashTest(unittest.TestCase):
    def test_reports_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertFalse(trash.send_to_recycle_bin(str(Path(folder) / 'missing')))


class MenuKeyTest(unittest.TestCase):
    def press(self, first, rest):
        pending = list(rest)
        with mock.patch.object(keys, 'has_key', lambda: bool(pending)), mock.patch.object(keys, 'read_key', lambda: pending.pop(0)):
            return tui.handle_key(first, 0, 3, True)

    def test_windows_arrows(self):
        self.assertEqual(self.press('\xe0', 'P'), ('CHANGE_INDEX', 1))

    def test_terminal_arrows(self):
        self.assertEqual(self.press('\x1b', '[A'), ('CHANGE_INDEX', 2))
        self.assertEqual(self.press('\x1b', '[B'), ('CHANGE_INDEX', 1))

    def test_shift_tab_and_escape(self):
        self.assertEqual(self.press('\x1b', '[Z'), ('PREVIEW', 0))
        self.assertEqual(self.press('\x1b', ''), ('BACK', 0))


if __name__ == '__main__':
    unittest.main()
