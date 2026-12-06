import html
from html.parser import HTMLParser

from schema.templates import ConversionError
from schema.parse import Table, format_header_cell, parse_header_cell

LINE_BREAK = '<br>'


class TableParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self.cell: list[str] | None = None
        self.tables = 0

    def handle_starttag(self, tag, attrs):
        if tag == 'table':
            self.tables += 1
        elif self.tables == 1 and tag == 'tr':
            self.rows.append([])
        elif self.tables == 1 and tag in ('td', 'th') and self.rows:
            self.cell = []
        elif tag == 'br' and self.cell is not None:
            self.cell.append('\n')

    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self.cell is not None:
            self.rows[-1].append(''.join(self.cell).strip())
            self.cell = None
        elif tag == 'table':
            self.tables += 1

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)


def read_html_table(data: bytes) -> tuple[Table, dict]:
    parser = TableParser()
    parser.feed(data.decode('utf-8-sig'))
    rows = [row for row in parser.rows if row]
    if not rows:
        raise ConversionError("HTML 中沒有表格")
    columns = [parse_header_cell(cell) for cell in rows[0]]
    width = len(columns)
    return Table(columns, [(row + [''] * width)[:width] for row in rows[1:]]), {}


def html_cell(text: str) -> str:
    return html.escape(text).replace('\r\n', '\n').replace('\n', LINE_BREAK)


def write_html_table(table: Table) -> tuple[bytes, dict]:
    head = ''.join(f"<th>{html_cell(format_header_cell(column))}</th>" for column in table.columns)
    body = '\n'.join(f"    <tr>{''.join(f'<td>{html_cell(cell)}</td>' for cell in row)}</tr>" for row in table.rows)
    text = f"<table>\n  <thead>\n    <tr>{head}</tr>\n  </thead>\n  <tbody>\n{body}\n  </tbody>\n</table>\n"
    return text.encode('utf-8'), {}
