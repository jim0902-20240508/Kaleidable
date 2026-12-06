import json
import re
from dataclasses import dataclass, field

from document.tree_diff import pair_items, pair_keys, same

SPACE_RE = re.compile(r'[ \t\r\n]*')
LITERAL_RE = re.compile(r'[^,\]\}\s]+')
INDENT_RE = re.compile(r'^([ \t]+)\S', re.M)
DEFAULT_INDENT = "  "


@dataclass
class Node:
    start: int
    end: int = 0
    members: list = field(default_factory=list)


@dataclass
class Member:
    lead: int
    start: int
    value: Node
    key: str | None = None


def _skip(text: str, position: int) -> int:
    return SPACE_RE.match(text, position).end()


def _scan(text: str, position: int) -> Node:
    node = Node(position)
    opening = text[position]
    if opening == '"':
        node.end = json.decoder.scanstring(text, position + 1)[1]
        return node
    if opening not in "{[":
        node.end = LITERAL_RE.match(text, position).end()
        return node
    cursor = position + 1
    closing = "}" if opening == "{" else "]"
    while True:
        start = _skip(text, cursor)
        if text[start] == closing:
            node.end = start + 1
            return node
        key = None
        value_start = start
        if opening == "{":
            key, key_end = json.decoder.scanstring(text, start + 1)
            value_start = _skip(text, _skip(text, key_end) + 1)
        value = _scan(text, value_start)
        node.members.append(Member(cursor, start, value, key))
        cursor = _skip(text, value.end)
        if text[cursor] == ",":
            cursor += 1


def _literal(value) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


class _Writer:
    def __init__(self, text: str):
        self.text = text
        found = INDENT_RE.search(text)
        self.unit = found.group(1) if found else DEFAULT_INDENT
        self.multiline = "\n" in text.strip()

    def indent_at(self, position: int) -> str:
        line = self.text[self.text.rfind("\n", 0, position) + 1:position]
        return line[:len(line) - len(line.lstrip(" \t"))]

    def fresh(self, value, indent: str) -> str:
        if not self.multiline or not isinstance(value, (dict, list)) or not value:
            return _literal(value)
        return json.dumps(value, ensure_ascii=False, indent=self.unit, default=str).replace("\n", "\n" + indent)

    def render(self, node: Node, old, new) -> str:
        if same(old, new):
            return self.text[node.start:node.end]
        if isinstance(old, dict) and isinstance(new, dict) and old and new:
            pairs = pair_keys(old, new)
            positions = {member.key: index for index, member in enumerate(node.members)}
            plan = [(positions.get(pairs[key]) if key in pairs else None, key, old.get(pairs.get(key)), value) for key, value in new.items()]
            return self.rebuild(node, plan)
        if isinstance(old, list) and isinstance(new, list) and old and new:
            plan = [(index, None, None if index is None else old[index], value) for index, value in zip(pair_items(old, new), new)]
            return self.rebuild(node, plan)
        return self.fresh(new, self.indent_at(node.start))

    def rebuild(self, node: Node, plan: list) -> str:
        members = node.members
        first = self.text[members[0].lead:members[0].start]
        if len(members) > 1:
            later = self.text[members[1].lead:members[1].start]
        else:
            later = first if "\n" in first else " "
        sample = members[0]
        colon = ": " if sample.key is None else self.text[json.decoder.scanstring(self.text, sample.start + 1)[1]:sample.value.start]
        parts = []
        for position, (index, key, old, new) in enumerate(plan):
            lead = first if position == 0 else later
            if index is None:
                indent = lead.rsplit("\n", 1)[-1] if "\n" in lead else self.indent_at(node.start)
                head = "" if key is None else _literal(key) + colon
                parts.append(lead + head + self.fresh(new, indent))
                continue
            member = members[index]
            head = self.text[member.start:member.value.start]
            if key is not None and key != member.key:
                head = _literal(key) + self.text[json.decoder.scanstring(self.text, member.start + 1)[1]:member.value.start]
            parts.append(lead + head + self.render(member.value, old, new))
        closing = self.text[members[-1].value.end:node.end - 1]
        return self.text[node.start] + ",".join(parts) + closing + self.text[node.end - 1]


def patch_json(text: str, old, new) -> str:
    writer = _Writer(text)
    root = _scan(text, _skip(text, 0))
    return text[:root.start] + writer.render(root, old, new) + text[root.end:]
