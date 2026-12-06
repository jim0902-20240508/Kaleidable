from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from config.load import resolve_project_path
from table_formats.box_table import read_box_table, write_box_table
from table_formats.csv_table import read_csv, write_csv
from tree_formats.json_yaml import read_json, read_toml, read_yaml, write_json, write_toml, write_yaml
from tree_formats.plain_markdown import read_plain_markdown, write_plain_markdown
from table_formats.tsv_table import read_tsv, write_tsv
from table_formats.html_table import read_html_table, write_html_table
from table_formats.markdown_table import is_markdown_table, read_markdown_table, write_markdown_table
from schema.templates import TERM_TEMPLATE, ConversionError, detect_template
from tree_formats.term_markdown import is_term_line, read_term_markdown, write_term_markdown
from document.file import write_atomically
from schema.parse import Column, Table, split_lines

router = APIRouter()


Writer = Callable[[Table], tuple[bytes, dict]]


@dataclass
class Format:
    id: str
    extension: str
    full_name: str
    read: Callable[[bytes], tuple[Table, dict]] | None = None
    write: Writer | None = None
    template_writers: dict[str, Writer] = field(default_factory=dict)
    detect_style: Callable[[str], str] | None = None
    documents: tuple[str, ...] = ()
    binary: bool = False
    aliases: tuple[str, ...] = ()

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "extension": self.extension,
            "extensions": [self.extension, *self.aliases],
            "full_name": self.full_name,
            "templates": [*self.template_writers, *filter(None, self.documents)],
            "documents": list(self.documents),
            "readable": self.read is not None,
            "binary": self.binary,
        }

    def writer(self, template: str) -> Writer:
        if self.write and (not template or not self.template_writers):
            return self.write
        if template not in self.template_writers:
            raise HTTPException(status_code=400, detail=f"{self.id} 沒有這個寫法：{template}")
        return self.template_writers[template]


MARKDOWN_READERS = {"table": read_markdown_table, "term": read_term_markdown, "plain": read_plain_markdown}


def markdown_style(text: str) -> str:
    if is_markdown_table(text):
        return "table"
    return "term" if any(is_term_line(line) for line in split_lines(text)) else "plain"


def read_markdown(data: bytes) -> tuple[Table, dict]:
    return MARKDOWN_READERS[markdown_style(data.decode('utf-8-sig'))](data)


FORMATS = [
    Format("csv", "csv", "Comma-Separated Values", read_csv, write_csv),
    Format("tsv", "tsv", "Tab-Separated Values", read_tsv, write_tsv),
    Format("md", "md", "Markdown", read_markdown, template_writers={"plain": write_plain_markdown, "term": write_term_markdown, "table": write_markdown_table}, detect_style=markdown_style),
    Format("html", "html", "HyperText Markup Language", read_html_table, write_html_table, template_writers={"table": write_html_table}, detect_style=lambda _: "table", documents=("class", "inline")),
    Format("json", "json", "JavaScript Object Notation", read_json, write_json),
    Format("yaml", "yaml", "YAML Ain't Markup Language", read_yaml, write_yaml, aliases=("yml",)),
    Format("toml", "toml", "Tom's Obvious Minimal Language", read_toml, write_toml),
    Format("box", "txt", "Box-Drawing Table", read_box_table, write_box_table),
    Format("docx", "docx", "Microsoft Word", documents=("",), binary=True),
    Format("latex", "tex", "LaTeX", documents=("",)),
]


class ConvertRequest(BaseModel):
    source_format: str
    target_format: str
    source_path: str
    source_text: str | None = None
    target_folder: str = ""
    target_template: str = ""
    overwrite: bool = False
    source_table: dict | None = None
    to_clipboard: bool = False


class DetectRequest(BaseModel):
    source_format: str
    source_path: str
    source_text: str | None = None


