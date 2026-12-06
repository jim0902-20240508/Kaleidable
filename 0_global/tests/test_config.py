import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.build.config import BuildConfigError, parse_build_csv

SAMPLE = """﻿path:category,value
global/root,.
global/type,app
global/preview/clean_dirs,dist; tmp;cache
global/preview/hooks/before_build,check_readme
global/preview/build,a.js→a.out.js; b.js→b.out.js
global/preview/minify,false
global/preview/window/maximize,true
,
"""


class ParseBuildCsvTest(unittest.TestCase):
    def test_reads_projects_targets_and_lists(self):
        project = parse_build_csv(SAMPLE)['global']
        preview = project['targets']['preview']
        self.assertEqual(project['root'], '.')
        self.assertEqual(project['type'], 'app')
        self.assertEqual(preview['clean_dirs'], ['dist', 'tmp', 'cache'])
        self.assertEqual(preview['hooks']['before_build'], ['check_readme'])
        self.assertEqual(preview['build'], [{'entry': 'a.js', 'output': 'a.out.js'}, {'entry': 'b.js', 'output': 'b.out.js'}])
        self.assertIs(preview['minify'], False)
        self.assertIs(preview['window']['maximize'], True)

    def test_duplicate_path_is_rejected(self):
        with self.assertRaisesRegex(BuildConfigError, '第 3 排'):
            parse_build_csv('path,value\na/root,.\na/root,..\n')

    def test_conflicting_path_is_rejected(self):
        with self.assertRaisesRegex(BuildConfigError, '第 3 排'):
            parse_build_csv('path,value\na/t/window,x\na/t/window/maximize,true\n')

    def test_missing_columns_are_rejected(self):
        with self.assertRaisesRegex(BuildConfigError, 'path、value'):
            parse_build_csv('name,value\na,b\n')

    def test_build_csv_has_formats(self):
        text = (Path(__file__).resolve().parents[1] / 'build.csv').read_text(encoding='utf-8')
        for project in parse_build_csv(text).values():
            for target in project.get('targets', {}).values():
                if target.get('build'):
                    self.assertIn(target.get('format'), ('iife', 'cjs', 'esm'), target)


if __name__ == '__main__':
    unittest.main()
