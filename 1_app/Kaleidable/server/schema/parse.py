import csv
import io
import re
from dataclasses import asdict, dataclass, field

COLUMN_TYPES = ("text", "longtext", "select", "multiselect", "number", "checkbox", "date", "duration", "url", "path", "category")
DEFAULT_TYPE = "text"
ANNOTATION_RE = re.compile(r'^(?P<type>[a-z]+)(?:\[(?P<options>[^\]]*)\])?(?:\((?P<description>.*)\))?$', re.S)
OPTION_SEPARATOR = "|"
CATEGORY_SEPARATOR = "/"
CATEGORY_ESCAPE = "\\"
UTF8_BOM = "﻿"


@dataclass
class Column:
    name: str
    type: str = DEFAULT_TYPE
    options: list[str] = field(default_factory=list)
    description: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Column":
        column_type = data.get("type") or DEFAULT_TYPE
        return cls(
            name=str(data.get("name", "")),
            type=column_type if column_type in COLUMN_TYPES else DEFAULT_TYPE,
            options=[str(option) for option in data.get("options") or []],
            description=str(data.get("description") or ""),
        )


@dataclass
class Table:
    columns: list[Column]
    rows: list[list[str]]


def split_lines(text: str) -> list[str]:
    lines = text.replace('\r\n', '\n').split('\n')
    if len(lines) > 1 and lines[-1] == '':
        lines.pop()
    return lines


def parse_header_cell(cell: str) -> Column:
    text = cell.strip()
    for position, character in enumerate(text):
        if character != ':' or position == 0:
            continue
        match = ANNOTATION_RE.match(text[position + 1:])
        if match and match.group("type") in COLUMN_TYPES:
            options = match.group("options")
            return Column(
                name=text[:position].strip(),
                type=match.group("type"),
                options=[option.strip() for option in options.split(OPTION_SEPARATOR) if option.strip()] if options else [],
                description=(match.group("description") or "").strip(),
            )
    return Column(name=text)


def format_header_cell(column: Column) -> str:
    name_is_plain = parse_header_cell(column.name).name == column.name
    if column.type == DEFAULT_TYPE and not column.options and not column.description and name_is_plain:
        return column.name
    options = f"[{OPTION_SEPARATOR.join(column.options)}]" if column.options else ""
    description = f"({column.description})" if column.description else ""
    return f"{column.name}:{column.type}{options}{description}"


def split_category(value: str) -> list[str]:
    segments: list[str] = []
    current: list[str] = []
    characters = iter(value or "")
    for character in characters:
        if character == CATEGORY_ESCAPE:
            current.append(next(characters, CATEGORY_ESCAPE))
        elif character == CATEGORY_SEPARATOR:
            segments.append(''.join(current).strip())
            current = []
        else:
            current.append(character)
    segments.append(''.join(current).strip())
    return [segment for segment in segments if segment]


def join_category(segments: list[str]) -> str:
    escape = lambda segment: segment.replace(CATEGORY_ESCAPE, CATEGORY_ESCAPE * 2).replace(CATEGORY_SEPARATOR, CATEGORY_ESCAPE + CATEGORY_SEPARATOR)
    return CATEGORY_SEPARATOR.join(escape(segment) for segment in segments)


ESCAPED_LINE_BREAK_RE = re.compile(r'\\([n\\])')
BACKSLASH_BEFORE_ESCAPE_RE = re.compile(r'\\(?=[n\\\n])')


def encode_line_breaks(cell: str) -> str:
    text = cell.replace('\r\n', '\n').replace('\r', '\n')
    return BACKSLASH_BEFORE_ESCAPE_RE.sub(r'\\\\', text).replace('\n', '\\n')


def decode_line_breaks(cell: str) -> str:
    return ESCAPED_LINE_BREAK_RE.sub(lambda match: '\n' if match.group(1) == 'n' else '\\', cell)


def parse_csv_text(text: str, delimiter: str = ',') -> tuple[list[Column], list[list[str]]]:
    body = text[1:] if text.startswith(UTF8_BOM) else text
    records = [[decode_line_breaks(cell) for cell in record] for record in csv.reader(io.StringIO(body, newline=''), delimiter=delimiter)]
    while records and not any(cell.strip() for cell in records[-1]):
        records.pop()
    if not records:
        return [], []
    columns = [parse_header_cell(cell) for cell in records[0]]
    width = max(len(record) for record in records)
    columns += [Column(name=f"欄{index + 1}") for index in range(len(columns), width)]
    return columns, [record + [''] * (width - len(record)) for record in records[1:]]


def format_csv_text(columns: list[Column], rows: list[list[str]], eol: str = '\r\n', bom: bool = True, final_newline: bool = True, delimiter: str = ',') -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator=eol, delimiter=delimiter)
    writer.writerow([encode_line_breaks(format_header_cell(column)) for column in columns])
    for row in rows:
        writer.writerow([encode_line_breaks(str(cell)) for cell in row])
    text = buffer.getvalue()
    if not final_newline and text.endswith(eol):
        text = text[:-len(eol)]
    return (UTF8_BOM if bom else '') + text
