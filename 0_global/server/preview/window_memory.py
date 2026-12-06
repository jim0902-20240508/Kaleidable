import ctypes
import json
import os
import threading
import time
from ctypes import wintypes
from pathlib import Path
from urllib.parse import urlsplit

from .win32 import IS_WINDOWS, find_windows, get_process_name, get_window_title, user32

STATE_FILE = Path(os.environ.get('LOCALAPPDATA', '')) / 'dev-builder' / 'window-state.json'
FIND_INTERVAL_SEC = 0.2
FAST_FIND_INTERVAL_SEC = 0.005
PARK_INTERVAL_SEC = 0.003
PARK_TIMEOUT_SEC = 0.5
PARK_JOIN_TIMEOUT_SEC = 1
FIND_TIMEOUT_SEC = 15
PLACE_TIMEOUT_SEC = 1
RECORD_INTERVAL_SEC = 2
DPI_AWARENESS_PER_MONITOR_V2 = -4
MONITOR_DEFAULTTONULL = 0
MDT_EFFECTIVE_DPI = 0
DEFAULT_DPI = 96
SW_SHOWMAXIMIZED = 3
SW_SHOWNOACTIVATE = 4
SWP_PARK = 0x0001 | 0x0004 | 0x0010 | 0x0400
WM_CLOSE = 0x0010
INSET_RATIO = 8
DEFAULT_POSITION = 10
FIREFOX_EXE = 'firefox.exe'


class WINDOWPLACEMENT(ctypes.Structure):
    _fields_ = [
        ('length', wintypes.UINT),
        ('flags', wintypes.UINT),
        ('showCmd', wintypes.UINT),
        ('ptMinPosition', wintypes.POINT),
        ('ptMaxPosition', wintypes.POINT),
        ('rcNormalPosition', wintypes.RECT),
    ]


def enable_dpi_awareness():
    try:
        user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(DPI_AWARENESS_PER_MONITOR_V2))
    except Exception:
        pass


class MONITORINFO(ctypes.Structure):
    _fields_ = [
        ('cbSize', wintypes.DWORD),
        ('rcMonitor', wintypes.RECT),
        ('rcWork', wintypes.RECT),
        ('dwFlags', wintypes.DWORD),
    ]


def pending_title(url: str) -> str:
    parts = urlsplit(url)
    return f'{parts.hostname}_{parts.path}'


def get_placement(hwnd) -> WINDOWPLACEMENT | None:
    placement = WINDOWPLACEMENT(length=ctypes.sizeof(WINDOWPLACEMENT))
    return placement if user32.GetWindowPlacement(hwnd, ctypes.byref(placement)) else None


def read_placement(hwnd) -> dict | None:
    if not user32.IsWindow(hwnd) or not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd):
        return None
    placement = get_placement(hwnd)
    if not placement:
        return None
    rect = placement.rcNormalPosition
    return {
        'normal': [rect.left, rect.top, rect.right, rect.bottom],
        'maximized': bool(user32.IsZoomed(hwnd)),
    }


def is_rect_on_screen(rect: list[int]) -> bool:
    return bool(monitor_of(rect))


def inset(rect: list[int]) -> list[int]:
    left, top, right, bottom = rect
    x, y = (right - left) // INSET_RATIO, (bottom - top) // INSET_RATIO
    return [left + x, top + y, right - x, bottom - y]


def is_valid_rect(rect) -> bool:
    return isinstance(rect, list) and len(rect) == 4 and all(isinstance(value, int) for value in rect) and rect[0] < rect[2] and rect[1] < rect[3]


def normalize_state(data) -> dict | None:
    if not isinstance(data, dict):
        return None
    maximized = bool(data.get('maximized'))
    if is_valid_rect(data.get('normal')):
        return {'normal': data['normal'], 'maximized': maximized}
    if is_valid_rect(data.get('rect')):
        return {'normal': inset(data['rect']) if maximized else data['rect'], 'maximized': maximized}
    return None


def default_state(width: int, height: int, maximize: bool) -> dict:
    normal = [DEFAULT_POSITION, DEFAULT_POSITION, DEFAULT_POSITION + width, DEFAULT_POSITION + height]
    screen = monitor_bounds(monitor_of(normal)) if maximize else None
    return {'normal': inset(screen) if screen else normal, 'maximized': maximize}


def monitor_of(rect: list[int]) -> int:
    r = wintypes.RECT(*rect)
    return user32.MonitorFromRect(ctypes.byref(r), MONITOR_DEFAULTTONULL)


def monitor_bounds(monitor: int) -> list[int] | None:
    info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
    if not user32.GetMonitorInfoW(wintypes.HMONITOR(monitor), ctypes.byref(info)):
        return None
    return [info.rcMonitor.left, info.rcMonitor.top, info.rcMonitor.right, info.rcMonitor.bottom]


def scale_of(rect: list[int]) -> float:
    x, y = wintypes.UINT(), wintypes.UINT()
    try:
        ctypes.windll.shcore.GetDpiForMonitor(wintypes.HMONITOR(monitor_of(rect)), MDT_EFFECTIVE_DPI, ctypes.byref(x), ctypes.byref(y))
    except Exception:
        return 1
    return (x.value or DEFAULT_DPI) / DEFAULT_DPI


