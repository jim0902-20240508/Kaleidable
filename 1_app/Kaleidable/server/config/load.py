from pathlib import Path
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter()

ROOT_DIR = Path(__file__).resolve().parent.parent.parent

def resolve_project_path(path_str: str | None) -> Path:
    cleaned = (path_str or "").strip()
    if not cleaned:
        raise FileNotFoundError("尚未指定檔案路徑")
    p = Path(cleaned)
    if not p.is_absolute():
        return ROOT_DIR / p
    return p

class ReadTextRequest(BaseModel):
    path: str


@router.post("/read-text")
def read_text_endpoint(req: ReadTextRequest):
    raw_path = (req.path or "").strip().strip("\"'").strip()
    try:
        target_path = resolve_project_path(raw_path)
    except FileNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error))
    if not target_path.is_file():
        raise HTTPException(status_code=404, detail=f"找不到檔案：{raw_path}")
    try:
        return {"text": target_path.read_text(encoding="utf-8")}
    except (OSError, UnicodeDecodeError) as error:
        raise HTTPException(status_code=500, detail=f"讀取失敗：{raw_path}（{error}）")
