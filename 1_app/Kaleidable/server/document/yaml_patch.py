import io
import json
import re

import yaml

from document.tree_diff import item_operations, pair_keys, same
from schema.templates import ConversionError

BLOCK_STYLES = ("|", ">")
DASH_RE = re.compile(r'^( *)- ', re.M)
NESTED_RE = re.compile(r'^( *)[^\s#\-][^\n]*:[ \t]*(?:#[^\n]*)?\n((?:[ \t]*(?:#[^\n]*)?\n)*)( +)([^\s#\-])', re.M)
SEQUENCE_UNDER_KEY_RE = re.compile(r'^( *)[^\s#\-][^\n]*:[ \t]*(?:#[^\n]*)?\n((?:[ \t]*(?:#[^\n]*)?\n)*)( *)- ', re.M)
UNLIMITED_WIDTH = 2 ** 31


def _scalar_changes(old, new, path: tuple, found: list) -> bool:
    if same(old, new):
        return True
    if isinstance(old, dict) or isinstance(new, dict):
        if not (isinstance(old, dict) and isinstance(new, dict)) or list(old) != list(new):
            return False
        return all(_scalar_changes(old[key], new[key], path + (key,), found) for key in old)
    if isinstance(old, list) or isinstance(new, list):
        if not (isinstance(old, list) and isinstance(new, list)) or len(old) != len(new):
            return False
        return all(_scalar_changes(before, after, path + (index,), found) for index, (before, after) in enumerate(zip(old, new)))
    found.append((path, new))
    return True


def _key_of(node):
    return yaml.SafeLoader("").construct_object(node, deep=True)


def _node_at(node, path: tuple):
    for step in path:
        if isinstance(node, yaml.MappingNode):
            node = next(value for key, value in node.value if _key_of(key) == step)
        else:
            node = node.value[step]
    return node


def _plain_string_is_safe(text: str) -> bool:
    if not text or text != text.strip() or "\n" in text:
        return False
    try:
        return yaml.safe_load(f"key: {text}") == {"key": text}
    except yaml.YAMLError:
        return False


def _scalar_text(value, style) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    if not isinstance(value, str):
        return value.isoformat()
    if style == "'" and "\n" not in value:
        return "'" + value.replace("'", "''") + "'"
    if style is None and _plain_string_is_safe(value):
        return value
    return json.dumps(value, ensure_ascii=False)


def _splice(text: str, old, new) -> str | None:
    changes: list = []
    if not _scalar_changes(old, new, (), changes):
        return None
    root = yaml.compose(text, Loader=yaml.SafeLoader)
    spans = []
    try:
        for path, value in changes:
            node = _node_at(root, path)
            if not isinstance(node, yaml.ScalarNode) or node.style in BLOCK_STYLES:
                return None
            replacement = _scalar_text(value, node.style)
            if node.start_mark.index == node.end_mark.index:
                replacement = " " + replacement
            spans.append((node.start_mark.index, node.end_mark.index, replacement))
    except (StopIteration, IndexError, yaml.YAMLError):
        return None
    for start, end, replacement in sorted(spans, reverse=True):
        text = text[:start] + replacement + text[end:]
    try:
        return text if same(yaml.safe_load(text), new) else None
    except yaml.YAMLError:
        return None


def _sync(container, old, new):
    if isinstance(new, dict):
        _sync_mapping(container, old, new)
    else:
        _sync_sequence(container, old, new)


def _same_kind(old, new) -> bool:
    return (isinstance(old, dict) and isinstance(new, dict)) or (isinstance(old, list) and isinstance(new, list))


def _sync_mapping(container, old: dict, new: dict):
    pairs = pair_keys(old, new)
    for new_key, old_key in pairs.items():
        if new_key == old_key:
            continue
        position = list(container).index(old_key)
        comment = container.ca.items.pop(old_key, None)
        value = container.pop(old_key)
        container.insert(position, new_key, value)
        if comment is not None:
            container.ca.items[new_key] = comment
    for key in [key for key in old if key not in pairs.values()]:
        del container[key]
    for position, (key, value) in enumerate(new.items()):
        if key not in pairs:
            container.insert(position, key, value)
            continue
        if list(container).index(key) != position:
            comment = container.ca.items.get(key)
            moved = container.pop(key)
            container.insert(position, key, moved)
            if comment is not None:
                container.ca.items[key] = comment
        before = old[pairs[key]]
        if same(before, value):
            continue
        if _same_kind(before, value) and value:
            _sync(container[key], before, value)
        else:
            container[key] = value


def _sync_sequence(container, old: list, new: list):
    for tag, old_start, old_end, new_start, new_end in reversed(item_operations(old, new)):
        if tag == "equal":
            continue
        shared = min(old_end - old_start, new_end - new_start)
        for index in reversed(range(old_start + shared, old_end)):
            del container[index]
        for offset in reversed(range(shared, new_end - new_start)):
            container.insert(old_start + shared, new[new_start + offset])
        for offset in range(shared):
            before, after = old[old_start + offset], new[new_start + offset]
            if _same_kind(before, after) and after:
                _sync(container[old_start + offset], before, after)
            else:
                container[old_start + offset] = after


def _indentation(text: str) -> dict:
    nested = NESTED_RE.search(text)
    mapping = len(nested.group(3)) - len(nested.group(1)) if nested else 2
    listed = SEQUENCE_UNDER_KEY_RE.search(text)
    offset = max(len(listed.group(3)) - len(listed.group(1)), 0) if listed else 0
    return {"mapping": max(mapping, 1), "sequence": offset + 2, "offset": offset}


def _round_trip(text: str, old, new) -> str:
    try:
        from ruamel.yaml import YAML
    except ImportError:
        raise ConversionError("增刪或改名需要套件 ruamel.yaml，請執行 pip install ruamel.yaml")
    engine = YAML()
    engine.preserve_quotes = True
    engine.width = UNLIMITED_WIDTH
    engine.allow_unicode = True
    engine.explicit_start = text.lstrip().startswith("---")
    if DASH_RE.search(text):
        engine.indent(**_indentation(text))
    document = engine.load(text)
    _sync(document, old, new)
    output = io.StringIO()
    engine.dump(document, output)
    return output.getvalue()


def patch_yaml(text: str, old, new) -> str:
    spliced = _splice(text, old, new)
    if spliced is not None:
        return spliced
    if _same_kind(old, new) and new:
        return _round_trip(text, old, new)
    return yaml.safe_dump(new, allow_unicode=True, sort_keys=False, width=UNLIMITED_WIDTH)
