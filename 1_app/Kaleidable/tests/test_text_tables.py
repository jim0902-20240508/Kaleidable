import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from convert.api import ConvertRequest, convert_endpoint, read_markdown
from table_formats.html_table import read_html_table, write_html_table
from table_formats.markdown_table import write_markdown_table
from table_formats.tsv_table import read_tsv, write_tsv
from schema.parse import Column, Table

TABLE = Table(
    [Column("名稱"), Column("價格", "number"), Column("備註", "longtext")],
    [["甲|乙", "120", "第一行\n第二行"], ["<b>", "", "a\tb"]],
)


class TextTableTest(unittest.TestCase):
    def test_tsv_round_trip(self):
        content, _ = write_tsv(TABLE)
        self.assertTrue(content.startswith("名稱\t價格:number\t備註:longtext\r\n".encode("utf-8")))
        self.assertEqual(read_tsv(content)[0], TABLE)

    def test_markdown_table_round_trip(self):
        content, _ = write_markdown_table(TABLE)
        text = content.decode("utf-8")
        self.assertIn("| 甲\\|乙 | 120 | 第一行<br>第二行 |", text)
        self.assertEqual(read_markdown(content)[0], TABLE)

    def test_html_table_round_trip(self):
        content, _ = write_html_table(TABLE)
        text = content.decode("utf-8")
        self.assertIn("<td>&lt;b&gt;</td>", text)
        self.assertIn("第一行<br>第二行", text)
        self.assertEqual(read_html_table(content)[0], TABLE)


class ConvertGivenTableTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.source = Path(self.tmp.name) / "data.csv"
        self.source.write_text("名稱\n全部\n", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def request(self, **fields):
        base = {"source_format": "csv", "target_format": "tsv", "source_path": str(self.source)}
        return convert_endpoint(ConvertRequest(**{**base, **fields}))

    def test_clipboard_returns_text_from_given_table(self):
        given = {"columns": [{"name": "名稱"}], "rows": [["選取"]]}
        result = self.request(source_table=given, to_clipboard=True)
        self.assertEqual(result["text"], "名稱\r\n選取\r\n")
        self.assertEqual(result["rows"], 1)
        self.assertFalse((Path(self.tmp.name) / "data.tsv").exists())

    def test_clipboard_reads_file_without_given_table(self):
        result = self.request(target_format="md", target_template="table", to_clipboard=True)
        self.assertEqual(result["text"], "| 名稱 |\n| --- |\n| 全部 |\n")

    def test_given_table_is_written_to_file(self):
        result = self.request(target_format="html", source_table={"columns": [{"name": "名稱"}], "rows": [["選取"]]})
        self.assertIn("<td>選取</td>", Path(result["target"]).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
