import re
from dataclasses import dataclass, field

from tree_formats.plain_markdown import FENCE_MARKS, HEADING_RE, append_headings, heading_levels
from schema.templates import TERM_TEMPLATE, ConversionError
from schema.parse import Column, Table, join_category, split_category, split_lines

TERM_RE = re.compile(
    r'^(?P<depth>└*)'
    r'✦'
    r'(?:\[(?P<bracket_name>[^\]]+)\](?:\((?P<url>.*?)\))?(?=▶|$)|(?P<plain_name>[^▶\n]+))'
    r'(?:▶(?P<rest>.*))?$'
)
CONT_RE = re.compile(r'^⁝☰(.*)$')

TERM_COLUMNS = TERM_TEMPLATE.columns
SECTION, TERM, ABBR, ORIGINAL, DEFINITION, EXAMPLE, URL = (column.name for column in TERM_COLUMNS)
SYNTAX_MARKS = ("✦", "▶", "⁝☰", "｜", "└")
MARK_PATTERN = '|'.join(map(re.escape, SYNTAX_MARKS))
MARK_TO_ESCAPE_RE = re.compile(rf'(\\*)({MARK_PATTERN})')
TRAILING_BACKSLASHES_RE = re.compile(r'\\+$')
HIDDEN_MARKS = {mark: chr(0xFDD0 + index) for index, mark in enumerate(SYNTAX_MARKS)}
PLAIN_REPLACEMENTS = (("⁝☰", "例："), ("▶", "："), ("｜", " / "), ("✦", ""), ("└", ""))
NAME_SEPARATOR = "｜"
FOLD_START, FOLD_END = "▶", "◀"
FOLD_MARK_RE = re.compile(r'(\\*)([▶◀])(?!\ufe0f)')
TERM_START_RE = re.compile(r'\s*└*✦')


@dataclass
class TermRow:
    section: list[str]
    term: list[str] = field(default_factory=list)
    abbr: str = ""
    original: str = ""
    definition: str = ""
    example: str = ""
    url: str = ""

    def cells(self) -> list[str]:
        return [join_category(self.section), join_category(self.term), self.abbr, self.original, self.definition, self.example, self.url]

    def to_plain(self) -> "TermRow":
        return TermRow(
            [plain_text(segment).lstrip('#').strip() for segment in self.section],
            [plain_text(segment).strip('[] ') for segment in self.term],
            plain_text(self.abbr), plain_text(self.original), plain_text(self.definition), plain_text(self.example), self.url,
        )

    def escaped(self) -> "TermRow":
        return TermRow(
            [escape_marks(segment) for segment in self.section],
            [escape_marks(segment) for segment in self.term],
            escape_marks(self.abbr), escape_marks(self.original), escape_marks(self.definition, True), escape_marks(self.example, True), self.url,
        )

    def restored(self) -> "TermRow":
        return TermRow(
            [restore_marks(segment) for segment in self.section],
            [restore_marks(segment) for segment in self.term],
            restore_marks(self.abbr), restore_marks(self.original), restore_marks(self.definition), restore_marks(self.example), restore_marks(self.url),
        )


def find_folds(text: str, has_terms: bool) -> set[int]:
    found: set[int] = set()
    opened: list[int] = []
    offset = 0
    for line in text.split('\n'):
        is_separator = has_terms and TERM_START_RE.match(line) is not None
        if is_separator or not line.strip():
            opened = []
        for match in FOLD_MARK_RE.finditer(line):
            if len(match[1]) % 2:
                continue
            if match[2] == FOLD_END:
                if opened:
                    found.add(opened.pop())
            elif is_separator:
                is_separator = False
            else:
                opened.append(offset + match.start(2))
        offset += len(line) + 1
    return found


def escape_marks(value: str, keep_folds: bool = False) -> str:
    folds = find_folds(value, False) if keep_folds else set()
    return MARK_TO_ESCAPE_RE.sub(lambda match: f"{match[1] * 2}{'' if match.start(2) in folds else chr(92)}{match[2]}", value)


def hide_escaped_marks(text: str) -> str:
    folds = find_folds(text, True)

    def hide(match: re.Match) -> str:
        pairs, escaped = divmod(len(match[1]), 2)
        return '\\' * pairs + (HIDDEN_MARKS[match[2]] if escaped or match.start(2) in folds else match[2])

    return MARK_TO_ESCAPE_RE.sub(hide, text)


def restore_marks(value: str) -> str:
    for mark, hidden in HIDDEN_MARKS.items():
        value = value.replace(hidden, mark)
    return value


def before_mark(value: str) -> str:
    return TRAILING_BACKSLASHES_RE.sub(lambda match: match[0] * 2, value)


def plain_text(value: str) -> str:
    for mark, replacement in PLAIN_REPLACEMENTS:
        value = value.replace(mark, replacement)
    return value.strip()


