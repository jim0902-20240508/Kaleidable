from difflib import SequenceMatcher

from convert.api import markdown_style
from projection.table_delta import same_content
from schema.parse import Table
from schema.templates import PLAIN_TEMPLATE, ConversionError
from table_formats.markdown_table import read_markdown_table, write_markdown_table
from tree_formats.plain_markdown import HEADING_RE, read_plain_markdown, write_plain_markdown
from tree_formats.term_markdown import hide_escaped_marks, is_term_line, read_term, read_term_markdown, write_term_markdown

WRITERS = {"table": write_markdown_table, "term": write_term_markdown, "plain": write_plain_markdown}


def _table_block(lines: list[str]) -> range:
    filled = [index for index, line in enumerate(lines) if line.strip()]
    if len(filled) < 2:
        return range(0)
    end = filled[1] + 1
    for index in filled[2:]:
        if not lines[index].lstrip().startswith('|'):
            break
        end = index + 1
    return range(filled[0], end)


def _term_strays(lines: list[str]) -> list[int]:
    hidden = hide_escaped_marks('\n'.join(lines)).split('\n')
    strays = []
    index = 0
    while index < len(hidden):
        if HEADING_RE.match(hidden[index]):
            index += 1
        elif is_term_line(hidden[index]):
            index = read_term(hidden, index)[2]
        else:
            if hidden[index].strip():
                strays.append(index)
            index += 1
    return strays


def stray_lines(style: str, lines: list[str]) -> list[int]:
    if style == "term":
        return _term_strays(lines)
    if style == "table":
        block = _table_block(lines)
        return [index for index, line in enumerate(lines) if line.strip() and index not in block]
    return []


def read_style(style: str, text: str) -> Table:
    if style == "table":
        lines = text.split('\n')
        block = _table_block(lines)
        return read_markdown_table('\n'.join(lines[block.start:block.stop]).encode('utf-8'))[0]
    reader = read_term_markdown if style == "term" else read_plain_markdown
    return reader(text.encode('utf-8'))[0]


def write_style(style: str, table: Table) -> str:
    if style == "plain" and not PLAIN_TEMPLATE.matches(table):
        raise ConversionError("一般 Markdown 只能放 section、content 兩欄")
    return WRITERS[style](table)[0].decode('utf-8')


def read_document(text: str) -> tuple[str, Table]:
    style = markdown_style(text)
    return style, read_style(style, text) if text.strip() else Table(list(PLAIN_TEMPLATE.columns), [])


def _expanded(hunk: tuple, matched: dict, base_length: int, original_length: int) -> tuple:
    start, end, new_start, new_end = hunk
    if start < end and all(index in matched for index in range(start, end)) and matched[end - 1] - matched[start] == end - 1 - start:
        return start, end, matched[start], matched[end - 1] + 1, new_start, new_end
    if start == end and (start == 0 or start - 1 in matched):
        position = matched[start - 1] + 1 if start else matched.get(0, 0)
        return start, end, position, position, new_start, new_end
    low, high = start, end
    while low > 0 and low - 1 not in matched:
        low -= 1
    while high < base_length and high not in matched:
        high += 1
    first = matched[low - 1] + 1 if low else 0
    last = matched[high] if high < base_length else original_length
    return low, high, first, last, new_start - (start - low), new_end + (high - end)


def merge_lines(original: list[str], base: list[str], new: list[str], keep: set[int]) -> list[str]:
    matched = {}
    for base_index, original_index, size in SequenceMatcher(a=base, b=original, autojunk=False).get_matching_blocks():
        for offset in range(size):
            matched[base_index + offset] = original_index + offset
    hunks = [(i1, i2, j1, j2) for tag, i1, i2, j1, j2 in SequenceMatcher(a=base, b=new, autojunk=False).get_opcodes() if tag != "equal"]
    regions: list[tuple] = []
    for hunk in hunks:
        region = _expanded(hunk, matched, len(base), len(original))
        while regions and (region[0] < regions[-1][1] or region[2] < regions[-1][3]):
            previous = regions.pop()
            region = (min(previous[0], region[0]), max(previous[1], region[1]), min(previous[2], region[2]), max(previous[3], region[3]), min(previous[4], region[4]), max(previous[5], region[5]))
        regions.append(region)
    result = list(original)
    for _, _, first, last, new_start, new_end in reversed(regions):
        preserved = [original[index] for index in range(first, last) if index in keep]
        result[first:last] = preserved + new[new_start:new_end]
    return result


def merge_document(text: str, target: Table) -> str:
    style, current = read_document(text)
    if same_content(current, target, style == "table"):
        return text
    original = text.split('\n')
    base = write_style(style, current).split('\n')
    new = write_style(style, target).split('\n')
    keep = set(stray_lines(style, original)) if text.strip() else set()
    result = '\n'.join(merge_lines(original, base, new, keep)) if text.strip() else '\n'.join(new)
    if not same_content(read_style(style, result), target, style == "table"):
        raise ConversionError("無法在保留原文的情況下寫回這個修改")
    return result
