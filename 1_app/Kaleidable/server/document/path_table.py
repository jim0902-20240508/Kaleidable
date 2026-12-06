import re
from datetime import date, datetime, time

from schema.parse import Column, Table, join_category, split_category
from schema.templates import ConversionError

PATH, VALUE, TYPE = "path", "value", "type"
VALUE_TYPES = ("string", "number", "boolean", "null", "datetime", "object", "array")
INDEX_RE = re.compile(r'^\[(\d+)\]$')
BOOLEANS = {"true": True, "false": False}


def path_columns() -> list[Column]:
    return [Column(PATH, "category"), Column(VALUE, "longtext"), Column(TYPE, "select", list(VALUE_TYPES))]


def _segment(key) -> str:
    text = str(key)
    if not text or text != text.strip() or INDEX_RE.match(text) or "\n" in text:
        raise ConversionError(f"不支援的鍵名：{text!r}")
    return text


def _cells(value) -> tuple[str, str]:
    if isinstance(value, dict):
        return "", "object"
    if isinstance(value, list):
        return "", "array"
    if value is None:
        return "", "null"
    if isinstance(value, bool):
        return ("true" if value else "false"), "boolean"
    if isinstance(value, (int, float)):
        return repr(value), "number"
    if isinstance(value, (date, datetime, time)):
        return value.isoformat(), "datetime"
    if isinstance(value, str):
        return value.replace("\r\n", "\n"), "string"
    raise ConversionError(f"不支援的值：{type(value).__name__}")


def tree_to_table(document) -> Table:
    if not isinstance(document, (dict, list)):
        raise ConversionError("無法辨識的結構：需要物件或陣列")
    rows: list[list[str]] = []

    def walk(node, path: list[str]):
        if path and (not isinstance(node, (dict, list)) or not node):
            rows.append([join_category(path), *_cells(node)])
            return
        if isinstance(node, dict):
            for key, value in node.items():
                walk(value, path + [_segment(key)])
        else:
            for index, value in enumerate(node):
                walk(value, path + [f"[{index}]"])

    walk(document, [])
    return Table(path_columns(), rows)


def _number(text: str):
    for parse in (int, lambda value: int(value, 0), float):
        try:
            return parse(text)
        except ValueError:
            continue
    raise ValueError(text)


def _datetime(text: str):
    for parse in (date.fromisoformat, time.fromisoformat, datetime.fromisoformat):
        try:
            return parse(text)
        except ValueError:
            continue
    raise ValueError(text)


def _typed(value: str, kind: str):
    if kind in ("object", "array", "null"):
        if value.strip():
            raise ValueError(value)
        return {"object": {}, "array": [], "null": None}[kind]
    if kind == "boolean":
        return BOOLEANS[value.strip().lower()]
    if kind == "number":
        return _number(value.strip())
    if kind == "datetime":
        return _datetime(value.strip())
    return value


class _Branch:
    def __init__(self, is_list: bool, original):
        self.is_list = is_list
        self.original = original
        self.children: dict = {}

    def build(self):
        values = {key: child.build() if isinstance(child, _Branch) else child[0] for key, child in self.children.items()}
        return list(values.values()) if self.is_list else values


def _original_child(original, segment: str):
    index = INDEX_RE.match(segment)
    if index:
        position = int(index.group(1))
        found = original[position] if isinstance(original, list) and position < len(original) else None
        return segment, found
    if isinstance(original, dict):
        for key, value in original.items():
            if str(key) == segment:
                return key, value
    return segment, None


def table_to_tree(columns: list[Column], rows: list[list[str]], original):
    names = [column.name for column in columns]
    if sorted(names) != sorted((PATH, VALUE, TYPE)):
        raise ConversionError("路徑表只能有 path、value、type 三欄")
    positions = {name: names.index(name) for name in names}
    root: _Branch | None = None
    for number, row in enumerate(rows, 2):
        path = split_category(row[positions[PATH]])
        if not path:
            raise ConversionError(f"第 {number} 排沒有路徑")
        kind = row[positions[TYPE]].strip() or "string"
        try:
            value = _typed(row[positions[VALUE]], kind)
        except (ValueError, KeyError):
            raise ConversionError(f"第 {number} 排的值不符合型別 {kind}")
        if root is None:
            root = _Branch(bool(INDEX_RE.match(path[0])), original)
        branch = root
        for depth, segment in enumerate(path):
            if bool(INDEX_RE.match(segment)) != branch.is_list:
                raise ConversionError(f"第 {number} 排的路徑和其他排衝突：{join_category(path)}")
            key, source = _original_child(branch.original, segment)
            child = branch.children.get(key)
            if depth == len(path) - 1:
                if child is not None:
                    raise ConversionError(f"第 {number} 排的路徑重複或衝突：{join_category(path)}")
                branch.children[key] = (value,)
                break
            if child is None:
                child = branch.children[key] = _Branch(bool(INDEX_RE.match(path[depth + 1])), source)
            if not isinstance(child, _Branch):
                raise ConversionError(f"第 {number} 排的路徑和其他排衝突：{join_category(path)}")
            branch = child
    if root is None:
        return [] if isinstance(original, list) else {}
    return root.build()
