import sys
import unittest
from importlib.util import find_spec
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from document.records import read_records, write_records
from schema.templates import ConversionError

YAML_TEXT = '# 設定\nserver:\n  host: "localhost"  # 主機\n  port: 8080\n  tags:\n  - a\n  - b\n'
TOML_TEXT = '# 設定\n[server]\nhost = "localhost"  # 主機\nport = 8080\n'
JSON_TEXT = '{\n    "server": {"host": "localhost", "port": 8080},\n    "tags": ["a", "b"]\n}\n'
SAMPLES = ((".yaml", YAML_TEXT), (".toml", TOML_TEXT), (".json", JSON_TEXT))


def save(extension, text, change=lambda rows: rows):
    table = read_records(extension, text)
    return write_records(extension, table.columns, change([list(row) for row in table.rows]), text)


def edit(path, value):
    def change(rows):
        for row in rows:
            if row[0] == path:
                row[1] = value
        return rows
    return change


class PathTableTest(unittest.TestCase):
    def test_unchanged_files_stay_identical(self):
        for extension, text in SAMPLES:
            if extension == ".toml" and not find_spec("tomlkit"):
                continue
            with self.subTest(extension):
                self.assertEqual(save(extension, text), text)

    def test_changing_a_value_only_changes_that_text(self):
        for extension, text in SAMPLES:
            if extension == ".toml" and not find_spec("tomlkit"):
                continue
            with self.subTest(extension):
                self.assertEqual(save(extension, text, edit("server/port", "9090")), text.replace("8080", "9090"))

    @unittest.skipUnless(find_spec("ruamel"), "需要 ruamel.yaml")
    def test_adding_a_yaml_row_keeps_comments(self):
        saved = save(".yaml", YAML_TEXT, lambda rows: rows + [["server/name", "x", "string"]])
        self.assertIn("# 主機", saved)
        self.assertIn("name: x", saved)

    def test_conflicting_paths_are_refused(self):
        with self.assertRaises(ConversionError):
            save(".json", JSON_TEXT, lambda rows: rows + [["server", "x", "string"]])

    def test_aliases_are_refused(self):
        with self.assertRaises(ConversionError):
            read_records(".yaml", "a: &x 1\nb: *x\n")


if __name__ == "__main__":
    unittest.main()