def launch_bounds(rect: list[int], scale: float) -> list[int]:
    left, top, right, bottom = rect
    return [round(value / scale) for value in (left, top, right - left, bottom - top)]


def apply_placement(hwnd, state: dict):
    is_on_target = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL) == monitor_of(state['normal'])
    if is_on_target and read_placement(hwnd) == state:
        return
    if state['maximized'] and is_on_target:
        user32.ShowWindow(hwnd, SW_SHOWMAXIMIZED)
    placement = get_placement(hwnd)
    if not placement:
        return
    placement.rcNormalPosition = wintypes.RECT(*state['normal'])
    placement.flags = 0
    placement.showCmd = SW_SHOWMAXIMIZED if state['maximized'] else SW_SHOWNOACTIVATE
    user32.SetWindowPlacement(hwnd, ctypes.byref(placement))


def park_until_visible(hwnd, bounds: list[int]) -> list[threading.Thread]:
    left, _, _, bottom = bounds
    arguments = (hwnd, None, left, bottom - 1, 0, 0, SWP_PARK)
    threads = []
    deadline = time.time() + PARK_TIMEOUT_SEC
    while time.time() < deadline and not user32.IsWindowVisible(hwnd):
        thread = threading.Thread(target=user32.SetWindowPos, args=arguments, daemon=True)
        thread.start()
        threads.append(thread)
        time.sleep(PARK_INTERVAL_SEC)
    return threads


def join_all(threads: list[threading.Thread]):
    deadline = time.time() + PARK_JOIN_TIMEOUT_SEC
    for thread in threads:
        thread.join(max(0, deadline - time.time()))


def restore_window(hwnd, state: dict):
    bounds = monitor_bounds(monitor_of(state['normal']))
    parking = park_until_visible(hwnd, bounds) if bounds else []
    try:
        join_all(parking)
    finally:
        apply_placement(hwnd, state)
    if any(thread.is_alive() for thread in parking):
        join_all(parking)
        apply_placement(hwnd, state)


def load_all_states() -> dict:
    try:
        return json.loads(STATE_FILE.read_text(encoding='utf-8'))
    except Exception:
        return {}


def save_state(key: str, data: dict):
    states = load_all_states()
    states[key] = data
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(states, ensure_ascii=False, indent=2), encoding='utf-8')


class WindowMemory:
    def __init__(self, key: str, title: str, exe_name: str, url: str, width: int, height: int, maximize: bool):
        self.key = key
        self.title = title
        self.pending_title = pending_title(url)
        self.exe_name = exe_name.lower()
        self.hwnd = None
        self.stale_hwnds = set()
        self.last_saved = load_all_states().get(key)
        self.default_window = (width, height, maximize)
        self.restore_state = None
        self.stop_event = threading.Event()
        self.placed = threading.Event()
        self.thread = None

    def snapshot_existing_windows(self):
        if not IS_WINDOWS:
            return
        enable_dpi_awareness()
        self.stale_hwnds = set(find_windows(lambda hwnd: True))
        state = normalize_state(self.last_saved)
        self.restore_state = state if state and is_rect_on_screen(state['normal']) else default_state(*self.default_window)

    def launch_window(self) -> dict | None:
        if not self.restore_state:
            return None
        normal = self.restore_state['normal']
        return {'bounds': launch_bounds(normal, scale_of(normal)), 'maximize': self.restore_state['maximized']}

    def matches(self, hwnd) -> bool:
        if hwnd in self.stale_hwnds:
            return False
        title = get_window_title(hwnd)
        is_page = title in (self.title, self.pending_title) or (self.exe_name == FIREFOX_EXE and self.title in title)
        return is_page and get_process_name(hwnd) == self.exe_name

    def start(self):
        if not IS_WINDOWS:
            return
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def wait_until_placed(self):
        if self.thread:
            self.placed.wait(PLACE_TIMEOUT_SEC)

    def stop(self):
        self.stop_event.set()
        if self.thread:
            self.thread.join(timeout=1)
        self.record()
        if self.hwnd and user32.IsWindow(self.hwnd):
            user32.PostMessageW(self.hwnd, WM_CLOSE, 0, 0)

    def wait_for_window(self, timeout: float | None, interval: float):
        deadline = time.time() + timeout if timeout else None
        while not self.stop_event.is_set():
            new_hwnds = find_windows(self.matches)
            if new_hwnds:
                return new_hwnds[0] if len(new_hwnds) == 1 else None
            if deadline and time.time() > deadline:
                return None
            time.sleep(interval)
        return None

    def record(self):
        if not self.hwnd:
            return
        try:
            data = read_placement(self.hwnd)
            if data and data != self.last_saved:
                save_state(self.key, data)
                self.last_saved = data
        except Exception:
            pass

    def run(self):
        try:
            self.hwnd = self.wait_for_window(FIND_TIMEOUT_SEC, FAST_FIND_INTERVAL_SEC)
            if not self.hwnd:
                self.placed.set()
                return
            if self.restore_state:
                restore_window(self.hwnd, self.restore_state)
            self.placed.set()

            while not self.stop_event.wait(RECORD_INTERVAL_SEC):
                if user32.IsWindow(self.hwnd):
                    self.record()
                    continue
                self.hwnd = self.wait_for_window(None, FIND_INTERVAL_SEC)
        except Exception:
            pass
