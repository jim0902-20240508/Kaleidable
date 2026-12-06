import re

from schema.templates import ConversionError
from schema.parse import Table, format_header_cell, parse_header_cell, split_lines

SEPARATOR_CELL_RE = re.compile(r'^\s*:?-{3,}:?\s*$')
LINE_BREAK_RE = re.compile(r'<br\s*/?>', re.I)
LINE_BREAK = '<br>'


def split_row(line: str) -> list[str]:
    text = line.strip()
    if text.startswith('|'):
        text = text[1:]
    if text.endswith('|') and not text.endswith('\\|'):
        text = text[:-1]
    cells, current, index = [], [], 0
    while index < len(text):
        if text[index] == '\\' and index + 1 < len(text) and text[index + 1] == '|':
            current.append('|')
            index += 2
            continue
        if text[index] == '|':
            cells.append(''.join(current))
            current = []
        else:
            current.append(text[index])
        index += 1
    cells.append(''.join(current))
    return [LINE_BREAK_RE.sub('\n', cell.strip()) for cell in cells]


def is_separator(line: str) -> bool:
    cells = split_row(line)
    return bool(cells) and all(SEPARATOR_CELL_RE.match(cell) for cell in cells)


def is_markdown_table(text: str) -> bool:
    lines = [line for line in split_lines(text) if line.strip()]
    return len(lines) >= 2 and lines[0].lstrip().startswith('|') and is_separator(lines[1])


def read_markdown_table(data: bytes) -> tuple[Table, dict]:
    lines = [line for line in split_lines(data.decode('utf-8-sig')) if line.strip()]
    if len(lines) < 2 or not is_separator(lines[1]):
        raise ConversionError("不是 Markdown 表格")
    columns = [parse_header_cell(cell) for cell in split_row(lines[0])]
    width = len(columns)
    rows = [(split_row(line) + [''] * width)[:width] for line in lines[2:] if line.lstrip().startswith('|')]
    return Table(columns, rows), {}


def markdown_cell(text: str) -> str:
    return text.replace('|', '\\|').replace('\r\n', '\n').replace('\n', LINE_BREAK)


def write_markdown_table(table: Table) -> tuple[bytes, dict]:
    def line(cells: list[str]) -> str:
        return '| ' + ' | '.join(markdown_cell(cell) for cell in cells) + ' |'
    lines = [line([format_header_cell(column) for column in table.columns]), '| ' + ' | '.join('---' for _ in table.columns) + ' |']
    lines.extend(line(row) for row in table.rows)
    return ('\n'.join(lines) + '\n').encode('utf-8'), {}
