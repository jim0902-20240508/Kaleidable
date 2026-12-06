import hashlib
import os
import re
import shutil
import subprocess
import sys
import webbrowser

CHROMIUM_NAMES = ('brave', 'chrome', 'edge', 'msedge', 'opera', 'vivaldi')
FALLBACK_BROWSERS = (
    r'%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe',
    r'%ProgramFiles%\Microsoft\Edge\Application\msedge.exe',
    r'%ProgramFiles%\Google\Chrome\Application\chrome.exe',
    r'%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe',
    r'%LocalAppData%\Google\Chrome\Application\chrome.exe',
    r'%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe',
)


MAC_BROWSERS = (
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
)
LINUX_BROWSERS = ('google-chrome', 'chromium', 'chromium-browser', 'brave-browser', 'microsoft-edge')


def fallback_browsers() -> list[str]:
    if sys.platform == 'win32':
        return [os.path.expandvars(path) for path in FALLBACK_BROWSERS]
    if sys.platform == 'darwin':
        return list(MAC_BROWSERS)
    return [path for path in map(shutil.which, LINUX_BROWSERS) if path]


def get_default_browser_command() -> tuple[str | None, str | None]:
    if sys.platform != 'win32':
        return None, None
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice') as key:
            prog_id, _ = winreg.QueryValueEx(key, 'ProgId')
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, rf'{prog_id}\shell\open\command') as cmd_key:
            cmd, _ = winreg.QueryValueEx(cmd_key, '')
        m = re.match(r'^"([^"]+)"', cmd) or re.match(r'^([^\s]+)', cmd)
        return prog_id, (m.group(1) if m else None)
    except Exception:
        return None, None


USER_DATA_DIRS = {
    'chrome': r'%LocalAppData%\Google\Chrome\User Data',
    'msedge': r'%LocalAppData%\Microsoft\Edge\User Data',
    'brave': r'%LocalAppData%\BraveSoftware\Brave-Browser\User Data',
    'vivaldi': r'%LocalAppData%\Vivaldi\User Data',
}


def web_app_id(manifest_id: str) -> str:
    digest = hashlib.sha256(manifest_id.encode('utf-8')).hexdigest()[:32]
    return ''.join(chr(ord('a') + int(char, 16)) for char in digest)


def installed_app_profile(exe_path: str, app_id: str) -> str | None:
    browser = os.path.splitext(os.path.basename(exe_path))[0].lower()
    user_data = USER_DATA_DIRS.get(browser)
    if not user_data:
        return None
    root = os.path.expandvars(user_data)
    if not os.path.isdir(root):
        return None
    for profile in sorted(os.listdir(root)):
        if os.path.isdir(os.path.join(root, profile, 'Web Applications', 'Manifest Resources', app_id)):
            return profile
    return None


def build_app_window_args(exe_path: str, url: str, width: int, height: int, maximize: bool, bounds: list[int] | None = None) -> list[str]:
    app_id = web_app_id(url)
    profile = installed_app_profile(exe_path, app_id)
    target = [f'--profile-directory={profile}', f'--app-id={app_id}'] if profile else [f'--app={url}']
    if bounds:
        left, top, saved_width, saved_height = bounds
        state = ['--start-maximized'] if maximize else []
        return [exe_path, *target, *state, f'--window-position={left},{top}', f'--window-size={saved_width},{saved_height}']
    if maximize:
        return [exe_path, *target, '--start-maximized', '--window-position=0,0']
    return [exe_path, *target, f'--window-size={width},{height}']


def try_popen(args: list[str]) -> bool:
    try:
        subprocess.Popen(args)
        return True
    except Exception:
        return False


def launch_independent_window(url: str, width: int = 380, height: int = 850, maximize: bool = False, bounds: list[int] | None = None):
    _, exe_path = get_default_browser_command()
    if exe_path and os.path.isfile(exe_path):
        name_lower = os.path.basename(exe_path).lower()
        if any(b in name_lower for b in CHROMIUM_NAMES) and try_popen(build_app_window_args(exe_path, url, width, height, maximize, bounds)):
            return
        if 'firefox' in name_lower and try_popen([exe_path, '--new-window', url]):
            return
    for candidate in fallback_browsers():
        if os.path.isfile(candidate) and try_popen(build_app_window_args(candidate, url, width, height, maximize, bounds)):
            return
    webbrowser.open_new(url)
