import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from schema.parse import Column, format_csv_text, format_header_cell, join_category, parse_csv_text, parse_header_cell, split_category


class HeaderCellTest(unittest.TestCase):
    def test_plain_name_is_text(self):
        self.assertEqual(parse_header_cell("中文"), Column("中文"))

    def test_type_and_description(self):
        self.assertEqual(parse_header_cell("定義:longtext(術語的定義)"), Column("定義", "longtext", [], "術語的定義"))

    def test_select_options(self):
        self.assertEqual(parse_header_cell("狀態:select[待辦|進行中| 完成 ]"), Column("狀態", "select", ["待辦", "進行中", "完成"]))

    def test_name_with_colon_keeps_annotation(self):
        self.assertEqual(parse_header_cell("時間:開始:date"), Column("時間:開始", "date"))

    def test_description_with_colon_and_parentheses(self):
        self.assertEqual(parse_header_cell("網址:url(來源：維基 (英文))"), Column("網址", "url", [], "來源：維基 (英文)"))

    def test_unknown_type_is_part_of_name(self):
        self.assertEqual(parse_header_cell("比例:percent"), Column("比例:percent"))

    def test_leading_colon_is_name(self):
        self.assertEqual(parse_header_cell(":text"), Column(":text"))

    def test_format_round_trip(self):
        for cell in ("中文", "定義:longtext(說明)", "狀態:select[a|b]", "章節:category", "勾選:checkbox"):
            self.assertEqual(format_header_cell(parse_header_cell(cell)), cell)

    def test_text_without_description_writes_name_only(self):
        self.assertEqual(format_header_cell(Column("名稱", "text")), "名稱")
        self.assertEqual(format_header_cell(Column("名稱", "text", [], "說明")), "名稱:text(說明)")

    def test_text_name_that_looks_like_annotation_keeps_text_type(self):
        cell = format_header_cell(Column("時間:date", "text"))
        self.assertEqual(cell, "時間:date:text")
        self.assertEqual(parse_header_cell(cell), Column("時間:date", "text"))


class CategoryTest(unittest.TestCase):
    def test_split_and_join(self):
        self.assertEqual(split_category("甲/乙/丙"), ["甲", "乙", "丙"])
        self.assertEqual(join_category(["甲", "乙"]), "甲/乙")

    def test_escaped_slash_and_backslash(self):
        self.assertEqual(split_category(r"網路/TCP\/IP/C:\\temp"), ["網路", "TCP/IP", "C:\\temp"])
        self.assertEqual(join_category(["網路", "TCP/IP", "C:\\temp"]), r"網路/TCP\/IP/C:\\temp")

    def test_empty_segments_dropped(self):
        self.assertEqual(split_category(""), [])
        self.assertEqual(split_category("/甲//乙/"), ["甲", "乙"])


class CsvTextTest(unittest.TestCase):
    def test_parse_strips_bom_and_pads_rows(self):
        columns, rows = parse_csv_text("\ufeff名稱,網址:url\r\na\r\nb,https://x,多出\r\n")
        self.assertEqual([column.name for column in columns], ["名稱", "網址", "欄3"])
        self.assertEqual(columns[1].type, "url")
        self.assertEqual(rows, [["a", "", ""], ["b", "https://x", "多出"]])

    def test_keeps_inner_blank_rows_and_drops_trailing(self):
        self.assertEqual(parse_csv_text("a\n1\n\n2\n\n\n")[1], [["1"], [""], ["2"]])

    def test_multiline_cell_round_trip(self):
        columns = [Column("名稱"), Column("定義", "longtext")]
        rows = [["a", "第一行\n第二行"], ["b,c", '含"引號"']]
        text = format_csv_text(columns, rows, eol='\n', bom=False)
        self.assertEqual(parse_csv_text(text), (columns, rows))

    def test_format_keeps_eol_bom_and_final_newline(self):
        text = format_csv_text([Column("a")], [["1"]], eol='\r\n', bom=True, final_newline=False)
        self.assertEqual(text, "\ufeffa\r\n1")


class LineBreakTest(unittest.TestCase):
    CELLS = ["a\nb", "", "C:\\foo\\bar", "a\\nb", "\\\\x", "x\\", "a\\\nb", "a\r\nb"]

    def test_cells_round_trip_on_one_line_each(self):
        text = format_csv_text([Column("v")], [[cell] for cell in self.CELLS], eol="\n", bom=False)
        self.assertEqual(len(text.split("\n")), len(self.CELLS) + 2)
        self.assertEqual(parse_csv_text(text)[1], [[cell.replace("\r\n", "\n")] for cell in self.CELLS])

    def test_line_break_written_as_escape_and_paths_untouched(self):
        text = format_csv_text([Column("v")], [["a\nb"], ["C:\\foo"]], eol="\n", bom=False)
        self.assertEqual(text, "v\na\\nb\nC:\\foo\n")

    def test_legacy_quoted_multiline_cell_still_reads(self):
        self.assertEqual(parse_csv_text('v\n"a\nb"\n')[1], [["a\nb"]])


if __name__ == "__main__":
    unittest.main()