def clean_explanation_text(text: str | None) -> str:
    if not text:
        return ""
    s = text.strip()
    changed = True
    while changed:
        changed = False
        for garbage in ("]()▶", "]()", "()▶", "[]()▶", "[]()"):
            if s.endswith(garbage):
                s = s[:-len(garbage)].rstrip()
                changed = True
        if s.endswith("▶"):
            s = s[:-1].rstrip()
            changed = True
    return s


def normalize_url(url: str | None) -> str:
    s = (url or "").strip()
    if not s:
        return ""
    open_count = s.count('(')
    close_count = s.count(')')
    if close_count > open_count:
        diff = close_count - open_count
        while diff > 0 and s.endswith(')'):
            s = s[:-1].rstrip()
            diff -= 1
    elif open_count > close_count:
        s += ')' * (open_count - close_count)
    return s


def repair_raw_term_line(line: str) -> str:
    if not line or ('✦' not in line and '└' not in line):
        return line
    s = line.strip()
    s = re.sub(r'^(└*✦)\[\[', r'\1[', s)
    s = clean_explanation_text(s)
    m = re.match(r'^(?P<pfx>└*✦\[[^\]]+\])\((?P<bodyhttp>https?://[^\s)]+)(?P<tail>.*)$', s)
    if not m:
        return s
    url_match = re.match(
        r'^(https?://[A-Za-z0-9_.~!*\'();:@&=+$,/?%#-]+(?:\([^)]*\)[A-Za-z0-9_.~!*\'();:@&=+$,/?%#-]*)*)(?P<extra>.*)$',
        m.group('bodyhttp') + m.group('tail'),
    )
    if not url_match:
        return s
    real_url = normalize_url(url_match.group(1))
    extra = url_match.group('extra')
    if extra.startswith(')'):
        extra = extra[1:]
    extra = extra.strip()
    if not extra:
        return f"{m.group('pfx')}({real_url})"
    return f"{m.group('pfx')}({real_url}){extra if extra.startswith('▶') else '▶' + extra}"


def parse_bracket_name(raw: str) -> tuple[str, str, str]:
    parts = [p.strip() for p in raw.split(NAME_SEPARATOR)]
    if len(parts) == 1:
        return parts[0], "", ""
    if len(parts) == 2:
        return parts[0], "", parts[1]
    return parts[0], parts[1], parts[2]


def join_term_name(name: str, abbr: str, original: str) -> str:
    parts = [part.strip() for part in (name, abbr, original) if part and part.strip()]
    return NAME_SEPARATOR.join([before_mark(part) for part in parts[:-1]] + parts[-1:])


def split_explanation(raw: str) -> tuple[str, str | None]:
    if '⁝☰' in raw:
        head, tail = raw.split('⁝☰', 1)
        return head.strip(), tail.strip()
    return raw.strip(), None


def is_term_line(line: str) -> bool:
    return bool(TERM_RE.match(repair_raw_term_line(line)))


def ends_term(line: str) -> bool:
    return bool(HEADING_RE.match(line)) or is_term_line(line)


def toggle_fence(fence: str, line: str) -> str:
    stripped = line.lstrip()
    if fence:
        return '' if stripped.startswith(fence) else fence
    return next((mark for mark in FENCE_MARKS if stripped.startswith(mark)), '')


def read_term(lines: list[str], start: int) -> tuple[int, dict, int]:
    match = TERM_RE.match(repair_raw_term_line(lines[start]))
    raw_name = match.group('bracket_name') or match.group('plain_name') or ''
    definition_parts: list[str] = []
    example_parts: list[str] = []
    head, example_head = split_explanation(match.group('rest') or '')
    if head:
        definition_parts.append(head)
    in_example = example_head is not None
    if example_head:
        example_parts.append(example_head)
    fence = ''
    end = start + 1
    while end < len(lines) and (fence or not ends_term(lines[end])):
        line = lines[end]
        continuation = None if fence else CONT_RE.match(line)
        if continuation:
            line = continuation.group(1)
            in_example = True
        (example_parts if in_example else definition_parts).append(line)
        fence = toggle_fence(fence, line)
        end += 1
    name, abbr, original = parse_bracket_name(raw_name)
    term = {
        "name": name,
        "abbr": abbr,
        "original": original,
        "definition": clean_explanation_text('\n'.join(definition_parts)),
        "example": clean_explanation_text('\n'.join(example_parts)),
        "url": normalize_url(match.group('url')),
    }
    return len(match.group('depth') or ''), term, end


