import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from convert.api import ConvertRequest, DetectRequest, convert_endpoint, detect_endpoint, list_endpoint, read_markdown
from table_formats.csv_table import read_csv, write_csv
from tree_formats.plain_markdown import markdown_to_plain_table, table_to_plain_markdown
from schema.templates import PLAIN_TEMPLATE, TERM_TEMPLATE, ConversionError, detect_template
from tree_formats.term_markdown import SYNTAX_MARKS, markdown_to_table, parse_term_markdown, table_to_markdown
from schema.parse import Table, join_category, parse_csv_text

SAMPLE = """# 科學
✦[系統科學｜Systems Science](https://en.wikipedia.org/wiki/Systems_science)▶研究系統⁝☰生態
## 子
└✦[生態平衡｜EB｜ecological balance]▶穩定
第二行
✦純文字▶定義
⁝☰舉例一
舉例二
# 下一章
## 空章節
# 網路
✦TCP/IP▶協定
└✦TCP▶傳輸
└└✦握手▶三次
"""

CANONICAL = """# 科學
✦[系統科學｜Systems Science](https://en.wikipedia.org/wiki/Systems_science)▶研究系統⁝☰生態

## 子
✦生態平衡｜EB｜ecological balance▶穩定
第二行
✦純文字▶定義⁝☰舉例一
舉例二

# 下一章

## 空章節

# 網路
✦TCP/IP▶協定
└✦TCP▶傳輸
└└✦握手▶三次
"""


class FormatListTest(unittest.TestCase):
    def test_lists_document_formats(self):
        formats = {item["id"]: item for item in list_endpoint()["formats"]}
        self.assertEqual(formats["html"]["templates"], ["table", "class", "inline"])
        self.assertEqual(formats["html"]["documents"], ["class", "inline"])
        self.assertEqual((formats["docx"]["readable"], formats["docx"]["binary"]), (False, True))
        self.assertEqual((formats["latex"]["readable"], formats["latex"]["binary"]), (False, False))
        self.assertTrue(formats["md"]["readable"])

    def test_document_formats_cannot_be_converted_as_tables(self):
        for changes in ({"source_format": "docx"}, {"target_format": "docx"}, {"target_format": "html", "target_template": "class"}):
            request = {"source_format": "csv", "target_format": "md", "target_template": "", "source_path": "a", "to_clipboard": True}
            with self.subTest(changes=changes), self.assertRaises(HTTPException) as raised:
                convert_endpoint(ConvertRequest(**request | changes))
            self.assertEqual(raised.exception.status_code, 400)


def rows_of(markdown: str) -> list[list[str]]:
    return markdown_to_table(markdown)[0].rows


class TermFoldTest(unittest.TestCase):
    def test_paired_folds_survive_round_trip(self):
        for definition in ("說明 ▶內容◀", "▶內容◀", "▶外 ▶內◀◀", "第一行 ▶甲\n乙◀"):
            with self.subTest(definition=definition):
                source = f"# 章\n✦術語▶{definition}⁝☰例 ▶子◀\n" if "\n" not in definition else f"# 章\n✦術語▶{definition}\n"
                table, info = markdown_to_table(source)
                self.assertIn(definition, table.rows[0])
                self.assertEqual(info["rewritten"], [])
                self.assertEqual(table_to_markdown(table)[0], source)

    def test_first_mark_is_always_separator(self):
        self.assertIn("定義◀", rows_of("# 章\n✦術語▶定義◀\n")[0])

    def test_unpaired_marks_are_still_escaped(self):
        table, _ = markdown_to_table("# 章\n✦術語▶定義 \\▶ 內容\n")
        self.assertIn("定義 ▶ 內容", table.rows[0])
        self.assertIn("定義 \\▶ 內容", table_to_markdown(table)[0])


def csv_text_of(markdown: str) -> str:
    return write_csv(markdown_to_table(markdown)[0])[0].decode("utf-8")


def markdown_via_csv(markdown: str) -> tuple[str, dict]:
    return table_to_markdown(read_csv(csv_text_of(markdown).encode("utf-8"))[0])


