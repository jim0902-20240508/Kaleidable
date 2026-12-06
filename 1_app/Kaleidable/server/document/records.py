import json
import re
import tomllib
from datetime import date, datetime, time

import yaml

from document.json_patch import patch_json
from document.path_table import table_to_tree, tree_to_table
from document.toml_patch import patch_toml
from document.tree_diff import same
from document.yaml_patch import patch_yaml
from schema.parse import Column, Table, format_header_cell, parse_header_cell
from schema.templates import ConversionError
from tree_formats.types import MULTISELECT_SEPARATOR, format_value, infer_type, typed_value

DEFAULT_INDENT = 2
YAML_EXTENSIONS = (".yaml", ".yml")
DEFAULT_TOML_TABLE = "rows"
TOML_BARE_KEY_RE = re.compile(r'^[A-Za-z0-9_-]+$')
SCALAR_TYPES = (str, bool, int, float, date, datetime, time)
MISSING = object()


def _load_json(text: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise ConversionError(f"JSON 格式錯誤：{error}")


def _load_yaml(text: str):
    try:
        return yaml.safe_load(text)
    except yaml.YAMLError as error:
        raise ConversionError(f"YAML 格式錯誤：{error}")


def _load_toml(text: str):
    try:
        return tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        raise ConversionError(f"TOML 格式錯誤：{error}")


def _object_list(document) -> list[dict]:
    if document is None:
        return []
    if isinstance(document, list) and all(isinstance(record, dict) for record in document):
        return document
    raise ConversionError("不支援的結構：只能開啟物件陣列")


def _toml_records(document: dict) -> tuple[str, list[dict]]:
    if not document:
        return DEFAULT_TOML_TABLE, []
    name, value = next(iter(document.items()))
    if len(document) != 1 or not isinstance(value, list) or not all(isinstance(record, dict) for record in value):
        raise ConversionError("不支援的結構：TOML 只能是單一表格陣列（[[名稱]]）")
    return name, value


def _records_of(extension: str, text: str) -> tuple[str, list[dict]]:
    if extension == ".toml":
        return _toml_records(_load_toml(text))
    if not text.strip():
        return '', []
    return '', _object_list(_load_json(text) if extension == ".json" else _load_yaml(text))


def _is_flat(value) -> bool:
    if isinstance(value, list):
        return all(isinstance(item, str) and MULTISELECT_SEPARATOR not in item for item in value)
    return value is None or isinstance(value, SCALAR_TYPES)


def _read_column(key, records: list[dict]) -> Column:
    values = [record[key] for record in records if key in record]
    if not all(_is_flat(value) for value in values):
        raise ConversionError(f"不支援的結構：「{key}」含有巢狀內容")
    column = parse_header_cell(str(key))
    if format_header_cell(column) != column.name:
        return column
    lists = [isinstance(value, list) for value in values if value is not None]
    if any(lists) and not all(lists):
        raise ConversionError(f"不支援的結構：「{key}」混用清單與單一值")
    return Column(column.name, infer_type(values))


def _read_columns(records: list[dict]) -> list[tuple[object, Column]]:
    keys = list(dict.fromkeys(key for record in records for key in record))
    pairs = [(key, _read_column(key, records)) for key in keys]
    names = [column.name for _, column in pairs]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ConversionError("鍵名重複：" + "、".join(duplicates))
    return pairs


def _load_document(extension: str, text: str):
    if extension == ".toml":
        return _load_toml(text)
    if extension == ".json":
        return _load_json(text)
    _refuse_aliases(text)
    return _load_yaml(text)


def _refuse_aliases(text: str):
    try:
        aliased = any(isinstance(event, yaml.AliasEvent) for event in yaml.parse(text, Loader=yaml.SafeLoader))
    except yaml.YAMLError as error:
        raise ConversionError(f"YAML 格式錯誤：{error}")
    if aliased:
        raise ConversionError("不支援的結構：YAML 別名")


def _flat_records(extension: str, text: str) -> tuple[str, list[dict], list] | None:
    try:
        name, records = _records_of(extension, text)
        return name, records, _read_columns(records)
    except ConversionError:
        return None


def read_records(extension: str, text: str) -> Table:
    if not text.strip():
        return Table([], [])
    document = _load_document(extension, text)
    flat = _flat_records(extension, text)
    if flat is None:
        return tree_to_table(document)
    _, records, pairs = flat
    return Table([column for _, column in pairs], [[format_value(record.get(key)) for key, _ in pairs] for record in records])


def _native_values(key, records: list[dict]) -> dict:
    found: dict[str, list] = {}
    for record in records:
        value = record.get(key, MISSING)
        text = '' if value is MISSING else format_value(value)
        found.setdefault(text, []).append(value)
    natives = {}
    for text, values in found.items():
        if any(isinstance(value, str) for value in values):
            continue
        if text == '' and any(value is MISSING for value in values):
            natives[text] = MISSING
        elif len({type(value) for value in values}) == 1:
            natives[text] = values[0]
    return natives


def _build_records(columns: list[Column], rows: list[list[str]], source: list[dict]) -> list[dict]:
    names = [column.name for column in columns]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ConversionError("欄名重複，無法寫成物件：" + "、".join(duplicates))
    known = {column.name: (key, column) for key, column in _read_columns(source)}
    plans = []
    for column in columns:
        key, original = known.get(column.name, (None, None))
        if original == column:
            plans.append((key, column, _native_values(key, source)))
        else:
            plans.append((format_header_cell(column), column, {}))
    records = []
    for row in rows:
        record = {}
        for (key, column, natives), cell in zip(plans, row):
            if cell in natives:
                value = natives[cell]
            elif cell == '' and column.type in ("number", "duration"):
                value = None
            else:
                value = typed_value(column, cell)
            if value is not MISSING:
                record[key] = value
        records.append(record)
    return records


def _toml_key(key) -> str:
    text = str(key)
    return text if TOML_BARE_KEY_RE.match(text) else _toml_string(text)


def _toml_string(text: str) -> str:
    return json.dumps(text, ensure_ascii=False).replace('\x7f', '\\u007f')


def _toml_value(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, (date, datetime, time)):
        return value.isoformat()
    if isinstance(value, list):
        return "[" + ", ".join(_toml_value(item) for item in value) + "]"
    return _toml_string(str(value))


def _toml_text(name: str, keys: list, records: list[dict]) -> str:
    present = [{key: value for key, value in record.items() if value is not None} for record in records]
    for key in keys:
        if present and not any(key in record for record in present):
            present[0][key] = ''
    blocks = [[f"[[{_toml_key(name)}]]"] + [f"{_toml_key(key)} = {_toml_value(record[key])}" for key in keys if key in record] for record in present]
    return "\n\n".join("\n".join(block) for block in blocks) + "\n"


def _generate(extension: str, name: str, records: list[dict], indent) -> str:
    if extension == ".toml":
        keys = list(dict.fromkeys(key for record in records for key in record))
        return _toml_text(name or DEFAULT_TOML_TABLE, keys, records)
    if extension in YAML_EXTENSIONS:
        return yaml.safe_dump(records, allow_unicode=True, sort_keys=False, width=2 ** 31)
    return json.dumps(records, ensure_ascii=False, indent=indent, default=str) + "\n"


def _patch(extension: str, text: str, old, new) -> str:
    ordered = extension != ".toml"
    if same(old, new):
        return text
    if extension == ".toml":
        patched = patch_toml(text, old, new)
    elif extension == ".json":
        patched = patch_json(text, old, new)
    else:
        patched = patch_yaml(text, old, new)
    if not same(_load_document(extension, patched), new, ordered):
        raise ConversionError("無法在保留原格式的情況下寫回，已取消儲存")
    return patched


def write_records(extension: str, columns: list[Column], rows: list[list[str]], source: str) -> str:
    if not rows:
        raise ConversionError("沒有資料排時無法在這種格式保留欄，已取消儲存")
    text = source.replace("\r\n", "\n")
    if not text.strip():
        return _generate(extension, '', _build_records(columns, rows, []), DEFAULT_INDENT)
    document = _load_document(extension, text)
    flat = _flat_records(extension, text)
    if flat is None:
        return _patch(extension, text, document, table_to_tree(columns, rows, document))
    name, original, _ = flat
    records = _build_records(columns, rows, original)
    if extension != ".toml":
        return _patch(extension, text, document, records)
    present = [{key: value for key, value in record.items() if value is not None} for record in records]
    return _patch(extension, text, document, {name or DEFAULT_TOML_TABLE: present})
