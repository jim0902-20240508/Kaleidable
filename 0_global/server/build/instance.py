import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from ..preview.win32 import wait_for_process_exit

EXIT_TIMEOUT_SEC = 3


class ProjectInstanceManager:
    def __init__(self):
        self.lock_dir = Path(tempfile.gettempdir()) / 'dev_project_instances'
        try:
            self.lock_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            pass

    def lock_file(self, project_key: str) -> Path:
        return self.lock_dir / f'{project_key}.json'

    def acquire_single_instance(self, project_key: str):
        lock_file = self.lock_file(project_key)
        if lock_file.exists():
            try:
                old_pid = json.loads(lock_file.read_text(encoding='utf-8')).get('pid')
                if old_pid and old_pid != os.getpid():
                    terminate_process_tree(old_pid)
                    wait_for_process_exit(old_pid, EXIT_TIMEOUT_SEC)
            except Exception:
                pass
        payload = {"project_key": project_key, "pid": os.getpid(), "time": time.time()}
        try:
            lock_file.write_text(json.dumps(payload), encoding='utf-8')
        except Exception:
            pass

    def release_instance(self, project_key: str):
        lock_file = self.lock_file(project_key)
        try:
            if lock_file.exists() and json.loads(lock_file.read_text(encoding='utf-8')).get('pid') == os.getpid():
                lock_file.unlink()
        except Exception:
            pass


def terminate_process_tree(pid: int):
    if sys.platform == 'win32':
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return
    import signal
    os.kill(pid, signal.SIGKILL)