class MarkdownToCsvTest(unittest.TestCase):
    def setUp(self):
        self.text = csv_text_of(SAMPLE)
        self.columns, self.rows = parse_csv_text(self.text)

    def test_header_and_bom(self):
        self.assertTrue(self.text.startswith("﻿section:category,term:category,abbr,original,definition:longtext,example:longtext,url:url\r\n"))

    def test_rows(self):
        self.assertEqual(self.rows[0], ["科學", "系統科學", "", "Systems Science", "研究系統", "生態", "https://en.wikipedia.org/wiki/Systems_science"])
        self.assertEqual(self.rows[1], ["科學/子", "生態平衡", "EB", "ecological balance", "穩定\n第二行", "", ""])
        self.assertEqual(self.rows[2], ["科學/子", "純文字", "", "", "定義", "舉例一\n舉例二", ""])

    def test_sections_without_terms_keep_a_row(self):
        self.assertEqual(self.rows[3][:2], ["下一章/空章節", ""])
        self.assertEqual(len(self.rows), 7)

    def test_child_terms_become_paths_with_escaped_slash(self):
        self.assertEqual([row[1] for row in self.rows[4:]], [r"TCP\/IP", r"TCP\/IP/TCP", r"TCP\/IP/TCP/握手"])

    def test_no_syntax_marks_in_csv(self):
        body = self.text.split("\r\n", 1)[1]
        for mark in SYNTAX_MARKS + ("#",):
            self.assertNotIn(mark, body)

    def test_reports_skipped_prose(self):
        _, info = markdown_to_table("# 章\n說明文字\n✦a▶1\n")
        self.assertEqual(info, {"skipped": 1, "rewritten": []})

    def test_rewrites_leftover_marks_as_plain_text(self):
        table, info = markdown_to_table("# 章\n✦a▶甲｜乙▶丙\n•項目⁝☰例子\n✦b▶乾淨\n")
        self.assertEqual(table.rows[0][2], "甲 / 乙：丙\n•項目例：例子")
        self.assertEqual(info["rewritten"], [2])

    def test_term_before_first_heading_has_empty_section(self):
        self.assertEqual(rows_of("✦前▶x\n# 章\n✦a▶1\n")[0][:2], ["", "前"])

    def test_empty_optional_columns_are_dropped(self):
        table, _ = markdown_to_table("# 章\n✦[a](https://x.org)▶1\n✦b▶2\n")
        self.assertEqual([column.name for column in table.columns], ["section", "term", "definition", "example", "url"])
        self.assertEqual(table.rows[0], ["章", "a", "1", "", "https://x.org"])


