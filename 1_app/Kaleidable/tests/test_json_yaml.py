import json
import sys
import unittest
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from tree_formats.json_yaml import read_json, read_yaml, write_json, write_yaml
from schema.templates import ConversionError
from schema.parse import Column, Table
from tree_formats.types import parse_number

TABLE = Table(
    [Column("名稱"), Column("價格", "number", description="含稅"), Column("完成", "checkbox"), Column("標籤", "multiselect", ["a", "b"])],
    [["甲", "120", "1", "a;b"], ["乙", "abc", "0", ""], ["丙", "1.5", "", "b"]],
)

SETTINGS_YAML = """樣式:
  表格:
    表頭底色: "#161b22"                        # var: --bg-th｜表頭列的底色
    列高: 24                                   # var: --table-row-height, unit: px｜每列的高度
  層級:
    顏色:                                       # var: --hierarchy-color
      - "var(--red)"
      - "var(--orange)"
功能:
  按鈕:
    顯示: 1                                    # const: buttonDisplay, type: number｜1 只有圖示
    文字: "a # b"
"""


class NumberTest(unittest.TestCase):
    def test_only_canonical_numbers_become_numbers(self):
        self.assertEqual(parse_number("120"), 120)
        self.assertEqual(parse_number("1.5"), 1.5)
        for text in ("01", "1.50", "1.", "", "abc", "1e3"):
            self.assertIsNone(parse_number(text))


class TableDocumentTest(unittest.TestCase):
    def test_json_values_follow_column_types(self):
        document = json.loads(write_json(TABLE)[0])
        self.assertEqual(document["columns"][1], {"name": "價格", "type": "number", "description": "含稅"})
        self.assertEqual(document["rows"][0], {"名稱": "甲", "價格": 120, "完成": True, "標籤": ["a", "b"]})
        self.assertEqual(document["rows"][1]["價格"], "abc")

    def test_json_round_trip(self):
        self.assertEqual(read_json(write_json(TABLE)[0])[0], TABLE)

    def test_yaml_round_trip(self):
        self.assertEqual(read_yaml(write_yaml(TABLE)[0])[0], TABLE)

    def test_path_column_without_value_is_a_plain_table(self):
        table = Table([Column("path"), Column("備註")], [["a/b", "x"]])
        self.assertEqual(read_json(write_json(table)[0])[0], table)

    def test_duplicate_column_names_cannot_become_objects(self):
        with self.assertRaisesRegex(ConversionError, "名稱"):
            write_json(Table([Column("名稱"), Column("名稱")], [["a", "b"]]))

    def test_array_of_objects_infers_columns(self):
        table, _ = read_json('[{"名稱": "甲", "數量": 2, "完成": true}, {"名稱": "乙", "標籤": ["x"]}]'.encode("utf-8"))
        self.assertEqual([(column.name, column.type) for column in table.columns], [("名稱", "text"), ("數量", "number"), ("完成", "checkbox"), ("標籤", "multiselect")])
        self.assertEqual(table.rows, [["甲", "2", "1", ""], ["乙", "", "", "x"]])

    def test_invalid_json_is_a_conversion_error(self):
        with self.assertRaises(ConversionError):
            read_json(b"{")


class SettingsTest(unittest.TestCase):
    def setUp(self):
        self.table, _ = read_yaml(SETTINGS_YAML.encode("utf-8"))

    def test_annotated_yaml_becomes_settings_table(self):
        self.assertEqual([column.name for column in self.table.columns], ["path", "value", "type", "unit", "description"])
        self.assertEqual(self.table.rows, [
            ["樣式/表格/表頭底色", "--bg-th: #161b22", "", "", "表頭列的底色"],
            ["樣式/表格/列高", "--table-row-height: 24", "", "px", "每列的高度"],
            ["樣式/層級/顏色", "--hierarchy-color-1: var(--red); --hierarchy-color-2: var(--orange)", "", "", ""],
            ["功能/按鈕/顯示", "buttonDisplay: 1", "number", "", "1 只有圖示"],
            ["功能/按鈕/文字", "a # b", "", "", ""],
        ])

    def test_settings_json_is_nested_and_round_trips(self):
        document = json.loads(write_json(self.table)[0])
        self.assertEqual(document["樣式"]["表格"]["列高"], {"value": "--table-row-height: 24", "unit": "px", "description": "每列的高度"})
        self.assertEqual(read_json(write_json(self.table)[0])[0], self.table)

    def test_settings_yaml_round_trips(self):
        self.assertEqual(read_yaml(write_yaml(self.table)[0])[0], self.table)
        self.assertIn("樣式", yaml.safe_load(write_yaml(self.table)[0]))

    def test_conflicting_paths_are_rejected(self):
        table = Table(self.table.columns, [["a/b", "1", "", "", ""], ["a/b/c", "2", "", "", ""]])
        with self.assertRaisesRegex(ConversionError, "a/b/c"):
            write_json(table)


if __name__ == "__main__":
    unittest.main()
