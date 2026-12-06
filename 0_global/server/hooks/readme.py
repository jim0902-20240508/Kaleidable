import re
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

KALEIDABLE_SERVER = Path(__file__).resolve().parents[3] / '1_app' / 'Kaleidable' / 'server'
if str(KALEIDABLE_SERVER) not in sys.path:
    sys.path.append(str(KALEIDABLE_SERVER))

from schema.parse import split_category
from table_formats.csv_table import read_csv

FIELDS = ('section', 'term', 'original', 'definition', 'example', 'url')
SECTION, TERM, ORIGINAL, DEFINITION, EXAMPLE, URL = range(len(FIELDS))
PATH_SEPARATOR = ' › '
JS_KEYWORDS = r'(?!(?:if|for|while|switch|catch|return|case|default|else|do|try|finally|with)\b)'
JS_DECLARATION = re.compile(r'^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|class\s+(\w+)|(?:const|let|var)\s+(\w+)\s*=|' + JS_KEYWORDS + r'(\w+)\s*\([^)]*\)\s*\{|' + JS_KEYWORDS + r'(\w+)\s*:)')
PY_DECLARATION = re.compile(r'^\s*(?:(?:async\s+)?def\s+(\w+)|class\s+(\w+)|(\w+)\s*(?::[^=]*)?=)')
LANGUAGES = {
    '.js': JS_DECLARATION,
    '.mjs': JS_DECLARATION,
    '.py': PY_DECLARATION,
}


@dataclass
class ReadmeResult:
    warnings: list[str] = field(default_factory=list)
    blocked: list[str] = field(default_factory=list)


def first_group(match) -> str:
    return next((group for group in match.groups() if group), '')


def declared_names(path: Path) -> set:
    pattern = LANGUAGES[path.suffix]
    return {first_group(found) for line in path.read_bytes().decode('utf-8-sig').splitlines() if (found := pattern.match(line))}


def is_source_path(url: str) -> bool:
    return bool(url) and '://' not in url and PurePosixPath(url).suffix in LANGUAGES


def read_rows(data: bytes) -> list[list[str]]:
    table = read_csv(data)[0]
    position = {column.name: index for index, column in enumerate(table.columns)}
    return [[cells[position[name]] if name in position and position[name] < len(cells) else '' for name in FIELDS] for cells in table.rows]


def place(row: list[str]) -> str:
    return PATH_SEPARATOR.join(split_category(row[SECTION]) + split_category(row[TERM]))


def duplicates(values: list) -> list:
    return [value for value, count in Counter(values).items() if count > 1]


def check_sources(root: Path, rows: list[list[str]], result: ReadmeResult):
    by_url = {}
    for row in rows:
        if is_source_path(row[URL]):
            by_url.setdefault(row[URL], []).append(row)
    for url, url_rows in by_url.items():
        path = root / url
        if not path.is_file():
            result.blocked.append(f'找不到檔案：{url}（{place(url_rows[0])}）')
            continue
        names = declared_names(path)
        result.blocked += [f'{url} 沒有宣告 {row[ORIGINAL]}：{place(row)}' for row in url_rows if row[ORIGINAL] and row[ORIGINAL] not in names]


def check_section_order(rows: list[list[str]], result: ReadmeResult):
    opened = set()
    current = []
    for number, row in enumerate(rows, 1):
        segments = split_category(row[SECTION])
        if segments == current:
            continue
        shared = 0
        while shared < min(len(segments), len(current)) and segments[shared] == current[shared]:
            shared += 1
        if shared == len(segments):
            shared = len(segments) - 1
        for depth in range(max(shared, 0), len(segments)):
            section = tuple(segments[:depth + 1])
            if section in opened:
                result.blocked.append(f'章節不相連：第 {number} 排的 {PATH_SEPARATOR.join(section)} 在前面已出現過')
            opened.add(section)
        current = segments


def check_readme(root: Path) -> ReadmeResult:
    source = root / 'README.csv'
    if not source.exists():
        return ReadmeResult(blocked=['找不到 README.csv'])
    result = ReadmeResult()
    rows = read_rows(source.read_bytes())
    result.blocked += [f'術語同名：{PATH_SEPARATOR.join(key)}' for key in duplicates([(row[SECTION], row[TERM]) for row in rows])]
    check_section_order(rows, result)
    check_sources(root, rows, result)
    return result