class CsvToMarkdownTest(unittest.TestCase):
    def test_round_trip_to_canonical_markdown(self):
        markdown, info = markdown_via_csv(SAMPLE)
        self.assertEqual(markdown, CANONICAL)
        self.assertEqual(info["terms"], 6)

    def test_canonical_is_stable(self):
        self.assertEqual(markdown_via_csv(CANONICAL)[0], CANONICAL)

    def test_fenced_example_starts_on_its_own_line(self):
        markdown = "# 章\n✦a▶說明⁝☰\n```\n# 不是標題\n```\n✦b▶2\n"
        rows = rows_of(markdown)
        self.assertEqual(rows[0][2:4], ["說明", "```\n# 不是標題\n```"])
        self.assertEqual(rows[1][1], "b")
        self.assertEqual(markdown_via_csv(markdown)[0], markdown)

    def test_fenced_definition_keeps_example_after_fence(self):
        markdown = "# 章\n✦a▶\n```\nx\n```\n⁝☰例\n"
        self.assertEqual(rows_of(markdown)[0][2:4], ["```\nx\n```", "例"])
        self.assertEqual(markdown_via_csv(markdown)[0], markdown)

    def test_same_section_name_repeated_separately(self):
        markdown = "# 甲\n✦a▶1\n\n# 乙\n✦b▶2\n\n# 甲\n✦c▶3\n"
        self.assertEqual(markdown_via_csv(markdown)[0], markdown)

    def test_requires_exact_term_columns(self):
        with self.assertRaisesRegex(ConversionError, "術語模板"):
            table_to_markdown(read_csv("名稱\na\n".encode("utf-8"))[0])

    def test_optional_columns_may_be_missing(self):
        table = read_csv("section:category,term:category,definition,example\n甲,a,1,\n".encode("utf-8"))[0]
        self.assertEqual(table_to_markdown(table), ("# 甲\n✦a▶1\n", {"terms": 1}))

    def test_extra_column_is_rejected(self):
        header = "section:category,term:category,abbr,original,definition,example,url,note\n"
        with self.assertRaisesRegex(ConversionError, "多出：note"):
            table_to_markdown(read_csv((header + "甲,a,,,,,,x\n").encode("utf-8"))[0])

    def assert_rows_survive(self, rows: list[list[str]]) -> str:
        table = Table(list(TERM_TEMPLATE.columns), rows)
        markdown, _ = table_to_markdown(table)
        restored, info = read_markdown(markdown.encode("utf-8"))
        saved = read_csv(write_csv(restored)[0])[0]
        names = [column.name for column in saved.columns]
        self.assertEqual([[dict(zip(names, cells)).get(column.name, "") for column in table.columns] for cells in saved.rows], rows)
        self.assertEqual(info, {"skipped": 0, "rewritten": []})
        return markdown

    def test_example_after_multiline_definition_survives(self):
        markdown = self.assert_rows_survive([["甲", "a", "", "", "一\n二", "例子", ""]])
        self.assertEqual(markdown, "# 甲\n✦a▶一\n二\n⁝☰例子\n")

    def test_syntax_marks_are_escaped(self):
        markdown = self.assert_rows_survive([["甲", "a", "", "", "中文｜原文", "✦▶", "https://x.org/"]])
        self.assertEqual(markdown, "# 甲\n✦[a](https://x.org/)▶中文\\｜原文⁝☰\\✦\\▶\n")

    def test_every_mark_survives_in_every_text_field(self):
        for mark in SYNTAX_MARKS:
            for slashes in ("", "\\", "\\\\", "\\\\\\"):
                for text in (f"前{slashes}{mark}後", f"{slashes}{mark}後", f"前{slashes}{mark}", slashes + mark):
                    path = join_category([text])
                    for url in ("", "https://x.org/a_(b)"):
                        with self.subTest(text=text, url=url):
                            self.assert_rows_survive([
                                [path, path, text, text, text, text, url],
                                [path, join_category([text, text]), "", text, f"行\n{text}\n{text}", f"行\n{text}", url],
                            ])

    def test_backslashes_before_separators_survive(self):
        for slashes in ("\\", "\\\\", "\\\\\\"):
            name = join_category(["名" + slashes])
            for url in ("", "https://x.org/"):
                with self.subTest(slashes=slashes, url=url):
                    self.assert_rows_survive([
                        ["甲", name, "", "", "定義" + slashes, "舉例" + slashes, url],
                        ["甲", name, "縮" + slashes, "原" + slashes, "定義\n" + slashes, "舉例", url],
                        ["甲", name, "", "", "", "舉例", url],
                        ["甲", name, "", "", "定義" + slashes, "", url],
                    ])

    def test_other_backslashes_stay_unchanged(self):
        markdown = self.assert_rows_survive([["甲", "a", "", "", "C:\\目錄\\new \\\\n", "\\`", ""]])
        self.assertEqual(markdown, "# 甲\n✦a▶C:\\目錄\\new \\\\n⁝☰\\`\n")

    def test_marks_in_fence_are_escaped(self):
        code = "```\n# 標題\n└✦[中｜原](網址)▶定義⁝☰舉例\n```"
        markdown = self.assert_rows_survive([["甲", "a", "", "", code, code, ""], ["甲", "b", "", "", "1", "", ""]])
        self.assertIn("\n\\└\\✦[中\\｜原](網址)\\▶定義\\⁝☰舉例\n", markdown)

    def test_mixed_marks_keep_escaped_and_rewrite_others(self):
        table, info = markdown_to_table("# 章\n✦a▶甲\\｜乙｜丙\n✦b▶甲\\｜乙\n")
        self.assertEqual([row[2] for row in table.rows], ["甲｜乙 / 丙", "甲｜乙"])
        self.assertEqual(info["rewritten"], [2])

    def test_marks_in_url_and_hash_in_section_are_rejected(self):
        header = "section:category,term:category,definition,example,url\n"
        for row, message in (("甲,a,1,,https://x.org/▶", "第 2 排「url」含有 ▶"), ("#甲,a,1,,", "第 2 排「section」含有 #")):
            with self.subTest(row=row), self.assertRaisesRegex(ConversionError, message):
                table_to_markdown(read_csv((header + row + "\n").encode("utf-8"))[0])

    def test_parsed_rows_match_sections(self):
        rows, _ = parse_term_markdown("# 甲\n## 乙\n### 丙\n✦a▶1\n")
        self.assertEqual([(row.section, row.term) for row in rows], [(["甲", "乙", "丙"], ["a"])])
        rows, _ = parse_term_markdown("# 甲\n## 乙\n# 丙\n")
        self.assertEqual([row.section for row in rows], [["甲", "乙"], ["丙"]])


class ConvertEndpointTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        self.source = self.folder / "terms.md"
        self.source.write_text("# 章\n✦a▶1\n", encoding="utf-8")
        self.target = self.folder / "terms.csv"

    def tearDown(self):
        self.tmp.cleanup()

    def convert(self, overwrite=False, source_format="md", target_format="csv", folder="", target_template=""):
        return convert_endpoint(ConvertRequest(
            source_format=source_format, target_format=target_format, target_template=target_template,
            source_path=str(self.source), target_folder=str(folder), overwrite=overwrite,
        ))

    def test_writes_target(self):
        result = self.convert()
        self.assertEqual(result["rows"], 1)
        self.assertEqual(Path(result["target"]), self.target)
        self.assertTrue(self.target.read_bytes().startswith(b"\xef\xbb\xbf"))

    def test_writes_into_chosen_folder(self):
        output = self.folder / "out"
        output.mkdir()
        result = self.convert(folder=output)
        self.assertEqual(Path(result["target"]), output / "terms.csv")
        self.assertTrue((output / "terms.csv").is_file())
        self.assertFalse(self.target.exists())

    def test_missing_folder(self):
        with self.assertRaises(HTTPException) as context:
            self.convert(folder=self.folder / "missing")
        self.assertEqual(context.exception.status_code, 404)
        self.assertFalse((self.folder / "missing").exists())

    def test_folder_must_not_be_a_file(self):
        with self.assertRaises(HTTPException) as context:
            self.convert(folder=self.source)
        self.assertEqual(context.exception.status_code, 400)

    def test_existing_target_needs_overwrite(self):
        self.target.write_text("舊", encoding="utf-8")
        with self.assertRaises(HTTPException) as context:
            self.convert()
        self.assertEqual(context.exception.status_code, 409)
        self.convert(overwrite=True)
        self.assertNotEqual(self.target.read_text(encoding="utf-8-sig"), "舊")

    def test_unknown_format(self):
        with self.assertRaises(HTTPException) as context:
            self.convert(target_format="nope")
        self.assertEqual(context.exception.status_code, 400)

    def test_any_source_to_any_target_through_the_table(self):
        self.convert(target_format="json")
        self.source = self.folder / "terms.json"
        back = self.folder / "back"
        back.mkdir()
        result = self.convert(source_format="json", target_format="md", folder=back, target_template="term")
        self.assertEqual((back / "terms.md").read_text(encoding="utf-8"), "# 章\n✦a▶1\n")
        self.assertEqual(result["terms"], 1)

    def test_template_mismatch_is_reported(self):
        self.source = self.folder / "plain.csv"
        self.source.write_text("名稱\na\n", encoding="utf-8")
        with self.assertRaises(HTTPException) as context:
            self.convert(source_format="csv", target_format="md", target_template="term")
        self.assertEqual(context.exception.status_code, 422)
        self.assertIn("術語", context.exception.detail)

    def test_md_target_needs_known_template(self):
        with self.assertRaises(HTTPException) as context:
            self.convert(target_format="md")
        self.assertEqual(context.exception.status_code, 400)

    def test_plain_md_accepts_any_table(self):
        self.source = self.folder / "plain.csv"
        self.source.write_text("名稱\na\n", encoding="utf-8")
        target = self.folder / "plain.md"
        result = self.convert(source_format="csv", target_format="md", target_template="plain")
        self.assertEqual(target.read_text(encoding="utf-8"), "a\n")
        self.assertTrue(result["lossy"])

    def test_detect(self):
        result = detect_endpoint(DetectRequest(source_format="md", source_path=str(self.source)))
        self.assertEqual(result, {"template": "term", "source_template": "term", "term_mismatch": {"missing": [], "extra": []}})

    def test_detect_failure_returns_empty(self):
        result = detect_endpoint(DetectRequest(source_format="md", source_path=str(self.folder / "missing.md")))
        self.assertEqual(result["template"], "")


