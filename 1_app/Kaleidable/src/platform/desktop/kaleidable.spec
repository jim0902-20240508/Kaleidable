import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

stage = Path(os.environ['KALEIDABLE_STAGE'])
extensions = os.environ.get('KALEIDABLE_EXTENSIONS', '').split(';')
project_root = Path(SPECPATH).parents[2]
global_root = stage / '0_global'
server_packages = ['config', 'document', 'schema', 'convert', 'table_formats', 'tree_formats']
hidden = [
    *collect_submodules('server.desktop'),
    *collect_submodules('server.files'),
    *collect_submodules('server.headings'),
    *collect_submodules('server.sources'),
    *collect_submodules('server.system'),
    *collect_submodules('server.preview'),
    *collect_submodules('server.build'),
    *collect_submodules('server.hooks'),
    *[module for name in server_packages for module in collect_submodules(name)],
    'app', 'uvicorn', 'starlette.testclient', 'multipart',
    *collect_submodules('fastapi'), *collect_submodules('pydantic'), *collect_submodules('httpx'),
    'yaml', 'ruamel.yaml', 'tomlkit', 'send2trash',
]
datas = [
    (str(stage / 'kaleidable'), 'kaleidable'),
    (str(global_root), '0_global'),
    (str(stage / 'dev_modules'), 'dev_modules'),
]

analysis = Analysis(
    [str(project_root / 'src' / 'platform' / 'desktop' / 'main.py')],
    pathex=[str(global_root), str(stage / 'kaleidable' / 'server')],
    datas=datas,
    hiddenimports=hidden,
)
archive = PYZ(analysis.pure)
executable = EXE(archive, analysis.scripts, [], exclude_binaries=True, name='Kaleidable', console=False, argv_emulation=sys.platform == 'darwin', icon=os.environ.get('KALEIDABLE_ICON') or None)
bundle = COLLECT(executable, analysis.binaries, analysis.datas, name='Kaleidable')

if sys.platform == 'darwin':
    document_types = [{
        'CFBundleTypeName': 'Kaleidable document',
        'CFBundleTypeExtensions': [extension for extension in extensions if extension],
        'CFBundleTypeRole': 'Editor',
        'LSHandlerRank': 'Alternate',
    }]
    app = BUNDLE(bundle, name='Kaleidable.app', bundle_identifier='app.kaleidable', info_plist={'CFBundleDocumentTypes': document_types, 'NSHighResolutionCapable': True})
