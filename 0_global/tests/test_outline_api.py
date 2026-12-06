import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.headings import api


class NormalizeEditsTest(unittest.TestCase):
    def test_rejects_invalid_edits(self):
        invalid = (
            [{'start': 0, 'end': 2, 'lines': []}, {'start': 1, 'end': 2, 'lines': []}],
            [{'start': 0, 'end': 9, 'lines': []}],
            [{'start': 0, 'end': 1, 'lines': ['a\nb']}],
            'x',
        )
        for edits in invalid:
            with self.subTest(edits=edits), self.assertRaises(api.EditError):
                api.normalize_edits(edits, 3)


class WriteTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = Path(self.folder.name) / 'note.md'

    def tearDown(self):
        self.folder.cleanup()

    def request(self, expected: str, edits: list[dict]) -> dict:
        return api.apply_edit_request({'path': str(self.path), 'expected': expected, 'edits': edits})

    def test_keeps_bom_and_crlf(self):
        self.path.write_bytes(api.UTF8_BOM + '# A\r\n## B\r\n'.encode('utf-8'))
        self.assertEqual(self.request('# A\n## B\n', [{'start': 1, 'end': 2, 'lines': ['## 1-1 B']}]), {'success': True})
        self.assertEqual(self.path.read_bytes(), api.UTF8_BOM + '# A\r\n## 1-1 B\r\n'.encode('utf-8'))

    def test_expected_with_bom_still_matches(self):
        self.path.write_bytes(api.UTF8_BOM + b'# A\n')
        self.request('﻿# A\n', [{'start': 0, 'end': 1, 'lines': ['# 1 A']}])
        self.assertEqual(self.path.read_bytes(), api.UTF8_BOM + b'# 1 A\n')

    def test_keeps_missing_final_newline(self):
        self.path.write_bytes(b'# A\n# B')
        self.request('# A\n# B', [{'start': 0, 'end': 2, 'lines': ['# B', '# A']}])
        self.assertEqual(self.path.read_bytes(), b'# B\n# A')

    def test_rejects_changed_content(self):
        self.path.write_bytes(b'# A\n# changed\n')
        with self.assertRaises(api.EditError) as caught:
            self.request('# A\n# B\n', [{'start': 0, 'end': 1, 'lines': ['# X']}])
        self.assertEqual((caught.exception.detail, caught.exception.status), ('conflict', 409))
        self.assertEqual(self.path.read_bytes(), b'# A\n# changed\n')

    def test_rejects_non_utf8(self):
        self.path.write_bytes('# 標題\n'.encode('big5'))
        with self.assertRaises(api.EditError) as caught:
            self.request('# 標題\n', [])
        self.assertEqual(caught.exception.detail, 'encoding')

    def test_missing_file(self):
        with self.assertRaises(api.EditError) as caught:
            api.apply_edit_request({'path': str(self.path), 'expected': '', 'edits': []})
        self.assertEqual(caught.exception.status, 404)


if __name__ == '__main__':
    unittest.main()
