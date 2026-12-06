import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config.settings import first_value

router = APIRouter()

PROGRAM_NAME = "privateProgram"
ARGUMENTS_NAME = "privateArguments"
MAX_URLS = 20
CONTROL_OR_SPACE_RE = re.compile(r'[\x00-\x20\x7f]')
ARGUMENT_RE = re.compile(r'(?:[^\s"]|"[^"]*")+')


class OpenPrivateRequest(BaseModel):
    urls: list[str]


def split_arguments(text: str) -> list[str]:
    return [argument.replace('"', '') for argument in ARGUMENT_RE.findall(text)]


def is_web_url(url: str) -> bool:
    if CONTROL_OR_SPACE_RE.search(url):
        return False
    try:
        parsed = urlsplit(url)
        return parsed.scheme in ("http", "https") and bool(parsed.hostname)
    except ValueError:
        return False


def find_program(candidates: str) -> str:
    names = [name for name in (part.strip().strip('"') for part in candidates.split(";")) if name]
    return next((found for name in names if (found := name if Path(name).is_file() else shutil.which(name))), "")


@router.post("/open-private")
def open_private_endpoint(req: OpenPrivateRequest, x_local_request: str = Header("")):
    if x_local_request != "1":
        raise HTTPException(status_code=403, detail="拒絕非本機頁面的請求")
    if not 0 < len(req.urls) <= MAX_URLS or not all(is_web_url(url) for url in req.urls):
        raise HTTPException(status_code=400, detail=f"只能開啟 1～{MAX_URLS} 個 http 或 https 網址")
    candidates = first_value(PROGRAM_NAME)
    program = find_program(candidates)
    if not program:
        raise HTTPException(status_code=404, detail=f"找不到瀏覽器：{candidates}")
    try:
        subprocess.Popen([program, *split_arguments(first_value(ARGUMENTS_NAME)), *req.urls])
    except OSError as error:
        raise HTTPException(status_code=500, detail=f"無法啟動瀏覽器：{error}")
    return {"status": "success"}
