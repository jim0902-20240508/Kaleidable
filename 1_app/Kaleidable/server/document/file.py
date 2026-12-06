import csv
import os
import tempfile
import threading
import time
from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from schema.parse import UTF8_BOM, Column
from schema.templates import ConversionError
from document.formats import format_table_file, parse_table_file
from config.load import resolve_project_path

router = APIRouter()

DEFAULT_EOL = '\r\n'


class LoadRequest(BaseModel):
    path: str


class SaveRequest(BaseModel):
    filepath: str
    columns: list[dict]
    rows: list[list[str]]
    allow_empty: bool = False
    expected_mtime: str | None = None


class TextFile:
    def __init__(self, raw: str):
        self.has_bom = raw.startswith(UTF8_BOM)
        self.text = raw[1:] if self.has_bom else raw
        self.eol = '\r\n' if '\r\n' in self.text else ('\n' if '\n' in self.text else DEFAULT_EOL)
        self.final_newline = self.text.endswith('\n') or not self.text

    @classmethod
    def read(cls, path: Path) -> "TextFile":
        return cls(path.read_bytes().decode('utf-8'))


REPLACE_ATTEMPTS = 20
REPLACE_RETRY_SECONDS = 0.05

_path_locks: dict[str, threading.Lock] = {}
_path_locks_guard = threading.Lock()


def _lock_for(path: Path) -> threading.Lock:
    key = os.path.normcase(str(path.resolve()))
    with _path_locks_guard:
        return _path_locks.setdefault(key, threading.Lock())


def _replace_with_retry(source: Path, target: Path) -> None:
    for attempt in range(REPLACE_ATTEMPTS):
        try:
            os.replace(source, target)
            return
        except PermissionError:
            if attempt == REPLACE_ATTEMPTS - 1:
                raise
            time.sleep(REPLACE_RETRY_SECONDS)


def write_atomically(path: Path, content: str | bytes) -> None:
    data = content.encode('utf-8') if isinstance(content, str) else content
    with _lock_for(path):
        descriptor, temporary_name = tempfile.mkstemp(prefix=f'.{path.name}.', suffix='.tmp', dir=path.parent)
        temporary = Path(temporary_name)
        try:
            with os.fdopen(descriptor, 'wb') as handle:
                handle.write(data)
            _replace_with_retry(temporary, path)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise


def modified_time(path: Path) -> str:
    return str(path.stat().st_mtime_ns)


def existing_file(path_text: str) -> Path:
    path = resolve_project_path(path_text.strip().strip("\"'"))
    if not path.is_file():
        raise FileNotFoundError(f"找不到檔案：{path_text}")
    return path


@router.post("/load")
def load_endpoint(req: LoadRequest):
    try:
        path = existing_file(req.path)
        table = parse_table_file(path, TextFile.read(path).text)
        return {"columns": [column.to_dict() for column in table.columns], "rows": table.rows, "filename": path.name, "path": os.path.abspath(path), "mtime": modified_time(path)}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except UnicodeDecodeError:
        raise HTTPException(status_code=415, detail=f"不是 UTF-8 編碼：{req.path}")
    except csv.Error as e:
        raise HTTPException(status_code=400, detail=f"CSV 格式錯誤：{e}")
    except ConversionError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/save")
def save_endpoint(req: SaveRequest):
    try:
        path = existing_file(req.filepath)
        if req.expected_mtime is not None and req.expected_mtime != modified_time(path):
            raise HTTPException(status_code=409, detail="conflict")
        source = TextFile.read(path)
        if not req.columns:
            raise HTTPException(status_code=400, detail="沒有欄可儲存，已取消以免清空檔案")
        if not req.rows and not req.allow_empty and parse_table_file(path, source.text).rows:
            raise HTTPException(status_code=400, detail="沒有資料排可儲存，已取消以免清空檔案")
        columns = [Column.from_dict(column) for column in req.columns]
        text = format_table_file(path, columns, req.rows, source)
        write_atomically(path, text)
        return {"status": "success", "mtime": modified_time(path)}
    except HTTPException:
        raise
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except PermissionError:
        raise HTTPException(status_code=423, detail=f"檔案被其他程式佔用，原檔未變更：{req.filepath}")
    except UnicodeDecodeError:
        raise HTTPException(status_code=415, detail=f"不是 UTF-8 編碼：{req.filepath}")
    except csv.Error as e:
        raise HTTPException(status_code=400, detail=f"CSV 格式錯誤：{e}")
    except ConversionError as e:
        raise HTTPException(status_code=400, detail=str(e))
