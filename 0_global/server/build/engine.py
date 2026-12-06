import os
import re
import shutil
import sys
import time
import traceback
from pathlib import Path

from . import tui
from ..preview.browser import get_default_browser_command, launch_independent_window
from .compiler import clean_build_artifacts, compile_item, get_build_items, start_esbuild_watch
from .tui import C_CYAN, C_ERROR, C_GREEN, C_PROJ, C_RESET, C_TEXT, C_TITLE, clear_screen
from ..hooks.hooks import trigger_hooks
from .instance import ProjectInstanceManager
from ..preview.server import LiveReloadServer
from ..preview.window_memory import WindowMemory
from .config import BuildConfigError, parse_build_csv
from ..system.paths import inject_build_environment

DEFAULT_WINDOW_WIDTH = 380
DEFAULT_WINDOW_HEIGHT = 850
TEXT_TEMPLATE_SUFFIXES = ('.json', '.yaml', '.yml', '.txt')
PREVIEW_HTML_CANDIDATES = ['src/preview/index.html', 'src/preview-index.html', 'preview.html', 'src/preview.html', 'index.html']


def apply_suffix(text: str, suffix: str, suffix_title: str) -> str:
    return text.replace('{suffix}', suffix).replace('{suffix_title}', suffix_title)


def copy_directory(source: Path, target: Path):
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(source, target)


def copy_deploy_item(project_root: Path, deploy_dir: Path, item: dict, cur_suffix: str, cur_suffix_title: str) -> bool:
    from_file = item.get('from')
    to_file = item.get('to')
    if not from_file or not to_file:
        return True

    src_path = project_root / from_file
    dest_path = deploy_dir / apply_suffix(to_file, cur_suffix, cur_suffix_title)
    dest_path.parent.mkdir(parents=True, exist_ok=True)

    if not src_path.exists():
        print(f'   {C_ERROR}錯誤：來源檔案不存在 {from_file}{C_RESET}', file=sys.stderr)
        return False

    if src_path.is_dir():
        copy_directory(src_path, dest_path)
        print(f'   {C_TEXT}目錄複製成功：{from_file}→{dest_path.name}/{C_RESET}')
        return True

    if src_path.suffix.lower() in TEXT_TEMPLATE_SUFFIXES:
        try:
            content = src_path.read_text(encoding='utf-8')
            dest_path.write_text(apply_suffix(content, cur_suffix, cur_suffix_title), encoding='utf-8')
            print(f'   {C_TEXT}寫入成功：{from_file}→{dest_path.name}{C_RESET}')
            return True
        except Exception:
            pass

    shutil.copy2(src_path, dest_path)
    print(f'   {C_TEXT}複製成功：{from_file}→{dest_path.name}{C_RESET}')
    return True


def resolve_preview_html(preview_cfg: dict, serve_root: Path) -> str:
    candidates = ([preview_cfg['html']] if preview_cfg.get('html') else []) + PREVIEW_HTML_CANDIDATES
    for rel in candidates:
        p = serve_root / rel
        if p.exists():
            return p.relative_to(serve_root).as_posix()
    return ''


def window_options(window_cfg: dict) -> dict:
    return {
        'width': int(window_cfg.get('width', DEFAULT_WINDOW_WIDTH)),
        'height': int(window_cfg.get('height', DEFAULT_WINDOW_HEIGHT)),
        'maximize': bool(window_cfg.get('maximize', False)),
    }


def create_window_memory(project_key: str, html_file: Path, window_cfg: dict, url: str) -> WindowMemory | None:
    if not window_cfg.get('remember', True) or not html_file.is_file():
        return None
    m = re.search(r'<title>(.*?)</title>', html_file.read_text(encoding='utf-8', errors='replace'), re.IGNORECASE | re.DOTALL)
    _, exe_path = get_default_browser_command()
    if not m or not exe_path:
        return None
    memory = WindowMemory(project_key, m.group(1).strip(), os.path.basename(exe_path), url, **window_options(window_cfg))
    memory.snapshot_existing_windows()
    return memory


