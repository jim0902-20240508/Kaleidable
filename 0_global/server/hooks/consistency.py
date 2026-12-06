import csv
import hashlib
import io
import re
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

GLOBAL_ROOT = Path(__file__).resolve().parents[2]
GLOBAL_PREFIX = '@global/'
CONFIG_FILE = Path('src') / 'config' / 'consistency.csv'
HOTKEYS_FILE = Path('src') / 'config' / 'hotkeys.csv'
LOCALES_FILE = Path('src') / 'config' / 'locales.csv'
SKIPPED_DIRS = {'generated', 'node_modules', 'dist', '__pycache__'}
SOURCE_SUFFIXES = {'.js', '.mjs', '.css', '.html'}
SCRIPT_SUFFIXES = {'.js', '.mjs', '.html'}
BASE_LANGUAGE = 'zh-TW'

MENU_TEXT = re.compile(r"\btext:\s*(?:\(?[\w\s,]*\)?\s*=>\s*)?t\(\s*['\"]([\w.]+)['\"]")
MENU_HOTKEY = re.compile(r"\bhotkey(?:Text|Of)\(\s*['\"]([\w.]+)['\"]")
MENU_COMMAND = re.compile(r"\b(?:command|submenu)\b")
NATIVE_SELECT = re.compile(r"<select\b|<\$\{Select\}|\bimport\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*['\"][^'\"]*controls/select\.js")
SUGGEST_TAG = re.compile(r'<\$\{(?:SuggestInput|ChoiceInput)\}')
NUMBERED_ATTR = re.compile(r'\bnumbered\b')
TOGGLE_ATTR = re.compile(r'\bonToggle=')
CSS_RULE = re.compile(r'([^{}]+)\{([^{}]*)\}')
CSS_COLOR = re.compile(r'(?<![\w-])color\s*:\s*([^;]+)')
TOP_FUNCTION = re.compile(r'^(?:export\s+)?(?:async\s+)?function\*?\s+(\w+)\s*\(|^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|\w+)\s*=>', re.M)
GLOBAL_EXPORT = re.compile(r'^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let)\s+(\w+)', re.M)
FILE_REFERENCE = re.compile(r'\.(?:js|mjs|css|csv|html|json|md)\b')
STATIC_IMPORT = re.compile(r"^[ \t]*(?:import|export)\b(?:[^'\";()]*?\bfrom\b)?[ \t]*['\"]([^'\"\n]+)['\"]", re.M)


@dataclass
class ConsistencyResult:
    warnings: dict = field(default_factory=lambda: defaultdict(list))
    blocked: dict = field(default_factory=lambda: defaultdict(list))

    def warn(self, check: str, message: str):
        self.warnings[check].append(message)

    def block(self, check: str, message: str):
        self.blocked[check].append(message)


@dataclass
class Source:
    label: str
    path: Path
    text: str
    is_global: bool


@dataclass
class Settings:
    single_select: set = field(default_factory=set)
    hint_classes: set = field(default_factory=set)
    single_item_patterns: list = field(default_factory=list)
    allowed_duplicates: set = field(default_factory=set)
    scoped_prefixes: set = field(default_factory=set)
    allowed_names: set = field(default_factory=set)
    menu_aliases: set = field(default_factory=set)
    min_body_length: int = 120


