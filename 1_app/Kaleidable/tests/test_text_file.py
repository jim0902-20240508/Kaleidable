import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from document.file import LoadRequest
from document.text_file import SaveTextRequest, load_text_endpoint, router, save_text_endpoint

BOM = b"\xef\xbb\xbf"
ROUND_TRIPS = {
    "LF": "# 標題\n內容\n".encode("utf-8"),
    "LF 沒有結尾換行": "# 標題\n內容".encode("utf-8"),
    "CRLF": "# 標題\r\n內容\r\n".encode("utf-8"),
    "CRLF 沒有結尾換行": "# 標題\r\n內容".encode("utf-8"),
    "CRLF 多個結尾換行": "內容\r\n\r\n\r\n".encode("utf-8"),
    "BOM 與 LF": BOM + "內容\n".encode("utf-8"),
    "BOM 與 CRLF": BOM + "內容\r\n".encode("utf-8"),
    "只有 BOM": BOM,
    "空檔": b"",
    "只有一行": "內容".encode("utf-8"),
    "只有換行": b"\n",
    "其他分行字元與行尾空白": "a b\u0085c\x0bd  \n\te\n".encode("utf-8"),
}


class TextFileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.file = Path(self.tmp.name) / "note.md"

    def tearDown(self):
        self.tmp.cleanup()

    def load(self) -> dict:
        return load_text_endpoint(LoadRequest(path=f'"{self.file}"'))

    def save(self, text: str, expected_mtime: str | None = None) -> dict:
        return save_text_endpoint(SaveTextRequest(filepath=str(self.file), text=text, expected_mtime=expected_mtime))

    def assert_status(self, status: int, action) -> None:
        with self.assertRaises(HTTPException) as caught:
            action()
        self.assertEqual(caught.exception.status_code, status)

    def test_unchanged_text_keeps_every_byte(self):
        for name, data in ROUND_TRIPS.items():
            with self.subTest(name):
                self.file.write_bytes(data)
                loaded = self.load()
                self.assertNotIn("\r", loaded["text"])
                self.assertFalse(loaded["text"].startswith("﻿"))
                self.save(loaded["text"], loaded["mtime"])
                self.assertEqual(self.file.read_bytes(), data)

    def test_load_returns_name_and_absolute_path(self):
        self.file.write_bytes(b"a\n")
        loaded = self.load()
        self.assertEqual((loaded["filename"], loaded["path"]), ("note.md", os.path.abspath(self.file)))

    def test_edit_changes_only_the_edited_line(self):
        self.file.write_bytes(BOM + "一  \r\n二\r\n\r\n三".encode("utf-8"))
        loaded = self.load()
        self.save(loaded["text"].replace("二", "改"), loaded["mtime"])
        self.assertEqual(self.file.read_bytes(), BOM + "一  \r\n改\r\n\r\n三".encode("utf-8"))

    def test_final_newline_follows_the_edited_text(self):
        self.file.write_bytes(b"a\r\nb\r\n")
        self.save("a\nb")
        self.assertEqual(self.file.read_bytes(), b"a\r\nb")
        self.save("a\nb\n")
        self.assertEqual(self.file.read_bytes(), b"a\r\nb\r\n")

    def test_file_without_line_breaks_uses_default(self):
        self.file.write_bytes(b"a")
        self.save("a\nb\n")
        self.assertEqual(self.file.read_bytes(), b"a\r\nb\r\n")

    def test_text_can_be_cleared(self):
        self.file.write_bytes(b"a\n")
        self.save("")
        self.assertEqual(self.file.read_bytes(), b"")

    def test_refuses_unsupported_encodings_and_line_breaks(self):
        for name, data in {"mixed": b"a\r\nb\n", "cr": b"a\rb\r", "crlf and cr": b"a\r\nb\rc", "big5": "測試".encode("big5"), "utf-16": "a\n".encode("utf-16")}.items():
            with self.subTest(name):
                self.file.write_bytes(data)
                self.assert_status(415, self.load)
                self.assert_status(415, lambda: self.save("new\n"))
                self.assertEqual(self.file.read_bytes(), data)

    def test_refuses_text_with_cr(self):
        self.file.write_bytes(b"a\n")
        self.assert_status(400, lambda: self.save("a\r\nb"))
        self.assertEqual(self.file.read_bytes(), b"a\n")

    def test_only_text_documents(self):
        for name in ("note.txt", "note.csv", "note"):
            with self.subTest(name):
                self.file = Path(self.tmp.name) / name
                self.file.write_bytes(b"a\n")
                self.assert_status(400, self.load)
                self.assert_status(400, lambda: self.save("b\n"))
                self.assertEqual(self.file.read_bytes(), b"a\n")
        self.file = Path(self.tmp.name) / "UPPER.MD"
        self.file.write_bytes(b"a\n")
        self.assertEqual(self.load()["text"], "a\n")

    def test_missing_file_is_not_created(self):
        self.assert_status(404, self.load)
        self.assert_status(404, lambda: self.save("a"))
        self.assertFalse(self.file.exists())

    def test_external_change_is_a_conflict_until_overwritten(self):
        self.file.write_bytes(b"a\n")
        loaded = self.load()
        saved = self.save("b\n", loaded["mtime"])
        self.file.write_bytes(b"external\n")
        changed = int(saved["mtime"]) + 10**9
        os.utime(self.file, ns=(changed, changed))
        self.assert_status(409, lambda: self.save("c\n", saved["mtime"]))
        self.assertEqual(self.file.read_bytes(), b"external\n")
        self.save("c\n", None)
        self.assertEqual(self.file.read_bytes(), b"c\n")

    def test_expected_mtime_is_required(self):
        self.file.write_bytes(b"a\n")
        app = FastAPI()
        app.include_router(router, prefix="/api")
        client = TestClient(app)
        body = {"filepath": str(self.file), "text": "b\n"}
        self.assertEqual(client.post("/api/save-text", json=body).status_code, 422)
        self.assertEqual(self.file.read_bytes(), b"a\n")
        self.assertEqual(client.post("/api/save-text", json={**body, "expected_mtime": None}).status_code, 200)
        self.assertEqual(self.file.read_bytes(), b"b\n")

    @unittest.skipUnless(sys.platform == 'win32', '檔案鎖只在 Windows 擋住取代')
    def test_locked_file_reports_423_and_keeps_original(self):
        self.file.write_bytes(b"a\n")
        with open(self.file, "rb"), patch("document.file.REPLACE_RETRY_SECONDS", 0):
            self.assert_status(423, lambda: self.save("b\n"))
        self.assertEqual(self.file.read_bytes(), b"a\n")
        self.assertEqual(list(Path(self.tmp.name).glob("*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
