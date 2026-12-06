import json
import os
import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import url2pathname

CF_HDROP = 15
GMEM_MOVEABLE = 0x0002
DROP_EFFECT_COPY = 5
DROP_EFFECT_MOVE = 2
DROP_EFFECT_FORMAT = 'Preferred DropEffect'
DROPFILES_HEADER = struct.Struct('<IiiII')
QUERY_FILE_COUNT = 0xFFFFFFFF
OPEN_ATTEMPTS = 20
OPEN_RETRY_SECONDS = 0.02
TOOL_TIMEOUT_SECONDS = 5
GNOME_TYPE = 'x-special/gnome-copied-files'
URI_LIST_TYPE = 'text/uri-list'
MODES = ('copy', 'cut')

MAC_WRITE_SCRIPT = '''
function run(argv) {
  ObjC.import('AppKit');
  const board = $.NSPasteboard.generalPasteboard;
  board.clearContents;
  if (argv.length) board.writeObjects($(argv.map(path => $.NSURL.fileURLWithPath(path))));
}
'''

MAC_READ_SCRIPT = '''
function run() {
  ObjC.import('AppKit');
  const board = $.NSPasteboard.generalPasteboard;
  const options = $({ NSPasteboardURLReadingFileURLsOnlyKey: true });
  const urls = board.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL), options);
  const paths = [];
  if (!urls.isNil()) {
    for (let index = 0; index < urls.count; index++) paths.push(ObjC.unwrap(urls.objectAtIndex(index).path));
  }
  return JSON.stringify(paths);
}
'''


def snapshot(paths: list[str], mode: str = '', supported: bool = True) -> dict:
    return {'supported': supported, 'mode': mode, 'paths': paths}


def drop_files_payload(paths: list[str]) -> bytes:
    names = ''.join(f'{path}\0' for path in paths) + '\0'
    return DROPFILES_HEADER.pack(DROPFILES_HEADER.size, 0, 0, 0, 1) + names.encode('utf-16-le')


class WindowsClipboard:
    def __init__(self):
        import ctypes
        from ctypes import wintypes

        self.ctypes = ctypes
        self.user32 = ctypes.WinDLL('user32', use_last_error=True)
        self.kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
        self.shell32 = ctypes.WinDLL('shell32', use_last_error=True)
        signatures = (
            (self.user32.OpenClipboard, [wintypes.HWND], wintypes.BOOL),
            (self.user32.CloseClipboard, [], wintypes.BOOL),
            (self.user32.EmptyClipboard, [], wintypes.BOOL),
            (self.user32.GetClipboardData, [wintypes.UINT], wintypes.HANDLE),
            (self.user32.SetClipboardData, [wintypes.UINT, wintypes.HANDLE], wintypes.HANDLE),
            (self.user32.RegisterClipboardFormatW, [wintypes.LPCWSTR], wintypes.UINT),
            (self.kernel32.GlobalAlloc, [wintypes.UINT, ctypes.c_size_t], wintypes.HGLOBAL),
            (self.kernel32.GlobalLock, [wintypes.HGLOBAL], wintypes.LPVOID),
            (self.kernel32.GlobalUnlock, [wintypes.HGLOBAL], wintypes.BOOL),
            (self.kernel32.GlobalSize, [wintypes.HGLOBAL], ctypes.c_size_t),
            (self.kernel32.GlobalFree, [wintypes.HGLOBAL], wintypes.HGLOBAL),
            (self.shell32.DragQueryFileW, [wintypes.HANDLE, wintypes.UINT, wintypes.LPWSTR, wintypes.UINT], wintypes.UINT),
        )
        for function, argtypes, restype in signatures:
            function.argtypes = argtypes
            function.restype = restype

    def error(self) -> OSError:
        return self.ctypes.WinError(self.ctypes.get_last_error())

    def session(self, task):
        for _ in range(OPEN_ATTEMPTS):
            if self.user32.OpenClipboard(None):
                break
            time.sleep(OPEN_RETRY_SECONDS)
        else:
            raise self.error()
        try:
            return task()
        finally:
            self.user32.CloseClipboard()

    def put(self, format_id: int, payload: bytes):
        handle = self.kernel32.GlobalAlloc(GMEM_MOVEABLE, len(payload))
        if not handle:
            raise self.error()
        pointer = self.kernel32.GlobalLock(handle)
        self.ctypes.memmove(pointer, payload, len(payload))
        self.kernel32.GlobalUnlock(handle)
        if not self.user32.SetClipboardData(format_id, handle):
            failure = self.error()
            self.kernel32.GlobalFree(handle)
            raise failure

    def drop_effect(self) -> int:
        handle = self.user32.GetClipboardData(self.user32.RegisterClipboardFormatW(DROP_EFFECT_FORMAT))
        if not handle or self.kernel32.GlobalSize(handle) < 4:
            return 0
        pointer = self.kernel32.GlobalLock(handle)
        try:
            return struct.unpack('<I', self.ctypes.string_at(pointer, 4))[0]
        finally:
            self.kernel32.GlobalUnlock(handle)

    def dropped_paths(self) -> list[str]:
        handle = self.user32.GetClipboardData(CF_HDROP)
        if not handle:
            return []
        paths = []
        for index in range(self.shell32.DragQueryFileW(handle, QUERY_FILE_COUNT, None, 0)):
            length = self.shell32.DragQueryFileW(handle, index, None, 0) + 1
            buffer = self.ctypes.create_unicode_buffer(length)
            self.shell32.DragQueryFileW(handle, index, buffer, length)
            paths.append(buffer.value)
        return paths

    def read(self) -> dict:
        def task():
            paths = self.dropped_paths()
            mode = 'cut' if self.drop_effect() & DROP_EFFECT_MOVE else 'copy'
            return snapshot(paths, mode if paths else '')

        return self.session(task)

    def write(self, paths: list[str], mode: str) -> bool:
        def task():
            if not self.user32.EmptyClipboard():
                raise self.error()
            if paths:
                effect = DROP_EFFECT_MOVE if mode == 'cut' else DROP_EFFECT_COPY
                self.put(CF_HDROP, drop_files_payload(paths))
                self.put(self.user32.RegisterClipboardFormatW(DROP_EFFECT_FORMAT), struct.pack('<I', effect))
            return True

        return self.session(task)


