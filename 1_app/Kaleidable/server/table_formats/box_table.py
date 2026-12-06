import re
import unicodedata

from schema.templates import ConversionError
from schema.parse import Table, format_header_cell, parse_header_cell, split_lines

VERTICALS = '│┃║'
SEPARATORS = '├┝┞┟┠┡┢┣╞╟╠'
BOTTOMS = '└┕┖┗╘╙╚╰'
VERTICAL_RE = re.compile(f'[{VERTICALS}]')
WIDE_CLASSES = 'WF'
EXCERPT_LENGTH = 40


def excerpt(text: str) -> str:
    line = ' '.join(text.split())
    return line if len(line) <= EXCERPT_LENGTH else line[:EXCERPT_LENGTH] + '…'


def split_cells(line: str) -> list[str]:
    if line[-1] not in VERTICALS:
        raise ConversionError(f"框線表格的資料沒有結尾框線：{excerpt(line)}")
    return [cell.strip() for cell in VERTICAL_RE.split(line)[1:-1]]


def read_groups(lines: list[str]) -> list[list[list[str]]]:
    groups: list[list[list[str]]] = [[]]
    for line in (line.strip() for line in lines):
        if not line:
            continue
        if line[0] in VERTICALS:
            groups[-1].append(split_cells(line))
        elif not groups[0]:
            continue
        elif line[0] in SEPARATORS:
            groups.append([])
        elif line[0] in BOTTOMS:
            break
        else:
            raise ConversionError(f"框線表格中有無法辨識的內容：{excerpt(line)}")
    return [group for group in groups if group]


def join_pieces(pieces: tuple[str, ...]) -> str:
    text = ''
    for piece in filter(None, pieces):
        gap = ' ' if text and text[-1].isascii() and piece[0].isascii() else ''
        text += gap + piece
    return text


def merge_lines(group: list[list[str]]) -> list[str]:
    return [join_pieces(pieces) for pieces in zip(*group)]


def read_box_table(data: bytes) -> tuple[Table, dict]:
    groups = read_groups(split_lines(data.decode('utf-8-sig')))
    if not groups:
        raise ConversionError("沒有框線表格")
    width = len(groups[0][0])
    if any(len(cells) != width for group in groups for cells in group):
        raise ConversionError("框線表格每一行的欄數不同，內容可能含有框線符號")
    if len(groups) == 1:
        header, rows = groups[0][0], groups[0][1:]
    else:
        header = merge_lines(groups[0])
        rows = groups[1] if len(groups) == 2 else [merge_lines(group) for group in groups[1:]]
    return Table([parse_header_cell(cell) for cell in header], rows), {}


def text_width(text: str) -> int:
    return sum(0 if unicodedata.combining(char) else 2 if unicodedata.east_asian_width(char) in WIDE_CLASSES else 1 for char in text)


def cell_lines(text: str) -> list[str]:
    if VERTICAL_RE.search(text):
        raise ConversionError(f"內容含有框線符號，無法輸出成框線表格：{excerpt(text)}")
    return text.replace('\t', ' ').replace('\r\n', '\n').split('\n')


def write_box_table(table: Table) -> tuple[bytes, dict]:
    if not table.columns:
        raise ConversionError("沒有可輸出的欄")
    records = [[cell_lines(cell) for cell in cells] for cells in [[format_header_cell(column) for column in table.columns], *table.rows]]
    widths = [max(text_width(line) for record in records for line in record[index]) for index in range(len(table.columns))]

    def border(left: str, middle: str, right: str) -> str:
        return left + middle.join('─' * (width + 2) for width in widths) + right

    def record_lines(record: list[list[str]]) -> list[str]:
        height = max(len(lines) for lines in record)
        padded = [lines + [''] * (height - len(lines)) for lines in record]
        return ['│' + '│'.join(f" {text}{' ' * (width - text_width(text))} " for text, width in zip(line, widths)) + '│' for line in zip(*padded)]

    separator = border('├', '┼', '┤')
    output = [border('┌', '┬', '┐'), *record_lines(records[0])]
    for record in records[1:]:
        output += [separator, *record_lines(record)]
    output.append(border('└', '┴', '┘'))
    return ('\n'.join(output) + '\n').encode('utf-8'), {}
