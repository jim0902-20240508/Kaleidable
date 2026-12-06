import json
import re
import zlib
from html.parser import HTMLParser
from urllib.parse import quote, unquote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from config.browser import is_web_url
from config.settings import first_value

router = APIRouter()

TIMEOUT_NAME = "linkTitleTimeout"
API_KEY_NAME = "linkPreviewApiKey"
DEFAULT_TIMEOUT = 10.0
MAX_BYTES = 2 * 1024 * 1024
SNIFF_BYTES = 8192
USER_AGENT = "Mozilla/5.0 (compatible; LinkTitle/1.0)"
PREVIEW_URL = "https://api.linkpreview.net/"
PREVIEW_HEADER = "X-Linkpreview-Api-Key"
URL_SAFE = ":/?#[]@!$&'()*+,;=%-._~"
HTML_TYPES = ("text/html", "application/xhtml+xml")
CHARSET_RE = re.compile(rb'<meta[^>]+charset\s*=\s*["\']?\s*([A-Za-z0-9_-]+)', re.I)
CHARSET_ALIASES = {"gb2312": "gb18030", "gbk": "gb18030", "big5": "cp950", "shift_jis": "cp932"}


class LinkTitleRequest(BaseModel):
    url: str


class TitleParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.shared = ""
        self.inside = False
        self.done = False

    def handle_starttag(self, tag, attrs):
        if tag == "title" and not self.done:
            self.inside = True
        values = dict(attrs)
        if tag == "meta" and values.get("property") == "og:title" and not self.shared:
            self.shared = values.get("content") or ""

    def handle_endtag(self, tag):
        if tag == "title" and self.inside:
            self.inside = False
            self.done = True

    def handle_data(self, data):
        if self.inside:
            self.parts.append(data)

    def title(self) -> str:
        return " ".join(("".join(self.parts).strip() or self.shared).split())


def request_url(url: str) -> str:
    parts = urlsplit(url)
    netloc = parts.netloc if parts.netloc.isascii() else parts.netloc.encode("idna").decode("ascii")
    return urlunsplit((parts.scheme, netloc, quote(parts.path, safe=URL_SAFE), quote(parts.query, safe=URL_SAFE), ""))


def path_name(url: str) -> str:
    parts = urlsplit(url)
    return unquote(parts.path.rstrip("/").rsplit("/", 1)[-1]) or parts.hostname or ""


def decoded(data: bytes, declared: str | None) -> str:
    found = CHARSET_RE.search(data[:SNIFF_BYTES])
    name = (declared or (found.group(1).decode("ascii") if found else "") or "utf-8").lower()
    try:
        return data.decode(CHARSET_ALIASES.get(name, name), errors="replace")
    except LookupError:
        return data.decode("utf-8", errors="replace")


def page_title(url: str, timeout: float) -> str:
    request = Request(request_url(url), headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Encoding": "identity"})
    with urlopen(request, timeout=timeout) as response:
        if response.headers.get("Content-Type") and response.headers.get_content_type() not in HTML_TYPES:
            return path_name(response.geturl())
        data = response.read(MAX_BYTES)
        if response.headers.get("Content-Encoding", "").lower() == "gzip":
            data = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(data, MAX_BYTES)
        parser = TitleParser()
        parser.feed(decoded(data, response.headers.get_content_charset()))
        return parser.title()


def preview_title(url: str, key: str, timeout: float) -> str:
    request = Request(f"{PREVIEW_URL}?{urlencode({'q': url})}", headers={PREVIEW_HEADER: key, "User-Agent": USER_AGENT})
    try:
        with urlopen(request, timeout=timeout) as response:
            return str(json.loads(response.read(MAX_BYTES)).get("title") or "")
    except (OSError, ValueError, AttributeError):
        return ""


def timeout_seconds() -> float:
    try:
        return max(1.0, float(first_value(TIMEOUT_NAME)))
    except ValueError:
        return DEFAULT_TIMEOUT


@router.post("/link-title")
def link_title_endpoint(req: LinkTitleRequest, x_local_request: str = Header("")):
    if x_local_request != "1":
        raise HTTPException(status_code=403, detail="拒絕非本機頁面的請求")
    if not is_web_url(req.url):
        raise HTTPException(status_code=400, detail="只能讀取 http 或 https 網址")
    timeout = timeout_seconds()
    key = first_value(API_KEY_NAME)
    try:
        title = (preview_title(req.url, key, timeout) if key else "") or page_title(req.url, timeout)
    except (OSError, ValueError, zlib.error) as error:
        raise HTTPException(status_code=502, detail=str(error))
    return {"title": title}
