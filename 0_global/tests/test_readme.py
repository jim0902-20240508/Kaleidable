import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.hooks.readme import check_readme, declared_names
from schema.parse import Column, Table
from table_formats.csv_table import write_csv

COLUMNS = [Column('section', 'category'), Column('term', 'category'), Column('original'), Column('definition', 'longtext'), Column('example', 'longtext'), Column('url', 'url')]

PANEL_JS = '\n'.join([
    "import { x } from './x.js';",
    'export function init(ctx) {',
    '  return ctx;',
    '}',
    'export const Panel = {',
    '  open() {',
    '    return 1;',
    '  },',
    '};',
    'function hidden() {',
    '}',
])

API_PY = '\n'.join([
    'LIMIT = 3',
    'def handle(request):',
    '    return request',
    'def _private():',
    '    pass',
])


class ReadmeTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.write('src/convert/panel.js', PANEL_JS)
        self.write('server/convert/api.py', API_PY)

    def tearDown(self):
        self.directory.cleanup()

    def write(self, relative: str, text: str):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode('utf-8'))

    def write_readme(self, rows):
        (self.root / 'README.csv').write_bytes(write_csv(Table(COLUMNS, rows))[0])

    def complete_rows(self):
        return [
            ['右欄/轉換器/面板', '建立側欄', 'init', '放在主區左側', '', 'src/convert/panel.js'],
            ['右欄/轉換器/面板', '面板物件', 'Panel', '開關面板', '', 'src/convert/panel.js'],
            ['右欄/轉換器/面板', '面板物件/開啟', 'open', '顯示面板', '', 'src/convert/panel.js'],
            ['右欄/轉換器/面板', '面板物件/開啟/時機', '', '載入後', '', ''],
            ['右欄/轉換器/API', '上限', 'LIMIT', '最多 3 筆', '', 'server/convert/api.py'],
            ['右欄/轉換器/API', '處理請求', 'handle', '回傳請求', '', 'server/convert/api.py'],
        ]

    def test_declared_names_include_members(self):
        self.assertTrue({'init', 'Panel', 'open', 'hidden'} <= declared_names(self.root / 'src/convert/panel.js'))
        self.assertTrue({'LIMIT', 'handle', '_private'} <= declared_names(self.root / 'server/convert/api.py'))

    def test_complete_readme_passes(self):
        self.write_readme(self.complete_rows())
        result = check_readme(self.root)
        self.assertEqual(result.blocked, [])
        self.assertEqual(result.warnings, [])

    def test_readme_is_never_written(self):
        self.write_readme(self.complete_rows())
        before = (self.root / 'README.csv').read_bytes()
        check_readme(self.root)
        self.assertEqual((self.root / 'README.csv').read_bytes(), before)

    def test_missing_file_is_blocked(self):
        self.write_readme(self.complete_rows() + [['右欄/轉換器/舊檔', '讀取', 'load', '讀檔', '', 'src/convert/old.js']])
        self.assertIn('找不到檔案：src/convert/old.js', check_readme(self.root).blocked[0])

    def test_unknown_original_is_blocked(self):
        rows = self.complete_rows()
        rows[0][2] = 'start'
        self.write_readme(rows)
        self.assertIn('沒有宣告 start', check_readme(self.root).blocked[0])

    def test_file_in_two_sections_is_allowed(self):
        rows = self.complete_rows()
        rows[2][0] = rows[3][0] = '右欄/轉換器/其他'
        self.write_readme(rows)
        self.assertEqual(check_readme(self.root).blocked, [])

    def test_duplicate_term_is_blocked(self):
        self.write_readme(self.complete_rows() + [['右欄/轉換器/API', '上限', '', '重複', '', '']])
        self.assertIn('術語同名', check_readme(self.root).blocked[0])

    def test_undocumented_declaration_is_silent(self):
        self.write_readme([row for row in self.complete_rows() if row[2] != 'handle'])
        result = check_readme(self.root)
        self.assertEqual((result.blocked, result.warnings), ([], []))

    def test_missing_readme_is_blocked(self):
        self.assertEqual(check_readme(self.root).blocked, ['找不到 README.csv'])


if __name__ == '__main__':
    unittest.main()