def open_preview_window(url: str, window_cfg: dict, memory: WindowMemory | None):
    options = window_options(window_cfg)
    launch_window = memory.launch_window() if memory else None
    if launch_window:
        options.update(launch_window)
    if memory:
        memory.start()
    launch_independent_window(url, **options)


class GlobalBuilderEngine:
    def __init__(self, global_dir: Path | str = None):
        self.global_dir = Path(global_dir).resolve() if global_dir else Path(__file__).resolve().parents[2]
        self.config_path = self.global_dir / 'build.csv'
        self.current_mode = 'dev'
        self.preview_active = False
        self.auto_reload = True
        self.projects = {}
        self.reload_build_config()

    def reload_build_config(self):
        if not self.config_path.exists():
            print(f'{C_ERROR}錯誤：找不到設定檔 {self.config_path}{C_RESET}', file=sys.stderr)
            sys.exit(1)
        try:
            self.projects = parse_build_csv(self.config_path.read_text(encoding='utf-8'))
        except BuildConfigError as e:
            print(f'{C_ERROR}錯誤：{e}{C_RESET}', file=sys.stderr)
            sys.exit(1)

    def is_dev_mode(self) -> bool:
        return self.current_mode == 'dev'

    def get_mode_label(self) -> str:
        return '開發版' if self.is_dev_mode() else '正式版'

    def toggle_mode(self):
        self.current_mode = '' if self.is_dev_mode() else 'dev'

    def toggle_preview(self):
        self.preview_active = not self.preview_active

    def is_app_project(self, project_key: str) -> bool:
        if project_key == 'global':
            return True
        cfg = self.projects.get(project_key, {})
        if cfg.get('type') == 'app':
            return True
        raw_root = str(cfg.get('root', ''))
        return '1_app' in raw_root or raw_root.startswith('app')

    def get_project_root(self, project_key: str, project_cfg: dict) -> Path:
        raw_root = project_cfg.get('root')
        if not raw_root:
            return (self.global_dir.parent / '2_lib' / project_key).resolve()
        p = Path(raw_root)
        return p if p.is_absolute() else (self.global_dir / p).resolve()

    def available_projects(self) -> list[str]:
        return [key for key, cfg in self.projects.items() if self.get_project_root(key, cfg).is_dir()]

    def build_target(self, project_root: Path, project_name: str, target_name: str, target_cfg: dict) -> bool:
        trigger_hooks('before_build', project_root, project_name, target_name, target_cfg)
        clean_build_artifacts(project_root, target_cfg)
        if target_cfg.get('clean_dirs') or target_cfg.get('clean_files'):
            trigger_hooks('after_clean', project_root, project_name, target_name, target_cfg)
            return True

        build_items = get_build_items(target_cfg)
        if not build_items:
            return True
        for item in build_items:
            if not compile_item(project_root, self.global_dir, item, target_name):
                return False

        trigger_hooks('after_build', project_root, project_name, target_name, target_cfg)
        return True

    def build_app_items(self, project_root: Path, target_cfg: dict) -> bool:
        try:
            return all([compile_item(project_root, self.global_dir, item, 'preview', True) for item in get_build_items(target_cfg)])
        except OSError as e:
            print(f'{C_ERROR}編譯失敗：{e}{C_RESET}', file=sys.stderr)
            return False

    def copy_target(self, project_root: Path, project_name: str, target_name: str, target_cfg: dict) -> bool:
        deploy_cfg = target_cfg.get('deploy')
        if not deploy_cfg:
            return True

        raw_dest = deploy_cfg.get('deploy_to')
        if self.is_dev_mode() and deploy_cfg.get('deploy_to_dev'):
            raw_dest = deploy_cfg.get('deploy_to_dev')
        if not raw_dest:
            return True

        mode_suffix = '-dev' if self.is_dev_mode() else ''
        mode_suffix_title = ' Dev' if self.is_dev_mode() else ''
        dest_formatted = apply_suffix(raw_dest, mode_suffix, mode_suffix_title)
        deploy_dir = Path(os.path.expandvars(os.path.expanduser(dest_formatted))).resolve()
        print(f'{C_TEXT}正在部署至目的地: {deploy_dir}{C_RESET}')
        deploy_dir.mkdir(parents=True, exist_ok=True)

        trigger_hooks('before_deploy', project_root, project_name, target_name, target_cfg, deploy_dir)

        is_cur_dev = '-dev' in deploy_dir.name.lower()
        cur_suffix = '-dev' if is_cur_dev else ''
        cur_suffix_title = ' Dev' if is_cur_dev else ''

        copy_ok = all(copy_deploy_item(project_root, deploy_dir, item, cur_suffix, cur_suffix_title) for item in deploy_cfg.get('copy', []))
        if not copy_ok:
            print(f'{C_PROJ}{target_name}{C_RESET} {C_ERROR}部署失敗：找不到必要設定檔{C_RESET}', file=sys.stderr)
            return False

        trigger_hooks('after_deploy', project_root, project_name, target_name, target_cfg, deploy_dir)
        print(f'{C_PROJ}{target_name}{C_RESET} {C_TEXT}部署完成{C_RESET}')
        return True

    def abort_preview(self, instance_mgr: ProjectInstanceManager, project_key: str, message: str):
        instance_mgr.release_instance(project_key)
        print(f'{C_ERROR}{message}{C_RESET}', file=sys.stderr)
        tui.press_any_key()

    def start_livereload_server(self, project_key: str):
        instance_mgr = ProjectInstanceManager()
        instance_mgr.acquire_single_instance(project_key)

        project_cfg = self.projects.get(project_key, {})
        project_root = self.get_project_root(project_key, project_cfg)
        preview_cfg = project_cfg.get('targets', {}).get('preview', {})
        is_app = self.is_app_project(project_key)
        if not preview_cfg and not is_app:
            self.abort_preview(instance_mgr, project_key, f'錯誤：專案 {project_key} 中未定義 preview 目標')
            return

        print(f'\n {C_TITLE}▌啟動預覽熱載入：{C_RESET}{C_PROJ}{project_key}{C_RESET}')
        watch_proc = None
        out_file = None
        if not is_app:
            if not self.build_target(project_root, project_key, 'preview', preview_cfg):
                self.abort_preview(instance_mgr, project_key, '初始建置失敗，無法啟動預覽熱載入')
                return
            watch_proc, out_file = start_esbuild_watch(project_root, self.global_dir, preview_cfg, 'preview')

        serve_dir = preview_cfg.get('serve_dir')
        serve_root = (project_root / serve_dir).resolve() if serve_dir else project_root
        preview_rel_url = resolve_preview_html(preview_cfg, serve_root)

        fixed_port = int(preview_cfg['port']) if preview_cfg.get('port') else None
        server = LiveReloadServer(project_root, preview_rel_url, out_file=out_file, watch_src=is_app, global_dir=self.global_dir, serve_root=serve_root, fixed_port=fixed_port)
        if is_app:
            server.hold_requests()
        preview_url = server.start()
        if not preview_url:
            if watch_proc:
                watch_proc.terminate()
            reason = f'連接埠 {fixed_port} 已被佔用' if fixed_port else '連接埠皆已被佔用'
            self.abort_preview(instance_mgr, project_key, f'無法啟動 HTTP 伺服器：{reason}')
            return

        window_cfg = preview_cfg.get('window', {})
        window_memory = create_window_memory(project_key, serve_root / preview_rel_url, window_cfg, preview_url)
        open_preview_window(preview_url, window_cfg, window_memory)
        if window_memory:
            window_memory.wait_until_placed()
        server.preload_api()
        bundled = True
        if is_app:
            try:
                trigger_hooks('before_build', project_root, project_key, 'preview', preview_cfg)
                bundled = self.build_app_items(project_root, preview_cfg)
            finally:
                server.release_requests()
        if not bundled:
            print(f'{C_ERROR}打包失敗，使用打包檔的功能可能無法使用或仍是舊版{C_RESET}', file=sys.stderr)
        print(f'{C_TITLE}▌專案「{C_PROJ}{project_key}{C_RESET}{C_TITLE}」預覽熱載入伺服器已啟動{C_RESET}')
        print(f'  預覽網址：{C_CYAN}{preview_url}{C_RESET}')
        server.set_auto_reload(self.auto_reload)
        self.print_reload_state()
        print(f'  操作提示：按 {C_CYAN}H{C_RESET} 開關自動重新整理 ｜ {C_CYAN}R{C_RESET} 立即重新整理 ｜ {C_CYAN}Q{C_RESET}、{C_CYAN}Esc{C_RESET} 或 {C_CYAN}Ctrl+C{C_RESET} 停止預覽並返回專案選單\n')

        def toggle_reload():
            self.auto_reload = not self.auto_reload
            server.set_auto_reload(self.auto_reload)
            self.print_reload_state()

        tui.wait_for_exit_key({'h': toggle_reload, 'r': server.reload_now})

        if watch_proc:
            try:
                watch_proc.terminate()
                watch_proc.kill()
            except Exception:
                pass
        server.stop()
        if window_memory:
            window_memory.stop()
        instance_mgr.release_instance(project_key)
        print(f'\n{C_TEXT}伺服器已停止。{C_RESET}')
        time.sleep(0.5)

    def print_reload_state(self):
        if self.auto_reload:
            print(f'  運作狀態：{C_GREEN}監控中（檔案儲存即自動編譯並重新整理網頁）{C_RESET}')
        else:
            print(f'  運作狀態：{C_CYAN}自動重新整理已暫停（變更先記下，按 H 恢復或 R 立即重新整理）{C_RESET}')

    def handle_toggle_action(self, action: str) -> bool:
        if action == 'MODE':
            self.toggle_mode()
            return True
        if action == 'PREVIEW':
            self.toggle_preview()
            return True
        return False

    def run_targets_menu(self, project_key: str) -> bool:
        while True:
            self.reload_build_config()
            targets = self.projects.get(project_key, {}).get('targets', {})
            target_options = [('all', f'{C_CYAN}all{C_RESET}')] + [(t, t) for t in targets.keys()]

            sel_target = tui.select_menu(
                f'{C_TITLE}▌專案「{C_PROJ}{project_key} {self.get_mode_label()}{C_RESET}{C_TITLE}」的目標平台選單{C_RESET}',
                options=target_options,
                allow_back=True
            )

            if not sel_target or sel_target == 'BACK':
                return True
            if sel_target == 'EXIT':
                return False
            if self.handle_toggle_action(sel_target):
                continue

            clear_screen()
            self.execute_target(project_key, sel_target)
            tui.press_any_key()

    def build_project_label(self, project_key: str) -> str:
        if self.is_app_project(project_key):
            return f'{project_key} {C_CYAN}app{C_RESET}'
        preview_tag = f' {C_CYAN}preview{C_RESET}' if self.preview_active else ''
        return f'{project_key} {self.get_mode_label()}{preview_tag}'

    def run_main_menu(self):
        while True:
            self.reload_build_config()
            if not self.projects:
                print(f'{C_ERROR}錯誤：build.csv 中尚未定義任何專案{C_RESET}', file=sys.stderr)
                return

            proj_options = [(k, self.build_project_label(k)) for k in self.available_projects()]
            sel_proj = tui.select_menu(f'{C_TITLE} ▌專案選單{C_RESET}', options=proj_options)

            if not sel_proj or sel_proj == 'EXIT':
                print(f'\n{C_TEXT}作業已結束。{C_RESET}')
                return
            if self.handle_toggle_action(sel_proj):
                continue
            if self.is_app_project(sel_proj) or self.preview_active:
                clear_screen()
                self.start_livereload_server(sel_proj)
                continue
            if not self.run_targets_menu(sel_proj):
                print(f'\n{C_TEXT}作業已結束。{C_RESET}')
                return

    def execute_target(self, project_key: str, target_name: str) -> bool:
        project_cfg = self.projects.get(project_key)
        if not project_cfg:
            print(f'{C_ERROR}錯誤：找不到專案設定 {project_key}{C_RESET}', file=sys.stderr)
            return False

        project_root = self.get_project_root(project_key, project_cfg)
        targets = project_cfg.get('targets', {})

        if target_name == 'all':
            for t_name in targets.keys():
                if t_name != 'clean' and not self.execute_target(project_key, t_name):
                    return False
            print(f'\n{C_PROJ}{project_key} {self.get_mode_label()}{C_RESET} {C_TEXT}全部目標執行完成{C_RESET}')
            return True

        target_cfg = targets.get(target_name)
        if not target_cfg:
            print(f'{C_ERROR}錯誤：專案 {project_key} 中未定義目標 {target_name}{C_RESET}', file=sys.stderr)
            return False

        for dep in target_cfg.get('depends', []):
            if not self.execute_target(project_key, dep):
                return False

        print(f'\n {C_TITLE}▌執行目標：{C_RESET}{C_PROJ}{target_name}{C_RESET}')
        if not self.build_target(project_root, project_key, target_name, target_cfg):
            return False
        return self.copy_target(project_root, project_key, target_name, target_cfg)

    def apply_cli_flags(self, args: list[str]) -> list[str]:
        if '--preview' in args:
            self.preview_active = True
        if '--no-hotload' in args:
            self.auto_reload = False
        if '--dev' in args:
            self.current_mode = 'dev'
        elif '--prod' in args or '--release' in args:
            self.current_mode = ''
        return [a for a in args if a not in ('--preview', '--no-hotload', '--dev', '--prod', '--release')]

    def find_project(self, proj_arg: str) -> str | None:
        return next((k for k in self.projects if k.lower() == proj_arg), None)

    def run(self, argv: list[str] = None):
        args = self.apply_cli_flags(list(sys.argv[1:] if argv is None else argv))
        if not args:
            self.run_main_menu()
            return

        proj_arg = args[0].strip().lower()
        available = ', '.join(self.projects.keys())
        if proj_arg in ('-h', '--help'):
            print(f'{C_TITLE}用法: python build.py [專案名稱] [平台/目標] [--dev|--prod] [--preview] [--no-hotload]{C_RESET}')
            print(f'{C_TEXT}可用專案: {available}{C_RESET}')
            return

        matched_proj = self.find_project(proj_arg)
        if not matched_proj:
            print(f'{C_ERROR}錯誤：未知專案 {proj_arg}{C_RESET}', file=sys.stderr)
            print(f'{C_TEXT}可用專案: {available}{C_RESET}', file=sys.stderr)
            sys.exit(1)

        has_explicit_target = len(args) > 1
        target_arg = args[1].strip().lower() if has_explicit_target else ('preview' if self.preview_active else 'all')
        if self.preview_active or target_arg == 'hotload' or (self.is_app_project(matched_proj) and not has_explicit_target):
            self.start_livereload_server(matched_proj)
            return

        self.execute_target(matched_proj, target_arg)
        print(f'\n{C_PROJ}{matched_proj} {self.get_mode_label()}{C_RESET} {C_TEXT}作業執行完畢{C_RESET}')


def main():
    inject_build_environment()
    try:
        GlobalBuilderEngine().run()
    except Exception as e:
        print(f'\n{C_ERROR}未處理例外錯誤：{e}{C_RESET}', file=sys.stderr)
        traceback.print_exc()
        if sys.stdin.isatty():
            try:
                input(f'\n{C_TEXT}按 Enter 鍵結束...{C_RESET}')
            except (EOFError, KeyboardInterrupt):
                pass
        sys.exit(1)
