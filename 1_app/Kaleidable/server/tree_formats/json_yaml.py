import json
import re
import tomllib

import yaml

from schema.templates import SETTINGS_TEMPLATE, ConversionError, is_settings_table
from schema.parse import Column, Table, join_category, split_category
from tree_formats.types import format_value, infer_type, parse_number, typed_value

SETTING_FIELDS = [column.name for column in SETTINGS_TEMPLATE.columns[1:]]
SETTING_TYPES = next(column.options for column in SETTINGS_TEMPLATE.columns if column.name == "type")
ANNOTATION_KEYS = ("var", "const", "unit", "type")
NAME_FIELDS = ("var", "const")
ANNOTATION_ALIASES = {"js": "const"}
TABLE_KEYS = {"columns", "rows"}
KEY_LINE_RE = re.compile(r'^(?P<indent> *)(?P<key>[^\s#\-][^:]*?)\s*:(?:\s+(?P<rest>.*))?$')
TAG_START_RE = re.compile(r'^(var|const|js|unit|type):', re.I)
PIPE_RE = re.compile(r'[｜|]')
QUOTES = ('"', "'")


def read_json(data: bytes) -> tuple[Table, dict]:
    try:
        document = json.loads(data.decode('utf-8-sig'))
    except json.JSONDecodeError as error:
        raise ConversionError(f"JSON 格式錯誤：{error}")
    return document_to_table(document, {}), {}


def read_yaml(data: bytes) -> tuple[Table, dict]:
    text = data.decode('utf-8-sig')
    try:
        document = yaml.safe_load(text)
    except yaml.YAMLError as error:
        raise ConversionError(f"YAML 格式錯誤：{error}")
    return document_to_table(document, yaml_annotations(text)), {}


def read_toml(data: bytes) -> tuple[Table, dict]:
    try:
        document = tomllib.loads(data.decode('utf-8-sig'))
    except tomllib.TOMLDecodeError as error:
        raise ConversionError(f"TOML 格式錯誤：{error}")
    values = list(document.values())
    if len(values) == 1 and isinstance(values[0], list) and all(isinstance(record, dict) for record in values[0]):
        return table_from_records(values[0]), {}
    return document_to_table(document, {}), {}


def without_nulls(value):
    if isinstance(value, dict):
        return {key: without_nulls(item) for key, item in value.items() if item is not None}
    if isinstance(value, list):
        return [without_nulls(item) for item in value if item is not None]
    return value


def write_toml(table: Table) -> tuple[bytes, dict]:
    try:
        import tomlkit
    except ImportError:
        raise ConversionError("寫出 TOML 需要套件 tomlkit，請執行 pip install tomlkit")
    return tomlkit.dumps(without_nulls(table_document(table))).encode('utf-8'), {}


def write_json(table: Table) -> tuple[bytes, dict]:
    return (json.dumps(table_document(table), ensure_ascii=False, indent=2) + '\n').encode('utf-8'), {}


def write_yaml(table: Table) -> tuple[bytes, dict]:
    return yaml.safe_dump(table_document(table), allow_unicode=True, sort_keys=False).encode('utf-8'), {}


def document_to_table(document, annotations: dict) -> Table:
    if isinstance(document, dict) and set(document) == TABLE_KEYS:
        return table_from_columns(document["columns"], document["rows"])
    if isinstance(document, list):
        return table_from_records(document)
    if isinstance(document, dict):
        return settings_from_tree(document, annotations)
    raise ConversionError("無法辨識的結構：需要物件或物件陣列")


def table_from_columns(columns, rows) -> Table:
    if not isinstance(columns, list) or not isinstance(rows, list):
        raise ConversionError("columns 與 rows 必須是陣列")
    parsed = [Column.from_dict(column) if isinstance(column, dict) else Column(str(column)) for column in columns]
    cells = []
    for row in rows:
        if isinstance(row, dict):
            cells.append([format_value(row.get(column.name)) for column in parsed])
        elif isinstance(row, list):
            cells.append([format_value(value) for value in row[:len(parsed)]] + [''] * max(0, len(parsed) - len(row)))
        else:
            raise ConversionError("rows 的每一項必須是物件或陣列")
    return Table(parsed, cells)


def table_from_records(records: list) -> Table:
    if not all(isinstance(record, dict) for record in records):
        raise ConversionError("陣列的每一項必須是物件")
    names = list(dict.fromkeys(str(key) for record in records for key in record))
    columns = [Column(name, infer_type([record.get(name) for record in records])) for name in names]
    return Table(columns, [[format_value(record.get(name)) for name in names] for record in records])


