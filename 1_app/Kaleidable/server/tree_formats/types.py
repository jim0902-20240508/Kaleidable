import json
import re

from schema.parse import Column

INTEGER_RE = re.compile(r'^-?(0|[1-9]\d*)$')
DECIMAL_RE = re.compile(r'^-?(0|[1-9]\d*)\.\d*[1-9]$')
MULTISELECT_SEPARATOR = ";"
CHECKED = "1"
UNCHECKED = "0"


def parse_number(text: str) -> int | float | None:
    if INTEGER_RE.match(text):
        return int(text)
    if DECIMAL_RE.match(text) and repr(float(text)) == text:
        return float(text)
    return None


def format_value(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return CHECKED if value else UNCHECKED
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, list):
        return MULTISELECT_SEPARATOR.join(format_value(item) for item in value)
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def typed_value(column: Column, cell: str):
    if column.type in ("number", "duration"):
        number = parse_number(cell)
        return cell if number is None else number
    if column.type == "checkbox" and cell == "":
        return None
    if column.type == "checkbox" and cell in (CHECKED, UNCHECKED):
        return cell == CHECKED
    if column.type == "multiselect":
        return [item for item in cell.split(MULTISELECT_SEPARATOR) if item]
    return cell


def infer_type(values: list) -> str:
    present = [value for value in values if value is not None and value != ""]
    if not present:
        return "text"
    if all(isinstance(value, bool) for value in present):
        return "checkbox"
    if all(isinstance(value, (int, float)) and not isinstance(value, bool) for value in present):
        return "number"
    if all(isinstance(value, list) for value in present):
        return "multiselect"
    return "text"
