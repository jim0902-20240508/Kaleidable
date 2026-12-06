import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config.settings import first_value
from convert.api import find_format, source_file, target_file
from document.file import write_atomically

router = APIRouter()

FILTER_FILE = Path(__file__).resolve().parent / "document.lua"
SETTING_PATH = "功能/外部/轉換器/Pandoc"
PROGRAM_NAME = "pandocProgram"
READER_NAME = "pandocReader"
TIMEOUT_NAME = "pandocTimeout"
FONT_NAME = "latexFont"
DEFAULT_TIMEOUT = 60
INSTALL_COMMANDS = {"win32": "winget install --id JohnMacFarlane.Pandoc", "darwin": "brew install pandoc"}
INSTALL_COMMAND = INSTALL_COMMANDS.get(sys.platform, "sudo apt install pandoc")
WRITERS = {"html": "html5", "docx": "docx", "latex": "latex"}
COLOR_NAMES = {"red", "orange", "yellow", "green", "blue", "purple", "brown", "black", "white"}
COLOR_RE = re.compile(r'[0-9a-f]{6}')
READER_RE = re.compile(r'[a-z0-9_]+(?:[+-][a-z0-9_]+)*')
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class Palette(BaseModel):
    fg: dict[str, str]
    bg: dict[str, str]
    text: str


class DocumentRequest(BaseModel):
    target_format: str
    target_template: str = ""
    source_path: str
    text: str
    palette: Palette
    target_folder: str = ""
    overwrite: bool = False
    to_clipboard: bool = False


def check_palette(palette: Palette) -> None:
    has_names = set(palette.fg) == COLOR_NAMES and set(palette.bg) == COLOR_NAMES | {"default"}
    if not has_names or not all(COLOR_RE.fullmatch(color) for color in [*palette.fg.values(), *palette.bg.values(), palette.text]):
        raise HTTPException(status_code=400, detail="顏色必須是 6 位小寫色碼，且包含所有顏色")


def find_program() -> str:
    name = first_value(PROGRAM_NAME).strip('"') or "pandoc"
    program = shutil.which(name)
    if program is None:
        raise HTTPException(status_code=404, detail=f"找不到 pandoc：{name}。請執行 {INSTALL_COMMAND} 後重新啟動，或在設定「{SETTING_PATH}」的 {PROGRAM_NAME} 填入完整路徑")
    return program


def find_reader() -> str:
    reader = first_value(READER_NAME)
    if not READER_RE.fullmatch(reader):
        raise HTTPException(status_code=400, detail=f"設定「{SETTING_PATH}」的 {READER_NAME} 格式不正確：{reader}")
    return reader


def find_timeout() -> float:
    try:
        seconds = float(first_value(TIMEOUT_NAME))
    except ValueError:
        return DEFAULT_TIMEOUT
    return seconds if 0 < seconds < float("inf") else DEFAULT_TIMEOUT


def build_command(req: DocumentRequest, source: Path) -> list[str]:
    options = {"mode": req.target_template, **req.palette.model_dump()}
    command = [
        find_program(), "--from", find_reader(), "--to", WRITERS[req.target_format], "--standalone",
        "--lua-filter", str(FILTER_FILE), "--resource-path", str(source.parent),
        "--metadata", f"kaleidable={json.dumps(options)}", "--output", "-",
    ]
    if req.target_format == "html":
        command += ["--metadata", f"pagetitle={source.stem}"]
    font = first_value(FONT_NAME)
    if req.target_format == "latex" and font:
        command += ["--variable", f"CJKmainfont={font}"]
    return command


def run_pandoc(command: list[str], text: str) -> tuple[bytes, list[str]]:
    timeout = find_timeout()
    try:
        result = subprocess.run(command, input=text.encode("utf-8"), capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail=f"pandoc 執行超過 {timeout:g} 秒，已中止")
    except OSError as error:
        raise HTTPException(status_code=500, detail=f"無法執行 pandoc：{error}")
    messages = result.stderr.decode("utf-8", errors="replace").strip()
    if result.returncode != 0:
        raise HTTPException(status_code=422, detail=f"pandoc 轉換失敗：{messages or result.returncode}")
    return result.stdout, messages.splitlines()


@router.post("/convert/document")
def document_endpoint(req: DocumentRequest, x_local_request: str = Header("")):
    if x_local_request != "1":
        raise HTTPException(status_code=403, detail="拒絕非本機頁面的請求")
    target_format = find_format(req.target_format)
    if req.target_template not in target_format.documents:
        raise HTTPException(status_code=400, detail=f"{target_format.id} 沒有這個文件寫法：{req.target_template}")
    if req.to_clipboard and target_format.binary:
        raise HTTPException(status_code=400, detail=f"{target_format.full_name} 無法輸出到剪貼簿")
    check_palette(req.palette)
    source = source_file(req.source_path)
    if req.to_clipboard:
        content, warnings = run_pandoc(build_command(req, source), req.text)
        return {"text": content.decode("utf-8"), "warnings": warnings}
    target = target_file(source, req.target_folder, target_format.extension)
    if source.resolve() == target.resolve():
        raise HTTPException(status_code=400, detail="輸出路徑不可與來源相同")
    if target.exists() and not req.overwrite:
        raise HTTPException(status_code=409, detail="exists")
    content, warnings = run_pandoc(build_command(req, source), req.text)
    write_atomically(target, content)
    return {"target": str(target), "warnings": warnings}
