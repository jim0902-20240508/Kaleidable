import contextlib
import io
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.build import compiler

OLD_NS = time.time_ns() - 60 * 1_000_000_000


class SkipUnchangedTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.lock = self.root / 'pnpm-lock.yaml'
        self.write(self.lock, 'lock')
        self.write(self.root / 'part.js', 'export const part = 1;')
        self.write(self.root / 'entry.js', "import { part } from './part.js'; console.log(part);")
        self.item = {'entry': 'entry.js', 'output': 'out/bundle.js', 'format': 'esm'}
        self.output = self.root / 'out' / 'bundle.js'
        self.record = self.root / 'out' / 'bundle.js.build.json'
        patcher = mock.patch.object(compiler, 'PACKAGES_LOCK', self.lock)
        patcher.start()
        self.addCleanup(patcher.stop)

    def write(self, path, text, modified_ns=OLD_NS):
        path.write_text(text, encoding='utf-8')
        os.utime(path, ns=(modified_ns, modified_ns))

    def build(self, skip_unchanged=True, during=None):
        run = compiler.run_command
        commands = []

        def run_command(cmd, cwd):
            commands.append(cmd)
            result = run(cmd, cwd)
            if during:
                during()
            return result

        with mock.patch.object(compiler, 'run_command', run_command), contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
            ok = compiler.compile_item(self.root, self.root, self.item, 'preview', skip_unchanged)
        return ok, len(commands), out.getvalue()

    def assert_rebuilds(self):
        self.assertEqual(self.build()[:2], (True, 1))

    def test_second_build_is_skipped(self):
        self.assert_rebuilds()
        ok, compiled, text = self.build()
        self.assertEqual((ok, compiled), (True, 0))
        self.assertIn('沒有變更，略過打包', text)

    def test_changed_files_rebuild(self):
        changes = {
            'imported file': lambda: self.write(self.root / 'part.js', 'export const part = 2;', OLD_NS + 1_000_000_000),
            'older file': lambda: self.write(self.root / 'part.js', 'export const part = 2;', OLD_NS - 1_000_000_000),
            'lock': lambda: self.write(self.lock, 'new lock'),
            'output': lambda: self.output.write_text('edited', encoding='utf-8'),
            'missing output': self.output.unlink,
            'command': lambda: self.item.update(minify=True),
        }
        for name, change in changes.items():
            with self.subTest(name):
                self.build()
                self.assertEqual(self.build()[1], 0)
                change()
                self.assert_rebuilds()

    def test_invalid_record_rebuilds(self):
        for text in ('{', '[]', '{}', '{"files": []}', '{"command": [], "files": {}}'):
            with self.subTest(text):
                self.build()
                self.record.write_text(text, encoding='utf-8')
                self.assert_rebuilds()

    def test_failed_build_is_not_recorded_as_unchanged(self):
        self.build()
        self.write(self.root / 'part.js', 'export const = ;')
        for _ in range(2):
            self.assertEqual(self.build()[:2], (False, 1))

    def test_change_during_build_is_not_recorded(self):
        self.build(during=lambda: self.write(self.root / 'part.js', 'export const part = 3;', time.time_ns()))
        self.assertFalse(self.record.exists())
        self.assert_rebuilds()

    def test_forced_build_always_compiles_without_record(self):
        for _ in range(2):
            self.assertEqual(self.build(skip_unchanged=False)[:2], (True, 1))
        self.assertFalse(self.record.exists())


if __name__ == '__main__':
    unittest.main()