def read_csv_rows(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    return list(csv.DictReader(io.StringIO(path.read_bytes().decode('utf-8-sig'))))


def clean_header(row: dict) -> dict:
    return {key.split(':')[0].strip(): (value or '').strip() for key, value in row.items() if key}


def load_settings(roots: list[Path]) -> Settings:
    settings = Settings()
    for root in roots:
        for row in map(clean_header, read_csv_rows(root / CONFIG_FILE)):
            category, item, value = row.get('category', ''), row.get('id', ''), row.get('value', '')
            if category == 'single_select':
                settings.single_select.add(item)
            elif category == 'hint_class':
                settings.hint_classes.add(item)
            elif category == 'single_item_pattern':
                settings.single_item_patterns.append((item, re.compile(value)))
            elif category == 'allowed_duplicate':
                settings.allowed_duplicates.add(item)
            elif category == 'scoped_prefix':
                settings.scoped_prefixes.add(item)
            elif category == 'menu_alias':
                settings.menu_aliases.add(item)
            elif category == 'allowed_name':
                settings.allowed_names.add(item)
            elif category == 'min_body_length':
                settings.min_body_length = int(value)
    return settings


def load_hotkeys(roots: list[Path]) -> set:
    return {f"{row['category']}.{row['action']}" for root in roots for row in map(clean_header, read_csv_rows(root / HOTKEYS_FILE))}


def load_locales(roots: list[Path]) -> dict:
    texts = {}
    for root in roots:
        for row in map(clean_header, read_csv_rows(root / LOCALES_FILE)):
            texts[f"{row['category']}.{row['id']}"] = row.get(BASE_LANGUAGE, '')
    return texts


def collect_sources(root: Path, is_global: bool) -> list[Source]:
    sources = []
    base = root / 'src'
    for path in sorted(base.rglob('*')):
        if path.suffix not in SOURCE_SUFFIXES or SKIPPED_DIRS & set(path.relative_to(base).parts):
            continue
        relative = path.relative_to(root).as_posix()
        sources.append(Source(GLOBAL_PREFIX + relative if is_global else relative, path, path.read_bytes().decode('utf-8-sig'), is_global))
    return sources


def line_of(text: str, offset: int) -> int:
    return text.count('\n', 0, offset) + 1


def matching_close(text: str, start: int, opener: str, closer: str) -> int:
    depth = 0
    quote = ''
    index = start
    while index < len(text):
        char = text[index]
        if quote:
            if char == '\\':
                index += 1
            elif char == quote:
                quote = ''
        elif char in '\'"`':
            quote = char
        elif char == opener:
            depth += 1
        elif char == closer:
            depth -= 1
            if depth == 0:
                return index
        index += 1
    return -1


def enclosing_object(text: str, offset: int) -> tuple[int, int]:
    depth = 0
    index = offset
    while index >= 0:
        char = text[index]
        if char == '}':
            depth += 1
        elif char == '{':
            if depth == 0:
                end = matching_close(text, index, '{', '}')
                return index, end
            depth -= 1
        index -= 1
    return -1, -1


def menu_items(source: Source):
    seen = set()
    for found in MENU_TEXT.finditer(source.text):
        start, end = enclosing_object(source.text, found.start())
        if start < 0 or end < 0 or start in seen:
            continue
        body = source.text[start:end + 1]
        if 'onSelect' not in body:
            continue
        seen.add(start)
        hotkey = MENU_HOTKEY.search(body)
        shows_hotkey = 'hotkey' in body or MENU_COMMAND.search(body) is not None
        yield found.group(1), hotkey.group(1) if hotkey else None, shows_hotkey, line_of(source.text, start)


def action_of(item_id: str) -> str:
    return item_id.split('.')[-1]


def check_menus(sources: list[Source], hotkeys: set, locales: dict, menu_aliases: set, result: ConsistencyResult):
    hotkeys_by_action = defaultdict(list)
    for hotkey in sorted(hotkeys):
        hotkeys_by_action[action_of(hotkey)].append(hotkey)
    used = defaultdict(set)
    for source in sources:
        for text_id, hotkey_id, has_hotkey, line in menu_items(source):
            place = f'{source.label}:{line}'
            used[text_id].add(place)
            if not has_hotkey and (text_id in hotkeys or hotkeys_by_action.get(action_of(text_id))):
                candidates = [text_id] if text_id in hotkeys else hotkeys_by_action[action_of(text_id)]
                result.warn('右鍵選單缺快捷鍵', f'{place} {text_id} 可能對應熱鍵 {"、".join(candidates)}，但未顯示')
            if hotkey_id and hotkey_id != text_id and text_id not in menu_aliases:
                result.warn('選單文字鍵與熱鍵鍵不同', f'{place} 文字 {text_id}、熱鍵 {hotkey_id}，應共用 {hotkey_id}')
    by_text = defaultdict(set)
    for text_id in used:
        if locales.get(text_id):
            by_text[locales[text_id]].add(text_id)
    for text, ids in by_text.items():
        if len(ids) > 1:
            places = '、'.join(sorted({place for item_id in ids for place in used[item_id]}))
            result.warn('同一名稱多個鍵', f'「{text}」：{"、".join(sorted(ids))}（{places}）')


def check_dropdowns(sources: list[Source], settings: Settings, result: ConsistencyResult):
    for source in sources:
        if source.path.suffix not in SCRIPT_SUFFIXES:
            continue
        for found in NATIVE_SELECT.finditer(source.text):
            result.block('原生下拉選單', f'{source.label}:{line_of(source.text, found.start())} 改用 SuggestInput')
        for found in SUGGEST_TAG.finditer(source.text):
            end = source.text.find('/>', found.end())
            attrs = source.text[found.end():end if end > 0 else found.end()]
            place = f'{source.label}:{line_of(source.text, found.start())}'
            if NUMBERED_ATTR.search(attrs):
                result.block('下拉選單編號', f'{place} 不可設定 numbered，一律編號')
            if not TOGGLE_ATTR.search(attrs) and source.label not in settings.single_select and place not in settings.single_select:
                result.warn('下拉選單不是多選', f'{place} 沒有 onToggle')


def check_hint_colors(sources: list[Source], settings: Settings, result: ConsistencyResult):
    for source in sources:
        if source.path.suffix != '.css':
            continue
        for found in CSS_RULE.finditer(source.text):
            selector, body = found.group(1), found.group(2)
            last_parts = [part.strip().split()[-1] for part in selector.split(',') if part.strip()]
            for hint in settings.hint_classes:
                if not any(re.search(rf'\.{re.escape(hint)}(?![\w-])', part) for part in last_parts):
                    continue
                color = CSS_COLOR.search(body)
                if color and color.group(1).strip() != 'inherit':
                    result.block('說明文字顏色', f'{source.label}:{line_of(source.text, found.start())} .{hint} 的 color 應為 inherit（與選項同色）')


def check_single_items(sources: list[Source], settings: Settings, result: ConsistencyResult):
    for source in sources:
        if source.path.suffix not in SCRIPT_SUFFIXES:
            continue
        for name, pattern in settings.single_item_patterns:
            for found in pattern.finditer(source.text):
                result.warn('批量操作只處理單一項目', f'{source.label}:{line_of(source.text, found.start())} {name}：{found.group(0)}')


def function_bodies(source: Source):
    for found in TOP_FUNCTION.finditer(source.text):
        name = found.group(1) or found.group(2)
        brace = source.text.find('{', found.end())
        newline = source.text.find('\n', found.end())
        if brace < 0 or (found.group(2) and newline >= 0 and brace > newline):
            yield name, '', line_of(source.text, found.start())
            continue
        end = matching_close(source.text, brace, '{', '}')
        yield name, re.sub(r'\s+', '', source.text[brace:end + 1]) if end > 0 else '', line_of(source.text, found.start())


def check_duplicates(sources: list[Source], settings: Settings, result: ConsistencyResult, report_global: bool):
    global_exports = {name for source in sources if source.is_global for name in GLOBAL_EXPORT.findall(source.text)}
    names = defaultdict(list)
    bodies = defaultdict(list)
    for source in sources:
        if source.path.suffix not in SCRIPT_SUFFIXES:
            continue
        for name, body, line in function_bodies(source):
            place = f'{source.label}:{line}'
            if source.is_global == report_global:
                names[name].append(place)
                if not report_global and name in global_exports and name not in settings.allowed_duplicates:
                    result.warn('與 global 同名', f'{place} {name} 已由 global 匯出')
            if len(body) >= settings.min_body_length:
                bodies[hashlib.sha1(body.encode('utf-8')).hexdigest()].append((name, place, source.is_global))
    for name, places in names.items():
        files = {place.rsplit(':', 1)[0] for place in places}
        if len(files) > 1 and name not in settings.allowed_duplicates:
            result.warn('同名函式在多個檔案', f'{name}：{"、".join(places)}')
    for entries in bodies.values():
        if len({place.rsplit(':', 1)[0] for _, place, _ in entries}) > 1 and any(is_global == report_global for _, _, is_global in entries):
            result.warn('函式內容相同', '、'.join(f'{name}（{place}）' for name, place, _ in entries))


def check_scoped_names(sources: list[Source], settings: Settings, result: ConsistencyResult):
    for prefix in settings.scoped_prefixes:
        pattern = re.compile(rf'(?<![\w./-])(?:--)?{re.escape(prefix)}-[a-z][\w-]*')
        for source in sources:
            folders = source.label.removeprefix(GLOBAL_PREFIX).split('/')[:-1]
            stem = source.path.stem
            if any(prefix in part for part in folders) or prefix in stem:
                continue
            for found in pattern.finditer(source.text):
                name = found.group(0).removeprefix('--')
                if name in settings.allowed_names or FILE_REFERENCE.match(source.text, found.end()):
                    continue
                result.warn('名稱歧義', f'{source.label}:{line_of(source.text, found.start())} {found.group(0)} 用在 {prefix} 以外的功能')


def imported_path(source: Source, specifier: str) -> Path | None:
    if specifier.startswith(GLOBAL_PREFIX):
        return (GLOBAL_ROOT / 'src' / specifier.removeprefix(GLOBAL_PREFIX)).resolve()
    if specifier.startswith('.'):
        return (source.path.parent / specifier).resolve()
    return None


def import_graph(sources: list[Source]) -> dict[str, list[str]]:
    scripts = [source for source in sources if source.path.suffix in SCRIPT_SUFFIXES]
    labels = {source.path.resolve(): source.label for source in scripts}
    graph = {}
    for source in scripts:
        targets = (labels.get(imported_path(source, specifier)) for specifier in STATIC_IMPORT.findall(source.text))
        graph[source.label] = sorted({target for target in targets if target})
    return graph


def mutually_reachable(graph: dict[str, list[str]]) -> list[list[str]]:
    order = {}
    lowest = {}
    stack = []
    stacked = set()
    groups = []

    def visit(node: str):
        order[node] = lowest[node] = len(order)
        stack.append(node)
        stacked.add(node)
        for target in graph[node]:
            if target not in order:
                visit(target)
                lowest[node] = min(lowest[node], lowest[target])
            elif target in stacked:
                lowest[node] = min(lowest[node], order[target])
        if lowest[node] != order[node]:
            return
        group = []
        while not group or group[-1] != node:
            group.append(stack.pop())
            stacked.discard(group[-1])
        if len(group) > 1 or node in graph[node]:
            groups.append(sorted(group))

    for node in graph:
        if node not in order:
            visit(node)
    return groups


def check_cycles(sources: list[Source], result: ConsistencyResult, report_global: bool):
    graph = import_graph(sources)
    global_labels = {source.label for source in sources if source.is_global}
    for group in mutually_reachable(graph):
        if all((label in global_labels) != report_global for label in group):
            continue
        edges = '；'.join(f'{label} → {"、".join(target for target in graph[label] if target in group)}' for label in group)
        result.warn('模組互相引用', f'{len(group)} 個檔案：{edges}')


def check_consistency(root: Path) -> ConsistencyResult:
    root = root.resolve()
    report_global = root == GLOBAL_ROOT
    roots = [GLOBAL_ROOT] if report_global else [GLOBAL_ROOT, root]
    settings = load_settings(roots)
    hotkeys = load_hotkeys(roots)
    locales = load_locales(roots)
    sources = collect_sources(GLOBAL_ROOT, True)
    if not report_global:
        sources += collect_sources(root, False)
    own = [source for source in sources if source.is_global == report_global]
    result = ConsistencyResult()
    check_menus(own, hotkeys, locales, settings.menu_aliases, result)
    check_dropdowns(own, settings, result)
    check_hint_colors(own, settings, result)
    check_single_items(own, settings, result)
    check_duplicates(sources, settings, result, report_global)
    check_scoped_names(own, settings, result)
    check_cycles(sources, result, report_global)
    return result


def format_report(result: ConsistencyResult) -> str:
    lines = []
    for title, groups in (('阻擋', result.blocked), ('警告', result.warnings)):
        for check, messages in groups.items():
            lines.append(f'[{title}] {check}（{len(messages)}）')
            lines += [f'  {message}' for message in messages]
    return '\n'.join(lines) or '一致性檢查通過'


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else GLOBAL_ROOT
    report = check_consistency(target)
    print(format_report(report))
    sys.exit(1 if report.blocked else 0)