def parse_term_markdown(text: str) -> tuple[list[TermRow], int]:
    lines = split_lines(text)
    rows: list[TermRow] = []
    headings: list[tuple[int, str]] = []
    term_stack: list[str] = []
    section_has_rows = True
    skipped = 0

    def section_path() -> list[str]:
        return [heading_text for _, heading_text in headings]

    def close_empty_section(next_level: int | None = None):
        is_parent = next_level is not None and bool(headings) and next_level > headings[-1][0]
        if not section_has_rows and not is_parent:
            rows.append(TermRow(section_path()))

    index = 0
    while index < len(lines):
        line = lines[index]
        heading = HEADING_RE.match(line)
        if heading:
            level = len(heading.group(1))
            close_empty_section(level)
            headings[:] = [item for item in headings if item[0] < level] + [(level, heading.group(2).strip())]
            term_stack = []
            section_has_rows = False
            index += 1
            continue
        if is_term_line(line):
            depth, term, index = read_term(lines, index)
            term_stack = term_stack[:depth] + [term["name"]]
            rows.append(TermRow(
                section_path(), list(term_stack), term["abbr"], term["original"],
                term["definition"], term["example"], term["url"],
            ))
            section_has_rows = True
            continue
        if line.strip():
            skipped += 1
        index += 1
    close_empty_section()
    return rows, skipped


def find_syntax_marks(rows: list[TermRow]) -> list[str]:
    problems = []
    for number, row in enumerate(rows, start=2):
        for column, value in zip(TERM_COLUMNS, row.cells()):
            marks = [mark for mark in SYNTAX_MARKS if mark in value] if column.name == URL else []
            if column.name == SECTION and any(segment.startswith('#') for segment in row.section):
                marks.append('#')
            if marks:
                problems.append(f"第 {number} 排「{column.name}」含有 {'、'.join(marks)}")
    return problems


def require_no_syntax_marks(rows: list[TermRow]):
    problems = find_syntax_marks(rows)
    if problems:
        raise ConversionError("網址不可含有術語語法符號，標題開頭不可為 #：" + "；".join(problems[:5]))


def read_term_markdown(data: bytes) -> tuple[Table, dict]:
    return markdown_to_table(data.decode('utf-8-sig'))


def write_term_markdown(table: Table) -> tuple[bytes, dict]:
    text, info = table_to_markdown(table)
    return text.encode('utf-8'), info


def markdown_to_table(text: str) -> tuple[Table, dict]:
    parsed, skipped = parse_term_markdown(hide_escaped_marks(text))
    plain = [row.to_plain() for row in parsed]
    rewritten = [number for number, (before, after) in enumerate(zip(parsed, plain), start=2) if before.cells() != after.cells()]
    rows = [row.restored() for row in plain]
    require_no_syntax_marks(rows)
    return drop_empty_optional_columns([row.cells() for row in rows]), {"skipped": skipped, "rewritten": rewritten}


def drop_empty_optional_columns(rows: list[list[str]]) -> Table:
    kept = [
        index for index, column in enumerate(TERM_COLUMNS)
        if column.name not in TERM_TEMPLATE.optional or any(cells[index] for cells in rows)
    ]
    return Table([TERM_COLUMNS[index] for index in kept], [[cells[index] for index in kept] for cells in rows])


def build_term_lines(depth: int, row: TermRow) -> list[str]:
    name = join_term_name(row.term[-1] if row.term else '', row.abbr, row.original)
    url = normalize_url(row.url)
    head = f"{'└' * depth}{f'✦[{name}]({url})' if url else f'✦{before_mark(name)}'}▶"
    definition_lines = start_fence_on_own_line(row.definition.splitlines()) or [""]
    example_lines = start_fence_on_own_line(row.example.splitlines())
    lines = [head + definition_lines[0]] + definition_lines[1:]
    if example_lines:
        if len(lines) > 1:
            lines.append(f"⁝☰{example_lines[0]}")
        else:
            lines[-1] = f"{before_mark(lines[-1])}⁝☰{example_lines[0]}"
        lines.extend(example_lines[1:])
    return lines


def start_fence_on_own_line(lines: list[str]) -> list[str]:
    return [""] + lines if lines and toggle_fence('', lines[0]) else lines


def column_reader(columns: list[Column]):
    positions = {column.name: index for index, column in enumerate(columns)}

    def read(cells: list[str], name: str) -> str:
        position = positions.get(name)
        return cells[position] if position is not None and position < len(cells) else ''

    return read


def table_to_markdown(table: Table) -> tuple[str, dict]:
    TERM_TEMPLATE.require_exact(table)
    read = column_reader(table.columns)
    rows = [
        TermRow(split_category(read(cells, SECTION)), split_category(read(cells, TERM)), read(cells, ABBR), read(cells, ORIGINAL), read(cells, DEFINITION), read(cells, EXAMPLE), read(cells, URL))
        for cells in table.rows
    ]
    require_no_syntax_marks(rows)
    rows = [row.escaped() for row in rows]
    lines: list[str] = []
    current_section: list[str] = []
    terms = 0
    for row in rows:
        append_headings(lines, row.section, heading_levels(current_section, row.section, not row.term))
        current_section = row.section
        if row.term:
            lines.extend(build_term_lines(len(row.term) - 1, row))
            terms += 1
    return '\n'.join(lines) + ('\n' if lines else ''), {"terms": terms}
