import base64
import os
from pathlib import Path
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config.load import resolve_project_path
from config.settings import first_value

router = APIRouter()

SCAN_PATHS_NAME = "markdownScanPaths"
SKIPPED_DIRECTORY = "node_modules"
NOTE_SUFFIX = ".md"
MAX_IMAGE_BYTES = 20 * 1024 * 1024
IMAGE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".bmp": "image/bmp",
    ".avif": "image/avif",
}


class AssetRequest(BaseModel):
    document: str
    target: str


def scan_roots() -> list[Path]:
    entries = [entry.strip().strip("\"'") for entry in first_value(SCAN_PATHS_NAME).split(";")]
    return [root for entry in entries if entry and (root := resolve_project_path(entry)).is_dir()]


def search_folder(root: Path, names: list[str]) -> Path | None:
    wanted = [[part.casefold() for part in Path(name).parts] for name in names]
    for current, directories, files in os.walk(root):
        directories[:] = sorted(name for name in directories if not name.startswith(".") and name != SKIPPED_DIRECTORY)
        for file in sorted(files):
            path = Path(current, file)
            parts = [part.casefold() for part in path.parts]
            if any(parts[-len(tail):] == tail for tail in wanted):
                return path
    return None


def find_target(document: str, names: list[str]) -> Path | None:
    base = resolve_project_path(document.strip().strip("\"'")).parent
    for name in names:
        if (base / name).is_file():
            return base / name
    relative = [name for name in names if not Path(name).is_absolute()]
    if not relative:
        return None
    return next((found for root in scan_roots() if (found := search_folder(root, relative))), None)


def require_local(request_mark: str) -> None:
    if request_mark != "1":
        raise HTTPException(status_code=403, detail="拒絕非本機頁面的請求")


@router.post("/markdown-image")
def markdown_image_endpoint(req: AssetRequest, x_local_request: str = Header("")):
    require_local(x_local_request)
    target = req.target.strip()
    content_type = IMAGE_TYPES.get(Path(target).suffix.lower())
    if not content_type:
        raise HTTPException(status_code=415, detail=f"不支援的圖片格式：{target}")
    try:
        path = find_target(req.document, [target])
        if path is None:
            raise HTTPException(status_code=404, detail=f"找不到圖片：{target}")
        if path.stat().st_size > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail=f"圖片太大：{target}")
        data = base64.b64encode(path.read_bytes()).decode("ascii")
    except OSError as error:
        raise HTTPException(status_code=404, detail=str(error))
    return {"url": f"data:{content_type};base64,{data}"}


@router.post("/markdown-link")
def markdown_link_endpoint(req: AssetRequest, x_local_request: str = Header("")):
    require_local(x_local_request)
    target = req.target.strip()
    if not target:
        raise HTTPException(status_code=400, detail="連結沒有目標")
    names = [target] if target.lower().endswith(NOTE_SUFFIX) else [target + NOTE_SUFFIX, target]
    try:
        path = find_target(req.document, names)
    except OSError as error:
        raise HTTPException(status_code=404, detail=str(error))
    if path is None:
        raise HTTPException(status_code=404, detail=f"找不到連結的檔案：{target}")
    return {"path": os.path.abspath(path)}
