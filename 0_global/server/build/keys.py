import os
import sys
from contextlib import contextmanager

try:
    import msvcrt
except ImportError:
    msvcrt = None

try:
    import select
    import termios
    import tty
except ImportError:
    termios = None


def is_supported() -> bool:
    return bool(msvcrt or termios)


@contextmanager
def key_input_mode():
    if msvcrt or not sys.stdin.isatty():
        yield
        return
    descriptor = sys.stdin.fileno()
    previous = termios.tcgetattr(descriptor)
    try:
        tty.setcbreak(descriptor)
        yield
    finally:
        termios.tcsetattr(descriptor, termios.TCSADRAIN, previous)


def has_key() -> bool:
    if msvcrt:
        return msvcrt.kbhit()
    return bool(select.select([sys.stdin.fileno()], [], [], 0)[0])


def read_key() -> str:
    if msvcrt:
        return msvcrt.getwch()
    return os.read(sys.stdin.fileno(), 1).decode('latin-1')