def run_tool(command: list[str], data: bytes | None = None, capture: bool = False) -> tuple[int, str]:
    try:
        done = subprocess.run(
            command,
            input=data,
            stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=TOOL_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise OSError(str(error)) from error
    return done.returncode, (done.stdout or b'').decode('utf-8', 'replace')


class MacClipboard:
    def script(self, source: str, arguments: list[str]) -> str:
        code, output = run_tool(['osascript', '-l', 'JavaScript', '-e', source, *arguments], capture=True)
        if code != 0:
            raise OSError(f'osascript exit {code}')
        return output.strip()

    def read(self) -> dict:
        return snapshot(json.loads(self.script(MAC_READ_SCRIPT, []) or '[]'))

    def write(self, paths: list[str], mode: str) -> bool:
        self.script(MAC_WRITE_SCRIPT, paths)
        return True


def parse_file_uris(text: str) -> list[str]:
    paths = []
    for line in text.splitlines():
        parts = urlsplit(line.strip())
        if parts.scheme == 'file':
            paths.append(url2pathname(parts.path))
    return paths


def format_file_uris(paths: list[str], mode: str, kind: str) -> str:
    uris = [Path(path).as_uri() for path in paths]
    if kind == GNOME_TYPE:
        return '\n'.join([mode, *uris])
    return ''.join(f'{uri}\r\n' for uri in uris)


class LinuxClipboard:
    def __init__(self, wayland: bool, kde: bool):
        self.wayland = wayland
        self.write_type = URI_LIST_TYPE if kde else GNOME_TYPE

    def output(self, kind: str) -> str:
        command = ['wl-paste', '--no-newline', '--type', kind] if self.wayland else ['xclip', '-selection', 'clipboard', '-o', '-t', kind]
        code, text = run_tool(command, capture=True)
        return text if code == 0 else ''

    def read(self) -> dict:
        text = self.output(GNOME_TYPE)
        paths = parse_file_uris(text)
        if paths:
            mode = text.split('\n', 1)[0].strip()
            return snapshot(paths, mode if mode in MODES else '')
        return snapshot(parse_file_uris(self.output(URI_LIST_TYPE)))

    def write(self, paths: list[str], mode: str) -> bool:
        if self.wayland:
            command = ['wl-copy', '--type', self.write_type] if paths else ['wl-copy', '--clear']
        else:
            command = ['xclip', '-selection', 'clipboard', '-t', self.write_type]
        code, _ = run_tool(command, format_file_uris(paths, mode, self.write_type).encode('utf-8') if paths else b'')
        if code != 0:
            raise OSError(f'{command[0]} exit {code}')
        return True


def linux_clipboard() -> LinuxClipboard | None:
    kde = 'KDE' in os.environ.get('XDG_CURRENT_DESKTOP', '').upper()
    if os.environ.get('WAYLAND_DISPLAY') and shutil.which('wl-copy') and shutil.which('wl-paste'):
        return LinuxClipboard(True, kde)
    if os.environ.get('DISPLAY') and shutil.which('xclip'):
        return LinuxClipboard(False, kde)
    return None


def system_clipboard():
    if os.name == 'nt':
        return WindowsClipboard()
    if sys.platform == 'darwin':
        return MacClipboard()
    return linux_clipboard()


def read_files() -> dict:
    clipboard = system_clipboard()
    return clipboard.read() if clipboard else snapshot([], supported=False)


def write_files(paths: list[str], mode: str) -> bool:
    clipboard = system_clipboard()
    return clipboard.write(paths, mode) if clipboard else False
