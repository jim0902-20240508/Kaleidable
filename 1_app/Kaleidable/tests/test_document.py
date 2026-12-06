import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from config import settings
from convert import document

LOCAL = {"X-Local-Request": "1"}
PANDOC = shutil.which("pandoc")
READER = settings.read_values(settings.DEFAULT_SETTINGS)[document.READER_NAME]
PALETTE = {
    "fg": {name: "ff6666" for name in document.COLOR_NAMES} | {"black": "000000"},
    "bg": {name: "990000" for name in document.COLOR_NAMES | {"default"}} | {"white": "dadada"},
    "text": "dddddd",
}
SOURCE = (
    '**粗<span data-fg="red">紅</span>** <span data-bg="red">底 色</span> '
    '<span data-bg="white">白底</span> <span data-fg="#123456">自訂</span>\n\n'
    '<table><tr><td>格子</td></tr></table>\n'
)


class DocumentCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.source = self.folder / "筆記.md"
        self.source.write_text("原文", encoding="utf-8")
        self.lists = self.folder / "config-lists.json"
        self.default = self.write_settings("default.csv", {
            document.PROGRAM_NAME: PANDOC or "pandoc",
            document.READER_NAME: READER,
            document.TIMEOUT_NAME: "60",
            document.FONT_NAME: "Noto Sans TC",
        })
        for name, value in {"LISTS_FILE": self.lists, "DEFAULT_SETTINGS": self.default}.items():
            self.start(patch.object(settings, name, value))
        app = FastAPI()
        app.include_router(document.router, prefix="/api")
        self.client = TestClient(app)

    def start(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def write_settings(self, name, values):
        path = self.folder / name
        rows = "".join(f"設定/{key},{key}: {value}\n" for key, value in values.items())
        path.write_text(f"path:category,value\n{rows}", encoding="utf-8")
        return path

    def post(self, headers=LOCAL, **changes):
        body = {"target_format": "html", "target_template": "class", "source_path": str(self.source), "text": SOURCE, "palette": PALETTE}
        return self.client.post("/api/convert/document", json=body | changes, headers=headers)


class DocumentRequestTest(DocumentCase):
    def setUp(self):
        super().setUp()
        self.start(patch.object(document.shutil, "which", side_effect=lambda name: None if name == "missing" else f"C:/{name}.exe"))
        self.run = self.start(patch.object(document.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=b"result", stderr=b"[WARNING] a\n")))

    def command(self):
        return self.run.call_args.args[0]

    def test_writes_output_and_passes_source_by_stdin(self):
        response = self.post(target_format="latex", target_template="")
        self.assertEqual(response.json(), {"target": str(self.folder / "筆記.tex"), "warnings": ["[WARNING] a"]})
        self.assertEqual((self.folder / "筆記.tex").read_bytes(), b"result")
        self.assertEqual(self.run.call_args.kwargs["input"], SOURCE.encode("utf-8"))
        self.assertNotIn("shell", self.run.call_args.kwargs)
        command = self.command()
        self.assertEqual(command[command.index("--from") + 1], READER)
        self.assertEqual(command[command.index("--resource-path") + 1], str(self.folder))
        self.assertIn("CJKmainfont=Noto Sans TC", command)

    def test_passes_palette_and_mode(self):
        self.assertEqual(self.post(target_template="inline", to_clipboard=True).json()["text"], "result")
        value = next(item for item in self.command() if item.startswith("kaleidable="))
        self.assertEqual(json.loads(value.partition("=")[2]), {"mode": "inline", **PALETTE})

    def test_first_filled_settings_wins(self):
        empty = self.write_settings("empty.csv", {document.PROGRAM_NAME: ""})
        top = self.write_settings("top.csv", {document.PROGRAM_NAME: "top", document.TIMEOUT_NAME: "5"})
        low = self.write_settings("low.csv", {document.PROGRAM_NAME: "low"})
        self.lists.write_text(json.dumps({"lists": {"settings": [{"path": str(path), "enabled": True} for path in (empty, top, low)]}}), encoding="utf-8")
        self.assertEqual(self.post().status_code, 200)
        self.assertEqual(self.command()[0], "C:/top.exe")
        self.assertEqual(self.run.call_args.kwargs["timeout"], 5)

    def test_existing_output_needs_overwrite(self):
        target = self.folder / "筆記.html"
        target.write_bytes(b"old")
        self.assertEqual(self.post().status_code, 409)
        self.run.assert_not_called()
        self.assertEqual(self.post(overwrite=True).status_code, 200)
        self.assertEqual(target.read_bytes(), b"result")

    def test_failure_keeps_existing_output(self):
        target = self.folder / "筆記.html"
        target.write_bytes(b"old")
        self.run.return_value = SimpleNamespace(returncode=1, stdout=b"broken", stderr="錯誤".encode("utf-8"))
        response = self.post(overwrite=True)
        self.assertEqual(response.status_code, 422)
        self.assertIn("錯誤", response.json()["detail"])
        self.run.side_effect = subprocess.TimeoutExpired("pandoc", 60)
        self.assertEqual(self.post(overwrite=True).status_code, 504)
        self.assertEqual(target.read_bytes(), b"old")

    def test_missing_program_shows_install_command(self):
        self.write_settings("default.csv", {document.PROGRAM_NAME: "missing", document.READER_NAME: READER})
        response = self.post()
        self.assertEqual(response.status_code, 404)
        self.assertIn(document.INSTALL_COMMAND, response.json()["detail"])

    def test_rejects_invalid_requests(self):
        self.assertEqual(self.post(headers={}).status_code, 403)
        self.assertEqual(self.post(target_template="table").status_code, 400)
        self.assertEqual(self.post(target_format="md", target_template="plain").status_code, 400)
        self.assertEqual(self.post(target_format="docx", target_template="", to_clipboard=True).status_code, 400)
        self.assertEqual(self.post(palette=PALETTE | {"text": "red"}).status_code, 400)
        self.assertEqual(self.post(palette=PALETTE | {"fg": {}}).status_code, 400)
        self.run.assert_not_called()

    def test_rejects_invalid_reader(self):
        self.write_settings("default.csv", {document.PROGRAM_NAME: "pandoc", document.READER_NAME: "custom.lua"})
        self.assertEqual(self.post().status_code, 400)
        self.run.assert_not_called()


