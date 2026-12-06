import csv

from schema.templates import ConversionError
from schema.parse import Table, format_csv_text, parse_csv_text


def read_csv(data: bytes) -> tuple[Table, dict]:
    try:
        columns, rows = parse_csv_text(data.decode('utf-8'))
    except csv.Error as error:
        raise ConversionError(f"CSV 格式錯誤：{error}")
    return Table(columns, rows), {}


def write_csv(table: Table) -> tuple[bytes, dict]:
    return format_csv_text(table.columns, table.rows, eol='\r\n', bom=True).encode('utf-8'), {}
