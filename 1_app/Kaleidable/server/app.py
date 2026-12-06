# # 1 伺服器入口與模組動態載入
# ## 1-1 模組清單定義

import os
import sys
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

SERVER_DIR = Path(__file__).parent.resolve()
BASE_DIR = SERVER_DIR.parent
SRC_DIR = BASE_DIR / "src"

sys.path.insert(0, str(SERVER_DIR))

MODULES = [
    {
        "name": "environment",
        "api": [],
        "entry": [],
        "css": ["environment/resize.css"],
    },
    {
        "name": "config",
        "api": [("router", "config.load"), ("router", "config.browser")],
        "entry": [],
        "css": [],
    },
    {
        "name": "data",
        "api": [("router", "document.file"), ("router", "document.text_file"), ("router", "document.assets"), ("router", "link.title")],
        "entry": [],
        "css": [],
    },
    {
        "name": "table",
        "api": [],
        "entry": ["table/table.js"],
        "css": ["search/toolbar.css", "table/table.css", "views/views.css"],
    },
    {
        "name": "url-preview",
        "api": [],
        "entry": ["table/url-preview.js"],
        "css": ["table/url-preview.css"],
    },
    {
        "name": "select",
        "api": [],
        "entry": ["range/select.js"],
        "css": [],
    },
    {
        "name": "cell",
        "api": [],
        "entry": ["edit/cell.js"],
        "css": [],
    },
    {
        "name": "row-detail",
        "api": [],
        "entry": ["markdown/hover-expand.js", "edit/row-detail.js"],
        "css": ["markdown/markdown.css", "markdown/table/grid.css", "edit/row-detail.css"],
    },
    {
        "name": "row",
        "api": [],
        "entry": ["structure/row.js"],
        "css": ["structure/insert-line.css"],
    },
    {
        "name": "clipboard",
        "api": [],
        "entry": ["range/clipboard.js"],
        "css": [],
    },
    {
        "name": "undo",
        "api": [],
        "entry": ["document/undo.js"],
        "css": [],
    },
    {
        "name": "page-hotkeys",
        "api": [],
        "entry": ["tabs/page-hotkeys.js"],
        "css": ["search/batch/window.css"],
    },
    {
        "name": "outline",
        "api": [],
        "entry": ["outline/panel.js"],
        "css": ["outline/panel.css"],
    },
    {
        "name": "convert",
        "api": [("router", "convert.api"), ("router", "convert.document"), ("router", "projection.api")],
        "entry": ["convert/menu.js"],
        "css": ["convert/export.css"],
    },
]

app = FastAPI(title="Kaleidable")


# ## 1-2 模組掃描與 router 註冊

def load_module_apis() -> list[dict]:
    # 依模組清單掛載存在的 API 模組，並回傳前端載入資訊
    installed = []
    for mod in MODULES:
        api_ok = True
        for attr, module_path in mod["api"]:
            try:
                module = __import__(module_path, fromlist=[attr])
                app.include_router(getattr(module, attr), prefix="/api")
            except Exception as e:
                print(f"[WARN] 載入 {module_path} 失敗: {e}")
                api_ok = False

        css_present = [c for c in mod.get("css", []) if (SRC_DIR / c).exists()]
        entries_present = [e for e in mod["entry"] if (SRC_DIR / e).exists()]
        installed.append({
            "name": mod["name"],
            "entry": entries_present,
            "css": css_present,
            "api": api_ok,
        })
    return installed


INSTALLED = load_module_apis()


# ## 1-3 模組清單 API 與靜態檔案掛載

@app.get("/api/modules")
def get_modules():
    # 回傳已安裝模組清單
    return {"modules": INSTALLED}


@app.get("/")
def get_index():
    # 回傳首頁 HTML
    file_path = SRC_DIR / "index.html"

    return FileResponse(file_path, headers={
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0"
    })


@app.get("/favicon.ico")
def get_favicon():
    favicon_path = SRC_DIR / "favicon.ico"
    if favicon_path.exists():
        return FileResponse(favicon_path)
    return Response(status_code=204)


class NoCacheStaticFiles(StaticFiles):
    def is_not_modified(self, response_headers, request_headers) -> bool:
        return False

    async def get_response(self, path: str, scope) -> Response:
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
        return response


app.mount("/", NoCacheStaticFiles(directory=str(SRC_DIR), html=False), name="static")
