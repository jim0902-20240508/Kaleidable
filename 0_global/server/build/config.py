import csv
import io

LIST_KEYS = ('external', 'clean_dirs', 'clean_files', 'depends')
LIST_PARENTS = ('hooks',)
PAIR_KEYS = {'build': ('entry', 'output'), 'copy': ('from', 'to')}
PAIR_SEPARATOR = '→'


class BuildConfigError(ValueError):
    pass


def header_name(cell: str) -> str:
    return cell.split(':', 1)[0].strip()


def parse_pairs(names: tuple, text: str, number: int) -> list[dict]:
    items = [item.strip() for item in text.split(';') if item.strip()]
    pairs = [[part.strip() for part in item.split(PAIR_SEPARATOR)] for item in items]
    if any(len(pair) != 2 or not all(pair) for pair in pairs):
        raise BuildConfigError(f'第 {number} 排需要以 ; 分隔的「來源{PAIR_SEPARATOR}目的」：{text}')
    return [dict(zip(names, pair)) for pair in pairs]


def parse_value(segments: list[str], raw: str, number: int):
    text = raw.strip()
    if len(segments) > 2 and segments[-1] in PAIR_KEYS:
        return parse_pairs(PAIR_KEYS[segments[-1]], text, number)
    if segments[-1] in LIST_KEYS or (len(segments) > 1 and segments[-2] in LIST_PARENTS):
        return [item.strip() for item in text.split(';') if item.strip()]
    if text in ('true', 'false'):
        return text == 'true'
    return text


def set_path(node: dict, segments: list[str], value, number: int):
    for segment in segments[:-1]:
        node = node.setdefault(segment, {})
        if not isinstance(node, dict):
            raise BuildConfigError(f'第 {number} 排的 path 與前面的設定衝突：{"/".join(segments)}')
    if segments[-1] in node:
        raise BuildConfigError(f'第 {number} 排的 path 與前面的設定衝突：{"/".join(segments)}')
    node[segments[-1]] = value


def parse_build_csv(text: str) -> dict:
    rows = list(csv.reader(io.StringIO(text.lstrip('﻿'))))
    if not rows:
        return {}
    names = [header_name(cell) for cell in rows[0]]
    if 'path' not in names or 'value' not in names:
        raise BuildConfigError('build.csv 需要 path、value 兩欄')
    path_at, value_at = names.index('path'), names.index('value')
    projects: dict = {}
    for number, cells in enumerate(rows[1:], start=2):
        path = cells[path_at].strip() if path_at < len(cells) else ''
        if not path:
            continue
        segments = [segment.strip() for segment in path.split('/')]
        if len(segments) < 2 or not all(segments):
            raise BuildConfigError(f'第 {number} 排的 path 格式錯誤：{path}')
        value = parse_value(segments, cells[value_at] if value_at < len(cells) else '', number)
        setting_path = segments[1:] if len(segments) == 2 else ['targets', *segments[1:]]
        set_path(projects.setdefault(segments[0], {}), setting_path, value, number)
    return projects
