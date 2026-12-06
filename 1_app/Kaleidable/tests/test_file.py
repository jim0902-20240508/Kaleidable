import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from config.load import ROOT_DIR, resolve_project_path
from document.file import LoadRequest, SaveRequest, TextFile, load_endpoint, save_endpoint


class ResolvePathTest(unittest.TestCase):
    def test_relative_path_resolves_from_project_root(self):
        self.assertEqual(resolve_project_path("notes/a.csv"), ROOT_DIR / "notes/a.csv")

    def test_empty_path_raises(self):
        with self.assertRaises(FileNotFoundError):
            resolve_project_path("  ")


class LoadSaveTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.file = Path(self.tmp.name) / "table.csv"

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, data: bytes) -> None:
        self.file.write_bytes(data)

    def load(self) -> dict:
        return load_endpoint(LoadRequest(path=f'"{self.file}"'))

    def save(self, columns: list[dict], rows: list[list[str]]) -> bytes:
        save_endpoint(SaveRequest(filepath=str(self.file), columns=columns, rows=rows))
        return self.file.read_bytes()

    def test_load_returns_absolute_path(self):
        self.file.write_bytes("名稱\na\n".encode("utf-8"))
        indirect = self.file.parent / "sub" / ".." / self.file.name
        with patch("document.file.existing_file", return_value=indirect), patch("document.file.TextFile.read", return_value=TextFile("名稱\na\n")), patch("document.file.modified_time", return_value="1"):
            self.assertEqual(self.load()["path"], str(self.file))
        self.assertEqual(self.load()["path"], os.path.abspath(self.file))

    def test_load_returns_columns_and_rows(self):
        self.write("名稱,定義:longtext(說明)\na,1\n".encode("utf-8"))
        data = self.load()
        self.assertEqual(data["columns"][1], {"name": "定義", "type": "longtext", "options": [], "description": "說明"})
        self.assertEqual(data["rows"], [["a", "1"]])

    def test_save_keeps_bom_crlf_and_missing_final_newline(self):
        self.write(b"\xef\xbb\xbf" + "名稱,網址:url\r\na,x".encode("utf-8"))
        data = self.load()
        saved = self.save(data["columns"], [["b", "y"], ["a", "x"]])
        self.assertEqual(saved, b"\xef\xbb\xbf" + "名稱,網址:url\r\nb,y\r\na,x".encode("utf-8"))

    def test_save_keeps_lf(self):
        self.write("名稱\na\n".encode("utf-8"))
        self.assertEqual(self.save(self.load()["columns"], [["b"]]), "名稱\nb\n".encode("utf-8"))

    def test_unknown_type_falls_back_to_text(self):
        self.write("名稱\na\n".encode("utf-8"))
        saved = self.save([{"name": "名稱", "type": "bogus"}], [["a"]])
        self.assertEqual(saved, "名稱\na\n".encode("utf-8"))

    def test_save_with_expected_mtime_detects_external_change(self):
        self.write("名稱\na\n".encode("utf-8"))
        data = self.load()
        saved = save_endpoint(SaveRequest(filepath=str(self.file), columns=data["columns"], rows=[["b"]], expected_mtime=data["mtime"]))
        self.write("名稱\nexternal\n".encode("utf-8"))
        os.utime(self.file, ns=(int(saved["mtime"]) + 10**9, int(saved["mtime"]) + 10**9))
        with self.assertRaises(HTTPException) as caught:
            save_endpoint(SaveRequest(filepath=str(self.file), columns=data["columns"], rows=[["c"]], expected_mtime=saved["mtime"]))
        self.assertEqual(caught.exception.status_code, 409)
        self.assertEqual(self.file.read_bytes(), "名稱\nexternal\n".encode("utf-8"))

    def test_refuses_to_wipe_rows(self):
        self.write("名稱\na\n".encode("utf-8"))
        with self.assertRaises(HTTPException):
            self.save(self.load()["columns"], [])
        self.assertEqual(self.file.read_bytes(), "名稱\na\n".encode("utf-8"))

    def test_concurrent_saves_all_succeed_without_leftovers(self):
        self.write("名稱\na\n".encode("utf-8"))
        columns = self.load()["columns"]
        errors = []

        def save_one(value: str) -> None:
            try:
                save_endpoint(SaveRequest(filepath=str(self.file), columns=columns, rows=[[value]]))
            except Exception as error:
                errors.append(error)

        threads = [threading.Thread(target=save_one, args=(str(index),)) for index in range(30)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(errors, [])
        self.assertRegex(self.file.read_text(encoding="utf-8"), r"^名稱\n\d+\n$")
        self.assertEqual(list(Path(self.tmp.name).glob("*.tmp")), [])

    @unittest.skipUnless(sys.platform == 'win32', '檔案鎖只在 Windows 擋住取代')
    def test_locked_file_reports_423_and_keeps_original(self):
        self.write("名稱\na\n".encode("utf-8"))
        columns = self.load()["columns"]
        with open(self.file, "rb"), patch("document.file.REPLACE_RETRY_SECONDS", 0):
            with self.assertRaises(HTTPException) as context:
                self.save(columns, [["b"]])
        self.assertEqual(context.exception.status_code, 423)
        self.assertEqual(self.file.read_bytes(), "名稱\na\n".encode("utf-8"))

    def test_allow_empty_clears_rows(self):
        self.write("名稱\na\n".encode("utf-8"))
        columns = self.load()["columns"]
        save_endpoint(SaveRequest(filepath=str(self.file), columns=columns, rows=[], allow_empty=True))
        self.assertEqual(self.file.read_bytes(), "名稱\n".encode("utf-8"))

    def test_missing_file(self):
        with self.assertRaises(HTTPException) as context:
            load_endpoint(LoadRequest(path=str(self.file)))
        self.assertEqual(context.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
