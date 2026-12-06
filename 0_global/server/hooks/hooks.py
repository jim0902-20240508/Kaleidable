import re
import shutil
import subprocess
import sys
from pathlib import Path

from ..build.tui import C_ERROR, C_RESET, C_TEXT


def log_hook(message: str):
    print(f'   {C_TEXT}掛鉤作業：{message}{C_RESET}')


def hook_generate_browser_popup(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    src_popup = project_root / 'src' / 'platform' / 'browser' / 'popup.html'
    if not src_popup.exists():
        return
    dist_popup = project_root / 'dist' / 'browser' / 'popup.html'
    dist_popup.parent.mkdir(parents=True, exist_ok=True)
    content = src_popup.read_text(encoding='utf-8')
    if project_name:
        content = re.sub(r'<title>.*?</title>', f'<title>{project_name}</title>', content, count=1)
    dist_popup.write_text(content, encoding='utf-8')
    log_hook('成功產出 dist/browser/popup.html')
    for old in [project_root / 'dist' / 'browser' / 'options.html', project_root / 'options.html']:
        if old.exists():
            try:
                old.unlink()
            except OSError:
                pass


def hook_compile_config(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    script = Path(__file__).resolve().parent / 'compile-config.mjs'
    proc = subprocess.run(['node', str(script), str(project_root)], capture_output=True, text=True, encoding='utf-8', errors='replace')
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    log_hook(proc.stdout.strip())


def hook_compile_csv(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    script = Path(__file__).resolve().parent / 'compile-csv.mjs'
    proc = subprocess.run(['node', str(script), str(project_root), target_name], capture_output=True, text=True, encoding='utf-8', errors='replace')
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    log_hook(proc.stdout.strip())


def hook_compile_icon_theme(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    script = Path(__file__).resolve().parent / 'compile-icon-theme.mjs'
    proc = subprocess.run(['node', str(script)], capture_output=True, text=True, encoding='utf-8', errors='replace')
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    log_hook(proc.stdout.strip())


def hook_check_readme(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    from .readme import check_readme
    result = check_readme(project_root)
    for warning in result.warnings:
        log_hook(f'README 警告：{warning}')
    if result.blocked:
        raise RuntimeError('README 與程式不一致，' + '；'.join(result.blocked))
    log_hook('README 檢查通過')


def hook_check_consistency(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    from .consistency import check_consistency
    result = check_consistency(project_root)
    for check, messages in result.warnings.items():
        log_hook(f'一致性警告：{check} {len(messages)} 項（python 0_global/server/hooks/consistency.py 看明細）')
    if result.blocked:
        raise RuntimeError('一致性檢查未通過，' + '；'.join(f'{check}：{message}' for check, messages in result.blocked.items() for message in messages))
    log_hook('一致性檢查通過')


def hook_clean_legacy_options(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    if not deploy_dir:
        return
    legacy_options = deploy_dir / 'options.html'
    if legacy_options.exists():
        try:
            legacy_options.unlink()
            log_hook('已清除遺留之 options.html')
        except OSError:
            pass


def hook_ensure_data_json(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    if not deploy_dir:
        return
    data_file = deploy_dir / 'data.json'
    if not data_file.exists():
        data_file.write_text('{}', encoding='utf-8')
        log_hook('已初始化 data.json')


def hook_clean_core_src_junk(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    core_src = project_root / 'modules' / 'core' / 'src'
    if not core_src.exists():
        return
    for pat in ('*.js', '*.d.ts'):
        for f in core_src.rglob(pat):
            f.unlink()
            log_hook(f'清除遺留檔案: {f.name}')


def hook_clean_vscode_core_dir(project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    if not deploy_dir:
        return
    core_dst = deploy_dir / 'core'
    if core_dst.exists():
        try:
            shutil.rmtree(core_dst)
            log_hook('清理舊有 core/ 目錄')
        except Exception:
            pass


HOOK_DISPATCH = {
    'compile_config': hook_compile_config,
    'compile_csv': hook_compile_csv,
    'compile_icon_theme': hook_compile_icon_theme,
    'check_readme': hook_check_readme,
    'check_consistency': hook_check_consistency,
    'generate_browser_popup': hook_generate_browser_popup,
    'clean_legacy_options': hook_clean_legacy_options,
    'ensure_data_json': hook_ensure_data_json,
    'clean_core_src_junk': hook_clean_core_src_junk,
    'clean_vscode_core_dir': hook_clean_vscode_core_dir
}


def trigger_hooks(stage: str, project_root: Path, project_name: str, target_name: str, target_cfg: dict, deploy_dir: Path = None):
    hook_names = target_cfg.get('hooks', {}).get(stage, [])
    if isinstance(hook_names, str):
        hook_names = [hook_names]
    for name in hook_names:
        handler = HOOK_DISPATCH.get(name)
        if not handler:
            print(f'{C_ERROR}掛鉤警告：找不到掛鉤 {name}，已略過{C_RESET}', file=sys.stderr)
            continue
        try:
            handler(project_root, project_name, target_name, target_cfg, deploy_dir)
        except Exception as e:
            print(f'{C_ERROR}掛鉤警告：{stage}:{name} 執行失敗: {e}{C_RESET}', file=sys.stderr)
