import os
import re
from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from document.file import LoadRequest, TextFile, existing_file, modified_time, write_atomically
from schema.parse import UTF8_BOM

router = APIRouter()

TEXT_SUFFIXES = ('.md', '.json', '.yaml', '.yml', '.toml')
LINE_BREAK = re.compile(r'\r\n|\r|\n')


class SaveTextRequest(BaseModel):
    filepath: str
    text: str
    expected_mtime: str | None


def text_document(path_text: str) -> Path:
    path = existing_file(path_text)
    if path.suffix.lower() not in TEXT_SUFFIXES:
        raise HTTPException(status_code=400, detail=f"只支援 {'、'.join(TEXT_SUFFIXES)} 檔案：{path_text}")
    return path


def read_text(path: Path) -> TextFile:
    source = TextFile.read(path)
    line_breaks = set(LINE_BREAK.findall(source.text))
    if '\r' in line_breaks or len(line_breaks) > 1:
        raise HTTPException(status_code=415, detail=f"換行格式不一致或使用單獨的 CR，為避免改到其他行，無法開啟或儲存：{path.name}")
    return source


@router.post("/load-text")
def load_text_endpoint(req: LoadRequest):
    try:
        path = text_document(req.path)
        mtime = modified_time(path)
        text = read_text(path).text.replace('\r\n', '\n')
        return {"text": text, "filename": path.name, "path": os.path.abspath(path), "mtime": mtime}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except UnicodeDecodeError:
        raise HTTPException(status_code=415, detail=f"不是 UTF-8 編碼：{req.path}")


@router.post("/save-text")
def save_text_endpoint(req: SaveTextRequest):
    try:
        path = text_document(req.filepath)
        if req.expected_mtime is not None and req.expected_mtime != modified_time(path):
            raise HTTPException(status_code=409, detail="conflict")
        if '\r' in req.text:
            raise HTTPException(status_code=400, detail="內容的換行必須是 LF")
        source = read_text(path)
        text = req.text.replace('\n', source.eol)
        write_atomically(path, UTF8_BOM + text if source.has_bom else text)
        return {"status": "success", "mtime": modified_time(path)}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except PermissionError:
        raise HTTPException(status_code=423, detail=f"檔案被其他程式佔用，原檔未變更：{req.filepath}")
    except UnicodeDecodeError:
        raise HTTPException(status_code=415, detail=f"不是 UTF-8 編碼：{req.filepath}")
