import signal
import subprocess
import sys
from pathlib import Path

from .paths import venv_dir, venv_python


def venv_exit_code(script: str) -> int | None:
    python = venv_python()
    if not python.is_file() or Path(sys.prefix).resolve() == venv_dir().resolve():
        return None
    previous = signal.signal(signal.SIGINT, lambda *_: None)
    try:
        return subprocess.call([str(python), script, *sys.argv[1:]])
    finally:
        signal.signal(signal.SIGINT, previous)