def find_format(format_id: str) -> Format:
    found = next((item for item in FORMATS if item.id == format_id), None)
    if found is None:
        raise HTTPException(status_code=400, detail=f"沒有這個格式：{format_id}")
    return found


def find_source_format(format_id: str) -> Format:
    found = find_format(format_id)
    if found.read is None:
        raise HTTPException(status_code=400, detail=f"{found.id} 只能作為輸出格式")
    return found


def clean_path(text: str):
    return resolve_project_path(text.strip().strip("\"'"))


def target_file(source: Path, folder_text: str, extension: str) -> Path:
    folder = clean_path(folder_text) if folder_text.strip() else source.parent
    if folder.is_file():
        raise HTTPException(status_code=400, detail=f"儲存路徑不是資料夾：{folder}")
    if not folder.is_dir():
        raise HTTPException(status_code=404, detail=f"找不到資料夾：{folder}")
    return folder / f"{source.stem}.{extension}"


@router.get("/convert/list")
def list_endpoint():
    return {"formats": [item.to_dict() for item in FORMATS]}


@router.post("/convert/detect")
def detect_endpoint(req: DetectRequest):
    source_format = find_source_format(req.source_format)
    try:
        data = clean_path(req.source_path).read_bytes() if req.source_text is None else req.source_text.encode('utf-8')
        table, _ = source_format.read(data)
        style = source_format.detect_style(data.decode('utf-8-sig')) if source_format.detect_style else detect_template(table)
    except (OSError, UnicodeDecodeError, ConversionError):
        return {"template": "", "source_template": "", "term_mismatch": {"missing": [], "extra": []}}
    missing, extra = TERM_TEMPLATE.mismatch(table)
    return {"template": detect_template(table), "source_template": style, "term_mismatch": {"missing": missing, "extra": extra}}


def given_table(data: dict) -> Table:
    columns = [Column.from_dict(column) for column in data.get("columns") or []]
    width = len(columns)
    rows = [([str(cell) for cell in row] + [''] * width)[:width] for row in data.get("rows") or []]
    return Table(columns, rows)


def source_file(text: str) -> Path:
    try:
        source = clean_path(text)
    except FileNotFoundError as error:
        raise HTTPException(status_code=400, detail=str(error))
    if not source.is_file():
        raise HTTPException(status_code=404, detail=f"找不到檔案：{text}")
    return source


def read_source(req: "ConvertRequest", source_format: Format) -> tuple[Table, dict]:
    if req.source_table is not None:
        return given_table(req.source_table), {}
    try:
        data = source_file(req.source_path).read_bytes() if req.source_text is None else req.source_text.encode('utf-8')
        return source_format.read(data)
    except UnicodeDecodeError:
        raise HTTPException(status_code=415, detail=f"不是 UTF-8 編碼：{req.source_path}")
    except ConversionError as error:
        raise HTTPException(status_code=422, detail=str(error))


def write_table(write: Writer, table: Table) -> tuple[bytes, dict]:
    try:
        return write(table)
    except ConversionError as error:
        raise HTTPException(status_code=422, detail=str(error))


@router.post("/convert")
def convert_endpoint(req: ConvertRequest):
    source_format = find_source_format(req.source_format)
    target_format = find_format(req.target_format)
    write = target_format.writer(req.target_template)
    if req.to_clipboard:
        table, read_info = read_source(req, source_format)
        content, write_info = write_table(write, table)
        return {"text": content.decode('utf-8-sig'), "rows": len(table.rows), **read_info, **write_info}
    source = source_file(req.source_path)
    target = target_file(source, req.target_folder, target_format.extension)
    if source.resolve() == target.resolve():
        raise HTTPException(status_code=400, detail="輸出路徑不可與來源相同")
    if target.exists() and not req.overwrite:
        raise HTTPException(status_code=409, detail="exists")
    table, read_info = read_source(req, source_format)
    content, write_info = write_table(write, table)
    write_atomically(target, content)
    return {"target": str(target), "rows": len(table.rows), **read_info, **write_info}