@unittest.skipUnless(PANDOC, "沒有安裝 pandoc")
class PandocOutputTest(DocumentCase):
    def text(self, **changes):
        response = self.post(to_clipboard=True, **changes)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["text"]

    def test_html_class(self):
        text = self.text()
        self.assertIn(".bg-red { background-color: #990000; }", text)
        self.assertIn('<span class="fg-red">紅</span>', text)
        self.assertIn('<mark class="bg-red bg-text">', text)
        self.assertIn('<mark class="bg-white bg-text-black">', text)
        self.assertIn('<span style="color:#123456">自訂</span>', text)

    def test_html_inline(self):
        text = self.text(target_template="inline")
        self.assertNotIn(".bg-red", text)
        self.assertIn('<span style="color:#ff6666">紅</span>', text)
        self.assertIn('<mark style="background-color:#990000;color:#dddddd">', text)

    def test_latex(self):
        text = self.text(target_format="latex", target_template="")
        self.assertIn("\\textcolor[HTML]{FF6666}{紅}", text)
        self.assertIn("\\KaleidableBackground{990000}{底}", text)
        self.assertIn("\\textcolor[HTML]{123456}{自訂}", text)
        self.assertIn("格子", text)

    def test_docx(self):
        response = self.post(target_format="docx", target_template="")
        self.assertEqual(response.status_code, 200, response.text)
        content = Path(response.json()["target"]).read_bytes()
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            xml = archive.read("word/document.xml").decode("utf-8")
        self.assertIn('<w:color w:val="FF6666"', xml)
        self.assertIn('w:fill="990000"', xml)
        self.assertIn('<w:color w:val="123456"', xml)
        self.assertIn("<w:tbl>", xml)


if __name__ == "__main__":
    unittest.main()
