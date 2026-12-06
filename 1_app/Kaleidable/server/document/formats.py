from pathlib import Path

from document.records import read_records, write_records
from schema.parse import UTF8_BOM, Column, Table, format_csv_text, parse_csv_text

DELIMITERS = {".csv": ",", ".tsv": "\t"}
RECORD_EXTENSIONS = (".json", ".yaml", ".yml", ".toml")


def parse_table_file(path: Path, text: str) -> Table:
    extension = path.suffix.lower()
    if extension in RECORD_EXTENSIONS:
        return read_records(extension, text)
    return Table(*parse_csv_text(text, delimiter=DELIMITERS.get(extension, ",")))


def format_table_file(path: Path, columns: list[Column], rows: list[list[str]], source) -> str:
    extension = path.suffix.lower()
    if extension not in RECORD_EXTENSIONS:
        return format_csv_text(columns, rows, eol=source.eol, bom=source.has_bom, final_newline=source.final_newline, delimiter=DELIMITERS.get(extension, ","))
    text = write_records(extension, columns, rows, source.text)
    if not source.final_newline:
        text = text.removesuffix("\n")
    return (UTF8_BOM if source.has_bom else "") + text.replace("\n", source.eol)
