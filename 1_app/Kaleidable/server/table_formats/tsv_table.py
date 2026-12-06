import csv
import io

from schema.templates import ConversionError
from schema.parse import Table, format_header_cell, parse_header_cell


def read_tsv(data: bytes) -> tuple[Table, dict]:
    try:
        records = list(csv.reader(io.StringIO(data.decode('utf-8-sig'), newline=''), delimiter='\t'))
    except csv.Error as error:
        raise ConversionError(f"TSV 格式錯誤：{error}")
    if not records:
        return Table([], []), {}
    columns = [parse_header_cell(cell) for cell in records[0]]
    width = len(columns)
    return Table(columns, [(record + [''] * width)[:width] for record in records[1:]]), {}


def write_tsv(table: Table) -> tuple[bytes, dict]:
    buffer = io.StringIO(newline='')
    writer = csv.writer(buffer, delimiter='\t', lineterminator='\r\n')
    writer.writerow([format_header_cell(column) for column in table.columns])
    writer.writerows(table.rows)
    return buffer.getvalue().encode('utf-8'), {}
