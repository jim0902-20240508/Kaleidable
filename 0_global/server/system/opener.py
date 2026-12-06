import os
import subprocess
import sys
from pathlib import Path


def open_with_default_app(target: Path):
    if os.name == 'nt':
        os.startfile(str(target))
        return
    command = 'open' if sys.platform == 'darwin' else 'xdg-open'
    subprocess.Popen([command, str(target)])