KNOWLEDGE_CSV = """section:category,term:category,abbr,original,definition:longtext,example:longtext,url:url
知識領域,系統科學,,systems science,研究複雜系統,,https://en.wikipedia.org/wiki/Systems_science
知識領域,哲學,,philosophy,研究存在,,https://en.wikipedia.org/wiki/Philosophy
知識領域,哲學/元\\/後設,,meta,表示超越,,https://en.wikipedia.org/wiki/Meta_(prefix)
知識領域,哲學/形上學/本體論,,ontology,研究存在本質,,
"""


def table_of(csv_text: str):
    return read_csv(csv_text.encode("utf-8"))[0]


class TemplateTest(unittest.TestCase):
    def test_detects_term_settings_plain(self):
        self.assertEqual(detect_template(table_of(KNOWLEDGE_CSV)), "term")
        self.assertEqual(detect_template(table_of("path:category,value\na,1\n")), "settings")
        self.assertEqual(detect_template(table_of("content:longtext,section:category\n內文,甲\n")), "plain")
        self.assertEqual(detect_template(table_of("名稱\na\n")), "")

    def test_matching_ignores_type_and_description(self):
        header = "section,term:category(說明),abbr,original,definition,example,url\n"
        self.assertTrue(TERM_TEMPLATE.matches(table_of(header)))

    def test_optional_columns_do_not_count_as_missing(self):
        table = table_of("section,term,definition,example\n")
        self.assertEqual(TERM_TEMPLATE.mismatch(table), ([], []))
        self.assertEqual(detect_template(table), "term")
        self.assertEqual(TERM_TEMPLATE.mismatch(table_of("section,definition,example\n")), (["term"], []))

    def test_mismatch_lists_missing_and_extra(self):
        header = "章節:category,term:category,abbr,original,definition,example,url\n"
        self.assertEqual(TERM_TEMPLATE.mismatch(table_of(header)), (["section"], ["章節"]))


class PlainMarkdownTest(unittest.TestCase):
    def test_multi_column_table_is_written_without_labels(self):
        markdown, info = table_to_plain_markdown(table_of(KNOWLEDGE_CSV))
        self.assertEqual(markdown, (
            "# 知識領域\n\n## 系統科學\nsystems science\n研究複雜系統\nhttps://en.wikipedia.org/wiki/Systems_science\n"
            "\n## 哲學\nphilosophy\n研究存在\nhttps://en.wikipedia.org/wiki/Philosophy\n"
            "\n### 元/後設\nmeta\n表示超越\nhttps://en.wikipedia.org/wiki/Meta_(prefix)\n"
            "\n### 形上學\n\n#### 本體論\nontology\n研究存在本質\n"
        ))
        self.assertTrue(info["lossy"])

    def test_two_column_round_trip(self):
        markdown = "前言\n\n# 甲\n內文一\n\n第二段\n\n## 乙\n\n# 丙/丁\n```\n# 不是標題\n```\n"
        table = markdown_to_plain_table(markdown)
        self.assertEqual(table.rows, [
            ["", "前言"], ["甲", "內文一\n\n第二段"], ["甲/乙", ""], ["丙\\/丁", "```\n# 不是標題\n```"],
        ])
        written, info = table_to_plain_markdown(table)
        self.assertEqual(written, markdown)
        self.assertFalse(info["lossy"])

    def test_missing_parent_headings_are_added(self):
        table = table_of("section:category,content:longtext\n甲/乙/丙,x\n")
        self.assertEqual(table_to_plain_markdown(table)[0], "# 甲\n\n## 乙\n\n### 丙\nx\n")

    def test_read_markdown_picks_syntax(self):
        self.assertEqual([column.name for column in read_markdown("# 章\n✦a▶1\n".encode("utf-8"))[0].columns], ["section", "term", "definition", "example"])
        self.assertEqual(read_markdown("# 章\n內文\n".encode("utf-8"))[0].columns, PLAIN_TEMPLATE.columns)


if __name__ == "__main__":
    unittest.main()
