import re

from schema.templates import PLAIN_TEMPLATE
from schema.parse import Table, join_category, split_category, split_lines

HEADING_RE = re.compile(r'^(#{1,9})\s+(.+)$')
FENCE_MARKS = ("```", "~~~")
HEADING_COLUMN_LIMIT = 2


def heading_levels(current: list[str], path: list[str], repeat_leaf: bool) -> range:
    if path == current and not repeat_leaf:
        return range(0)
    shared = 0
    while shared < min(len(path), len(current)) and path[shared] == current[shared]:
        shared += 1
    if repeat_leaf or shared == len(path):
        shared = min(shared, len(path) - 1) if path else 0
    return range(shared, len(path))


def append_headings(lines: list[str], path: list[str], levels: range) -> None:
    for level in levels:
        if lines:
            lines.append('')
        lines.append(f"{'#' * (level + 1)} {path[level]}")


def trim_blank_lines(lines: list[str]) -> str:
    start, end = 0, len(lines)
    while start < end and not lines[start].strip():
        start += 1
    while end > start and not lines[end - 1].strip():
        end -= 1
    return '\n'.join(lines[start:end])


def markdown_to_plain_table(text: str) -> Table:
    rows: list[list[str]] = []
    headings: list[tuple[int, str]] = []
    section: list[str] | None = None
    buffer: list[str] = []
    fence = ''

    def flush():
        content = trim_blank_lines(buffer)
        if section is not None or content:
            rows.append([join_category(section or []), content])

    for line in split_lines(text):
        stripped = line.lstrip()
        if fence:
            if stripped.startswith(fence):
                fence = ''
            buffer.append(line)
            continue
        opening = next((mark for mark in FENCE_MARKS if stripped.startswith(mark)), '')
        if opening:
            fence = opening
            buffer.append(line)
            continue
        heading = HEADING_RE.match(line)
        if heading:
            flush()
            level = len(heading.group(1))
            headings[:] = [item for item in headings if item[0] < level] + [(level, heading.group(2).strip())]
            section = [name for _, name in headings]
            buffer = []
            continue
        buffer.append(line)
    flush()
    return Table(list(PLAIN_TEMPLATE.columns), rows)


def table_to_plain_markdown(table: Table) -> tuple[str, dict]:
    category_positions = [index for index, column in enumerate(table.columns) if column.type == "category"][:HEADING_COLUMN_LIMIT]
    value_positions = [index for index in range(len(table.columns)) if index not in category_positions]
    lines: list[str] = []
    current: list[str] = []
    for cells in table.rows:
        read = lambda index: cells[index] if index < len(cells) else ''
        path = [segment for index in category_positions for segment in split_category(read(index))]
        append_headings(lines, path, heading_levels(current, path, True))
        current = path
        for index in value_positions:
            value = read(index)
            if value.strip():
                lines.extend(split_lines(value))
    text = '\n'.join(lines) + ('\n' if lines else '')
    return text, {"lossy": not PLAIN_TEMPLATE.matches(table)}


def read_plain_markdown(data: bytes) -> tuple[Table, dict]:
    return markdown_to_plain_table(data.decode('utf-8-sig')), {}


def write_plain_markdown(table: Table) -> tuple[bytes, dict]:
    text, info = table_to_plain_markdown(table)
    return text.encode('utf-8'), info
