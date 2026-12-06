import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from projection.api import MergeRequest, OpenRequest, merge_endpoint, open_endpoint

TABLE = {
    "columns": [{"name": "section", "type": "category"}, {"name": "term", "type": "category"}, {"name": "definition", "type": "longtext", "description": "說明"}, {"name": "example", "type": "longtext"}],
    "rows": [["章", "甲", "一", ""], ["章", "乙", "二", ""]],
}
TERM_VIEW = {"kind": "text", "format": "md", "template": "term"}
GRID_VIEW = {"kind": "table"}
MARKDOWN = "# 章\n\n✦甲▶一\n\n這是說明文字\n\n✦乙▶二\n"


def opened(base, view):
    return open_endpoint(OpenRequest(base=base, view=view))


def merged(base, view, before, after):
    return merge_endpoint(MergeRequest(base=base, view=view, before=before, after=after))


class TableToTextTest(unittest.TestCase):
    def test_changing_a_definition_keeps_column_details(self):
        before = opened(TABLE, TERM_VIEW)
        result = merged(TABLE, TERM_VIEW, before, {"text": before["text"].replace("二", "貳")})
        self.assertEqual(result["rows"], [["章", "甲", "一", ""], ["章", "乙", "貳", ""]])
        self.assertEqual(result["columns"][2]["description"], "說明")

    def test_foreign_text_reports_its_line(self):
        before = opened(TABLE, TERM_VIEW)
        result = merged(TABLE, TERM_VIEW, before, {"text": before["text"].replace("\n", "\n段落\n", 1)})
        self.assertEqual(result["errors"][0]["line"], 2)


class MarkdownToTableTest(unittest.TestCase):
    def test_unchanged_grid_returns_the_same_text(self):
        base = {"text": MARKDOWN}
        table = opened(base, GRID_VIEW)
        self.assertEqual(merged(base, GRID_VIEW, table, table), base)

    def test_changing_a_cell_keeps_other_text(self):
        base = {"text": MARKDOWN}
        table = opened(base, GRID_VIEW)
        rows = [list(row) for row in table["rows"]]
        rows[1][2] = "貳"
        result = merged(base, GRID_VIEW, table, {"columns": table["columns"], "rows": rows})
        self.assertEqual(result["text"], MARKDOWN.replace("▶二", "▶貳"))


if __name__ == "__main__":
    unittest.main()
