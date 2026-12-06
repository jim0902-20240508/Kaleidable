import csv
import json
import os
import re
from pathlib import Path

from config.load import ROOT_DIR, resolve_project_path
from schema.parse import parse_csv_text

LISTS_FILE = Path(os.environ.get("DEV_CONFIG_DIR") or ROOT_DIR) / "config-lists.json"
DEFAULT_SETTINGS = ROOT_DIR / "src" / "config" / "settings.csv"


def settings_files() -> list[Path]:
    try:
        data = json.loads(LISTS_FILE.read_text(encoding="utf-8-sig"))
        entries = data["lists"]["settings"]
        paths = [resolve_project_path(entry["path"]) for entry in entries if entry.get("enabled") is not False and entry.get("path")]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        paths = []
    return [*paths, DEFAULT_SETTINGS]


DECLARED_NAME = r'(?:--[A-Za-z0-9_-]+|[A-Za-z_][A-Za-z0-9_]+)'
DECLARATION_START = re.compile(rf'(?:^|;)\s*({DECLARED_NAME}(?:\s*,\s*{DECLARED_NAME})*)\s*:(?!//)')


def parse_declarations(value: str) -> list[tuple[str, str]]:
    text = value.strip()
    found = list(DECLARATION_START.finditer(text))
    if not found or found[0].start() != 0:
        return []
    ends = [match.start() for match in found[1:]] + [len(text)]
    return [(name.strip(), text[match.end():end].strip().removesuffix(';').strip()) for match, end in zip(found, ends) for name in match.group(1).split(',')]


def read_values(path: Path) -> dict[str, str]:
    try:
        columns, rows = parse_csv_text(path.read_text(encoding="utf-8"))
        names = [column.name for column in columns]
        value_column = names.index("value")
    except (OSError, ValueError, csv.Error):
        return {}
    return {name: value for row in rows if len(row) > value_column for name, value in parse_declarations(row[value_column])}


def first_value(name: str) -> str:
    return next((value for path in settings_files() if (value := read_values(path).get(name))), "")
