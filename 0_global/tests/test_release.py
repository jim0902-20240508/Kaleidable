import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

GLOBAL_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(GLOBAL_DIR))
sys.path.insert(0, str(GLOBAL_DIR / 'server' / 'release' / 'bootstrap'))

import install
from server.release import pack


class PackTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name).resolve()
        self.root = self.folder / 'dev' / '1_project' / '0_global'
        self.modules = self.folder / 'modules'
        self.write(self.modules / 'package.json', '{}')
        self.write(self.root / 'build.csv', 'path:category,value\nglobal/root,.\nother/root,../other\n')
        self.write(self.root / 'server/release/release.csv', 'category,id,value\nproject,global,\nexclude,handoff-*,\nmodules,package.json,\n')
        self.write(self.root / 'server/release/bootstrap/start.sh', '#!/bin/sh\r\n')
        self.write(self.root / '.gitignore', '.env\n')
        self.write(self.root / '.env', 'KEY=1')
        self.write(self.root / 'handoff-1.md', 'note')
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        self.stage()

    def write(self, path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode('utf-8'))

    def stage(self):
        subprocess.run(['git', '-C', str(self.root), 'add', '-A'], check=True, capture_output=True)

    def entries(self, include_untracked=False):
        return pack.collect_entries(self.root, self.modules, include_untracked)

    def test_collects_only_whitelisted_files(self):
        entries = self.entries()
        names = set(entries)
        self.assertIn('1_dev/start.sh', names)
        self.assertIn('1_dev/1_project/0_global/server/release/dev_modules/package.json', names)
        self.assertFalse([name for name in names if '.env' in name or 'handoff' in name])
        self.assertEqual(entries['1_dev/1_project/0_global/build.csv'], b'path:category,value\nglobal/root,.\n')
        self.assertEqual(entries['1_dev/start.sh'], b'#!/bin/sh\n')

    def test_untracked_files_stop_packing(self):
        self.write(self.root / 'new.py', '')
        with self.assertRaises(pack.PackError):
            self.entries()
        self.assertIn('1_dev/1_project/0_global/new.py', self.entries(include_untracked=True))

    def test_local_path_stops_packing(self):
        self.write(self.root / 'note.txt', f'path: {Path.home()}')
        self.stage()
        with self.assertRaisesRegex(pack.PackError, 'note.txt'):
            self.entries()

    def test_shell_scripts_are_executable(self):
        output = self.folder / 'out.zip'
        pack.write_zip(output, self.entries())
        with zipfile.ZipFile(output) as archive:
            self.assertEqual(archive.getinfo('1_dev/start.sh').external_attr >> 16, pack.EXECUTABLE_MODE)


class ModuleStepsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.source = self.folder / 'source'
        self.root = self.folder / 'modules'
        self.write(self.source, {'dependencies': {'a': '1', 'b': '2'}, 'devDependencies': {'c': '3'}})
        patcher = mock.patch.object(install, 'MODULES_SOURCE', self.source)
        patcher.start()
        self.addCleanup(patcher.stop)

    def write(self, folder, manifest):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'package.json').write_text(json.dumps(manifest), encoding='utf-8')

    def commands(self):
        return [step.command for step in install.module_steps(self.root)]

    def test_new_library_uses_locked_install(self):
        self.assertEqual(self.commands(), [['pnpm', 'install', '--frozen-lockfile']])

    def test_existing_library_only_adds_missing(self):
        self.write(self.root, {'dependencies': {'a': '9'}})
        self.write(self.root / 'node_modules' / 'a', {})
        self.assertEqual(self.commands(), [['pnpm', 'add', 'b@2'], ['pnpm', 'add', '-D', 'c@3']])

    def test_declared_but_absent_reinstalls(self):
        self.write(self.root, {'dependencies': {'a': '1', 'b': '2'}, 'devDependencies': {'c': '3'}})
        self.assertEqual(self.commands(), [['pnpm', 'install']])


if __name__ == '__main__':
    unittest.main()
