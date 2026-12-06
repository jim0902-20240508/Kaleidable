import ctypes
import os
from ctypes import wintypes

IS_WINDOWS = os.name == 'nt'
user32 = ctypes.windll.user32 if IS_WINDOWS else None
kernel32 = ctypes.windll.kernel32 if IS_WINDOWS else None

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SYNCHRONIZE = 0x00100000
WAIT_OBJECT_0 = 0
DESKTOP_ALL_ACCESS = 0x01FF
INPUT_MOUSE = 0
MOUSEEVENTF_MOVE = 0x0001
SW_RESTORE = 9
WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM) if IS_WINDOWS else None


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ('dx', wintypes.LONG),
        ('dy', wintypes.LONG),
        ('mouseData', wintypes.DWORD),
        ('dwFlags', wintypes.DWORD),
        ('time', wintypes.DWORD),
        ('dwExtraInfo', ctypes.c_size_t),
    ]


class INPUT(ctypes.Structure):
    class _InputUnion(ctypes.Union):
        _fields_ = [('mi', MOUSEINPUT), ('padding', ctypes.c_byte * 32)]

    _anonymous_ = ('u',)
    _fields_ = [('type', wintypes.DWORD), ('u', _InputUnion)]


def get_process_name(hwnd) -> str:
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return ''
    h_proc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
    if not h_proc:
        return ''
    buf = ctypes.create_unicode_buffer(512)
    size = wintypes.DWORD(512)
    kernel32.QueryFullProcessImageNameW(h_proc, 0, buf, ctypes.byref(size))
    kernel32.CloseHandle(h_proc)
    return os.path.basename(buf.value).lower()


def get_window_title(hwnd) -> str:
    length = user32.GetWindowTextLengthW(hwnd)
    if length <= 0:
        return ''
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value


def find_windows(predicate, first_only: bool = False) -> list[int]:
    found = []

    def enum_cb(hwnd, _):
        if predicate(hwnd):
            found.append(hwnd)
            return not first_only
        return True

    user32.EnumWindows(WNDENUMPROC(enum_cb), 0)
    return found


def find_visible_windows(predicate, first_only: bool = False) -> list[int]:
    return find_windows(lambda hwnd: user32.IsWindowVisible(hwnd) and predicate(hwnd), first_only)


def get_foreground_window() -> int:
    h_desk = user32.OpenDesktopW('default', 0, False, DESKTOP_ALL_ACCESS)
    if h_desk:
        user32.SetThreadDesktop(h_desk)
    try:
        return user32.GetForegroundWindow()
    finally:
        if h_desk:
            user32.CloseDesktop(h_desk)


def send_zero_mouse_move():
    nudge = INPUT(type=INPUT_MOUSE)
    nudge.mi = MOUSEINPUT(0, 0, 0, MOUSEEVENTF_MOVE, 0, 0)
    user32.SendInput(1, ctypes.byref(nudge), ctypes.sizeof(INPUT))


def wait_for_process_exit(pid: int, timeout_sec: float) -> bool:
    if not IS_WINDOWS:
        return True
    h_proc = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
    if not h_proc:
        return True
    try:
        return kernel32.WaitForSingleObject(h_proc, int(timeout_sec * 1000)) == WAIT_OBJECT_0
    finally:
        kernel32.CloseHandle(h_proc)


def bring_window_to_front(hwnd: int):
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    send_zero_mouse_move()
    user32.SetForegroundWindow(hwnd)