def is_setting_leaf(value) -> bool:
    return isinstance(value, dict) and "value" in value and set(value) <= {*SETTING_FIELDS, *NAME_FIELDS}


def declared_value(text: str, source: dict) -> str:
    css_names = str(source.get("var") or '').split()
    constants = str(source.get("const") or '').split()
    if css_names and ';' in text:
        items = [item.strip() for item in text.split(';') if item.strip()]
        listed = [f'{name}-{number}: {item}' for name in css_names for number, item in enumerate(items, 1)]
        return '; '.join(listed + [f'{name}: {text}' for name in constants])
    names = css_names + constants
    return f"{', '.join(names)}: {text}" if names else text


def settings_from_tree(tree: dict, annotations: dict) -> Table:
    rows = []

    def walk(node: dict, path: list[str]):
        for key, value in node.items():
            current = path + [str(key)]
            if isinstance(value, dict) and not is_setting_leaf(value):
                walk(value, current)
                continue
            if is_setting_leaf(value):
                source = value
                fields = [format_value(value.get(field)) for field in SETTING_FIELDS]
            else:
                source = annotations.get(tuple(current), {})
                fields = [format_value(value)] + [source.get(field, '') for field in SETTING_FIELDS[1:]]
            fields[0] = declared_value(fields[0], source)
            rows.append([join_category(current)] + fields)

    walk(tree, [])
    return Table(list(SETTINGS_TEMPLATE.columns), rows)


def trailing_comment(text: str) -> str:
    quote = None
    for position, character in enumerate(text):
        if quote:
            quote = None if character == quote else quote
        elif character in QUOTES:
            quote = character
        elif character == '#' and (position == 0 or text[position - 1].isspace()):
            return text[position + 1:].strip()
    return ''


def parse_annotation(comment: str) -> dict:
    pipe = PIPE_RE.search(comment)
    if pipe:
        tags, description = comment[:pipe.start()].strip(), comment[pipe.end():].strip()
    elif TAG_START_RE.match(comment):
        tags, description = comment, ''
    else:
        tags, description = '', comment
    fields = {"description": description}
    for part in tags.split(','):
        key, separator, value = part.partition(':')
        key = ANNOTATION_ALIASES.get(key.strip().lower(), key.strip().lower())
        if not separator or key not in ANNOTATION_KEYS:
            continue
        if key == "type" and value.strip() not in SETTING_TYPES:
            continue
        fields[key] = value.strip()
    return fields


def yaml_annotations(text: str) -> dict:
    annotations = {}
    stack: list[tuple[int, str]] = []
    for line in text.replace('\r\n', '\n').split('\n'):
        match = KEY_LINE_RE.match(line)
        if not match:
            continue
        indent = len(match.group("indent"))
        while stack and stack[-1][0] >= indent:
            stack.pop()
        stack.append((indent, match.group("key").strip().strip('"\'')))
        comment = trailing_comment(match.group("rest") or '')
        if comment:
            annotations[tuple(key for _, key in stack)] = parse_annotation(comment)
    return annotations


def table_document(table: Table) -> dict:
    if is_settings_table(table):
        return settings_tree(table)
    names = [column.name for column in table.columns]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ConversionError("欄名重複，無法寫成物件：" + "、".join(duplicates))
    return {
        "columns": [column_document(column) for column in table.columns],
        "rows": [{column.name: typed_value(column, cell) for column, cell in zip(table.columns, row)} for row in table.rows],
    }


def column_document(column: Column) -> dict:
    document = {"name": column.name, "type": column.type}
    if column.options:
        document["options"] = column.options
    if column.description:
        document["description"] = column.description
    return document


def settings_tree(table: Table) -> dict:
    SETTINGS_TEMPLATE.require(table)
    positions = {column.name: index for index, column in enumerate(table.columns)}
    tree: dict = {}
    leaves: set[int] = set()
    for row in table.rows:
        path = split_category(row[positions["path"]])
        if not path:
            continue
        leaf = {}
        for field in SETTING_FIELDS:
            position = positions.get(field)
            cell = row[position] if position is not None else ''
            if field == "value":
                number = parse_number(cell)
                leaf[field] = cell if number is None else number
            elif cell:
                leaf[field] = cell
        node = tree
        for key in path[:-1]:
            node = node.setdefault(key, {})
            if id(node) in leaves:
                raise ConversionError(f"設定路徑衝突：{join_category(path)}")
        if path[-1] in node:
            raise ConversionError(f"設定路徑重複或衝突：{join_category(path)}")
        node[path[-1]] = leaf
        leaves.add(id(leaf))
    return tree
