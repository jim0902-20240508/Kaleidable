import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from convert.api import find_format, given_table
from projection.markdown_source import merge_document, read_document, read_style, stray_lines, write_style
from projection.table_delta import apply_delta, same_content
from schema.parse import Table
from schema.templates import ConversionError

router = APIRouter()

TABLE_VIEW = "table"
TEXT_VIEW = "text"
MARKDOWN = "md"
BOX_LINE_RE = re.compile(r'^\s*[│┃║┌┏╔└┗╚├┣╠╟╞┝┠]')
HTML_TABLE_RE = re.compile(r'<table\b.*?</table\s*>', re.I | re.S)


class ViewSpec(BaseModel):
    kind: str
    format: str = ""
    template: str = ""


class OpenRequest(BaseModel):
    base: dict
    view: ViewSpec


class MergeRequest(OpenRequest):
    before: dict
    after: dict


class StrayLines(ValueError):
    def __init__(self, lines: list[int]):
        super().__init__("stray")
        self.lines = lines


def table_data(table: Table) -> dict:
    return {"columns": [column.to_dict() for column in table.columns], "rows": table.rows}


def base_table(base: dict) -> Table:
    if "text" in base:
        return read_document(base["text"])[1]
    return given_table(base)


def write_view(view: ViewSpec, table: Table) -> str:
    if view.format == MARKDOWN:
        return write_style(view.template, table)
    content, _ = find_format(view.format).writer(view.template)(table)
    return content.decode('utf-8-sig').replace('\r\n', '\n')


def foreign_lines(view: ViewSpec, text: str) -> list[int]:
    lines = text.split('\n')
    if view.format == MARKDOWN:
        return stray_lines(view.template, lines)
    if view.format == "box":
        return [index for index, line in enumerate(lines) if line.strip() and not BOX_LINE_RE.match(line)]
    if view.format in ("yaml", "toml"):
        return [index for index, line in enumerate(lines) if line.lstrip().startswith('#')]
    if view.format == "html":
        found = HTML_TABLE_RE.search(text)
        if not found:
            return []
        outside = text[:found.start()] + '\n' * found.group().count('\n') + text[found.end():]
        return [index for index, line in enumerate(outside.split('\n')) if line.strip()]
    return []


def read_view(view: ViewSpec, text: str) -> Table:
    if view.format == MARKDOWN:
        return read_style(view.template, text) if text.strip() else Table([], [])
    return find_format(view.format).read(text.encode('utf-8'))[0]


def edited_view(view: ViewSpec, text: str) -> Table:
    strays = foreign_lines(view, text)
    if strays:
        raise StrayLines(strays)
    return read_view(view, text)


def merged(req: MergeRequest) -> dict:
    base = base_table(req.base)
    if req.view.kind == TABLE_VIEW:
        before, after = given_table(req.before), given_table(req.after)
    else:
        before = read_view(req.view, req.before["text"])
        after = edited_view(req.view, req.after["text"])
        if not after.columns:
            after = Table(before.columns, [])
    if same_content(before, after, True):
        return req.base
    target = apply_delta(base, before, after)
    if "text" in req.base:
        return {"text": merge_document(req.base["text"], target)}
    return table_data(target)


@router.post("/view/open")
def open_endpoint(req: OpenRequest):
    try:
        table = base_table(req.base)
        if req.view.kind == TABLE_VIEW:
            return table_data(table)
        return {"text": write_view(req.view, table)}
    except ConversionError as error:
        raise HTTPException(status_code=422, detail=str(error))


@router.post("/view/merge")
def merge_endpoint(req: MergeRequest):
    try:
        return merged(req)
    except StrayLines as error:
        return {"errors": [{"line": index + 1, "reason": ""} for index in error.lines]}
    except ConversionError as error:
        return {"errors": [{"line": None, "reason": str(error)}]}
