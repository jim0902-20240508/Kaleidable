import os
import re
import sys

from . import keys

ESC = '\033'
C_TITLE = f'{ESC}[1;38;2;255;255;255m'
C_TEXT = f'{ESC}[38;2;220;220;200m'
C_PROJ = f'{ESC}[1;38;2;255;255;255m'
C_SEL = f'{ESC}[30;48;2;255;255;255m'
C_ARROW = f'{ESC}[1;38;2;255;255;255m'
C_GREEN = f'{ESC}[38;2;50;205;50m'
C_BLUE = f'{ESC}[38;2;74;165;255m'
C_CYAN = f'{ESC}[38;2;78;201;176m'
C_ERROR = f'{ESC}[38;2;255;102;102m'
C_RESET = f'{ESC}[0m'
C_CLR_EOL = f'{ESC}[K'


def clear_screen():
    os.system('cls' if os.name == 'nt' else 'clear')


MENU_ACTIONS = ('MODE', 'PREVIEW', 'BACK', 'EXIT')
ANSI_PATTERN = re.compile(r'\033\[[0-9;]*m')


def has_interactive_console() -> bool:
    return keys.is_supported() and sys.stdin.isatty()


def is_shift_pressed() -> bool:
    if sys.platform != 'win32':
        return False
    try:
        import ctypes
        u32 = ctypes.windll.user32
        return bool(
            (u32.GetAsyncKeyState(0x10) & 0x8000) or
            (u32.GetAsyncKeyState(0xA0) & 0x8000) or
            (u32.GetAsyncKeyState(0xA1) & 0x8000) or
            (u32.GetKeyState(0x10) & 0x8000)
        )
    except Exception:
        return False


def enable_vt():
    if os.name == 'nt':
        os.system('')


def press_any_key():
    if not sys.stdin.isatty():
        return
    try:
        input()
    except (EOFError, KeyboardInterrupt):
        pass


def wait_for_exit_key(key_actions: dict | None = None):
    import time
    interactive = has_interactive_console()
    try:
        with keys.key_input_mode():
            while True:
                time.sleep(0.1)
                if not interactive or not keys.has_key():
                    continue
                ch = keys.read_key()
                if ch.lower() in ('q', 'x') or ch == '\x1b':
                    break
                action = (key_actions or {}).get(ch.lower())
                if action:
                    action()
    except KeyboardInterrupt:
        pass


def read_escape_sequence() -> str:
    sequence = ''
    while len(sequence) < 2 and keys.has_key():
        sequence += keys.read_key()
    return sequence


def handle_key(ch: str, selected_index: int, total_items: int, allow_back: bool) -> tuple[str, int]:
    if ch in ('\xe0', '\x00'):
        code = keys.read_key()
        if code == 'H':
            return 'CHANGE_INDEX', (selected_index - 1) % total_items
        if code == 'P':
            return 'CHANGE_INDEX', (selected_index + 1) % total_items
        if code == '\x0f':
            return 'PREVIEW', selected_index
        return '', selected_index

    if ch == '\t':
        return ('PREVIEW' if is_shift_pressed() else 'MODE'), selected_index
    if ch.lower() == 'p':
        return 'PREVIEW', selected_index
    if ch in ('\r', '\n'):
        return 'SELECT', selected_index
    if ch.lower() in ('x', 'q'):
        return 'EXIT', selected_index
    if allow_back and ch.lower() == 'b':
        return 'BACK', selected_index
    if ch == '\x1b':
        sequence = read_escape_sequence()
        if sequence == '[A':
            return 'CHANGE_INDEX', (selected_index - 1) % total_items
        if sequence == '[B':
            return 'CHANGE_INDEX', (selected_index + 1) % total_items
        if sequence == '[Z':
            return 'PREVIEW', selected_index
        return ('BACK' if allow_back else 'EXIT'), selected_index
    if '1' <= ch <= '9' and int(ch) <= total_items:
        return 'SELECT_NUM', int(ch) - 1
    return '', selected_index


def render_menu(title: str, opt_list: list, selected_index: int) -> str:
    lines = [f'{ESC}[H', title + C_CLR_EOL, C_CLR_EOL]
    for idx, (_, label) in enumerate(opt_list):
        num = idx + 1
        if idx == selected_index:
            lines.append(f'{C_ARROW}>{C_RESET} {C_TEXT}{num}.{C_RESET} {C_SEL}{ANSI_PATTERN.sub("", label)}{C_RESET}{C_CLR_EOL}')
        else:
            lines.append(f'  {C_TEXT}{num}. {label}{C_RESET}{C_CLR_EOL}')
    lines.append(C_CLR_EOL)
    lines.append(f'  {C_TEXT}操作：[Tab] 模式 ｜ [Shift+Tab] 或 [P] 預覽熱載入 ｜ [Enter] 確認 ｜ [Q] 退出{C_RESET}{C_CLR_EOL}\n\n')
    return '\n'.join(lines)


def select_menu_fallback(title: str, opt_list: list, allow_back: bool) -> str | None:
    print(f'\n{title}\n')
    for i, (_, label) in enumerate(opt_list, start=1):
        print(f'  {i}. {label}')
    try:
        ans = input('\n請輸入選項: ').strip().lower()
    except (EOFError, KeyboardInterrupt):
        return 'EXIT'
    if ans in ('x', 'q', 'exit'):
        return 'EXIT'
    if ans == 'm':
        return 'MODE'
    if ans == 'p':
        return 'PREVIEW'
    if allow_back and ans in ('b', 'back', '0'):
        return 'BACK'
    if ans.isdigit() and 1 <= int(ans) <= len(opt_list):
        return opt_list[int(ans) - 1][0]
    return next((key for key, _ in opt_list if ans == key.lower()), None)


def select_menu(title: str, options: list = None, allow_back: bool = False) -> str | None:
    enable_vt()
    opt_list = [(str(opt[0]), str(opt[1])) if isinstance(opt, (tuple, list)) else (str(opt), str(opt)) for opt in (options or [])]
    if not opt_list:
        return None
    if not has_interactive_console():
        return select_menu_fallback(title, opt_list, allow_back)

    selected_index = 0
    clear_screen()
    try:
        sys.stdout.write(f'{ESC}[?25l')
        sys.stdout.flush()
        with keys.key_input_mode():
            while True:
                sys.stdout.write(render_menu(title, opt_list, selected_index))
                sys.stdout.flush()
                action, val = handle_key(keys.read_key(), selected_index, len(opt_list), allow_back)
                if action == 'CHANGE_INDEX':
                    selected_index = val
                elif action == 'SELECT':
                    return opt_list[selected_index][0]
                elif action == 'SELECT_NUM':
                    return opt_list[val][0]
                elif action in MENU_ACTIONS:
                    return action
    finally:
        sys.stdout.write(f'{ESC}[?25h')
        sys.stdout.flush()
