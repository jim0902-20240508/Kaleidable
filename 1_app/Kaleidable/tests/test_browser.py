import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from config import browser, settings

LOCAL = {"X-Local-Request": "1"}
URL = "https://example.com/a?b=1"


class OpenPrivateTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.program = self.folder / "browser.exe"
        self.program.touch()
        self.default = self.write_settings("default.csv", self.program, "--incognito")
        self.lists = self.folder / "config-lists.json"
        for name, value in {"LISTS_FILE": self.lists, "DEFAULT_SETTINGS": self.default}.items():
            patcher = patch.object(settings, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.object(browser.subprocess, "Popen")
        self.popen = patcher.start()
        self.addCleanup(patcher.stop)
        app = FastAPI()
        app.include_router(browser.router, prefix="/api")
        self.client = TestClient(app)

    def write_settings(self, name, program, arguments):
        path = self.folder / name
        rows = "".join(f"\u8a2d\u5b9a/{key},{key}: {value}\n" for key, value in ((browser.PROGRAM_NAME, program), (browser.ARGUMENTS_NAME, arguments)))
        path.write_text(f"\ufeffpath:category,value\n{rows}", encoding="utf-8")
        return path

    def write_lists(self, *entries):
        self.lists.write_text(json.dumps({"lists": {"settings": list(entries)}}), encoding="utf-8")

    def post(self, urls, headers=LOCAL):
        return self.client.post("/api/open-private", json={"urls": urls}, headers=headers)

    def test_starts_program_with_argument_list(self):
        self.assertEqual(self.post([URL, "http://localhost:80/"]).status_code, 200)
        self.popen.assert_called_once_with([str(self.program), "--incognito", URL, "http://localhost:80/"])

    def test_first_filled_enabled_settings_wins(self):
        empty = self.write_settings("empty.csv", "", "")
        top = self.write_settings("top.csv", "", "--private")
        low = self.write_settings("low.csv", self.program, "--low")
        disabled = self.write_settings("disabled.csv", self.program, "--disabled")
        self.write_lists(
            {"path": str(disabled), "enabled": False},
            {"path": str(self.folder / "missing.csv"), "enabled": True},
            {"path": str(empty), "enabled": True},
            {"path": str(top), "enabled": True},
            {"path": str(low), "enabled": True},
        )
        self.assertEqual(self.post([URL]).status_code, 200)
        self.popen.assert_called_once_with([str(self.program), "--private", URL])

    def test_invalid_lists_use_default(self):
        for content in ("{", "[]", '{"lists": {"settings": ["a"]}}'):
            with self.subTest(content=content):
                self.lists.write_text(content, encoding="utf-8")
                self.assertEqual(settings.settings_files(), [self.default])

    def test_first_existing_candidate_is_used(self):
        self.write_settings("default.csv", f"{self.folder / 'missing.exe'};{self.program};", "--incognito")
        self.assertEqual(self.post([URL]).status_code, 200)
        self.popen.assert_called_once_with([str(self.program), "--incognito", URL])

    def test_rejects_request_without_local_check(self):
        self.assertEqual(self.post([URL], headers={}).status_code, 403)
        self.popen.assert_not_called()

    def test_rejects_all_when_any_url_is_invalid(self):
        for url in ("file:///C:/a.exe", "javascript:alert(1)", "--no-sandbox", "https://", "https://a b", "https://a\n", "http://[", ""):
            with self.subTest(url=url):
                self.assertEqual(self.post([URL, url]).status_code, 400)
        self.assertEqual(self.post([]).status_code, 400)
        self.assertEqual(self.post([URL] * (browser.MAX_URLS + 1)).status_code, 400)
        self.popen.assert_not_called()

    def test_reports_missing_program_and_start_failure(self):
        self.popen.side_effect = OSError("失敗")
        self.assertEqual(self.post([URL]).status_code, 500)
        self.program.unlink()
        self.assertEqual(self.post([URL]).status_code, 404)

    def test_splits_arguments(self):
        self.assertEqual(browser.split_arguments(r'--a --dir="C:\My Data" "x y"'), ["--a", r"--dir=C:\My Data", "x y"])
        self.assertEqual(browser.split_arguments(""), [])


if __name__ == "__main__":
    unittest.main()
