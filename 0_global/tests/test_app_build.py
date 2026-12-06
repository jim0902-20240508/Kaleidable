import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.build import engine
from server.build.compiler import build_esbuild_args, get_build_items
from server.build.config import parse_build_csv

ROWS = 'path,value\napp/root,project\napp/type,app\napp/preview/html,index.html\n'
BUILD_ROWS = 'app/preview/build,a.js→out/a.js\napp/preview/format,esm\napp/preview/external,one;@scope/two\n'


class AppBuildTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root / 'project').mkdir()
        self.events = []

    def start(self, rows, compiled=True, watched=False):
        (self.root / 'build.csv').write_text(rows, encoding='utf-8')
        server = mock.Mock()
        server.start.return_value = 'http://127.0.0.1:1/index.html'
        server.hold_requests.side_effect = lambda: self.events.append('hold')
        server.release_requests.side_effect = lambda: self.events.append('release')

        def compile_item(*args):
            self.events.append('compile')
            if isinstance(compiled, Exception):
                raise compiled
            return compiled

        errors = io.StringIO()
        with contextlib.ExitStack() as stack:
            for name, value in {
                'ProjectInstanceManager': mock.Mock(),
                'LiveReloadServer': mock.Mock(return_value=server),
                'create_window_memory': mock.Mock(return_value=None),
                'open_preview_window': mock.Mock(),
                'clear_screen': mock.Mock(side_effect=lambda: self.events.append('clear')),
                'trigger_hooks': mock.Mock(side_effect=lambda *args: self.events.append('hooks')),
                'compile_item': mock.Mock(side_effect=compile_item),
            }.items():
                stack.enter_context(mock.patch.object(engine, name, value))
            watch = stack.enter_context(mock.patch.object(engine, 'start_esbuild_watch', return_value=(None, None)))
            stack.enter_context(mock.patch.object(engine.tui, 'wait_for_exit_key', lambda *args: self.events.append('running')))
            stack.enter_context(mock.patch.object(engine.time, 'sleep'))
            stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
            stack.enter_context(contextlib.redirect_stderr(errors))
            engine.GlobalBuilderEngine(self.root).start_livereload_server('app')
        self.assertEqual(watch.called, watched)
        return errors.getvalue()

    def test_compiles_after_hooks_while_requests_wait(self):
        self.assertEqual(self.start(ROWS + BUILD_ROWS), '')
        self.assertEqual(self.events, ['hold', 'hooks', 'compile', 'release', 'running'])

    def test_app_without_build_items_is_unchanged(self):
        self.assertEqual(self.start(ROWS), '')
        self.assertEqual(self.events, ['hold', 'hooks', 'release', 'running'])

    def test_preview_keeps_hook_messages_on_screen(self):
        self.assertEqual(self.start(ROWS.replace('app/type,app\n', ''), watched=True), '')
        self.assertIn('hooks', self.events)
        self.assertNotIn('clear', self.events)

    def test_failed_build_shows_error_and_keeps_preview(self):
        for compiled in (False, OSError('disk')):
            with self.subTest(compiled=compiled):
                self.events = []
                self.assertIn('打包失敗', self.start(ROWS + BUILD_ROWS, compiled))
                self.assertEqual(self.events[-2:], ['release', 'running'])


class EsmItemTest(unittest.TestCase):
    def test_external_modules_are_passed_to_esbuild(self):
        item = get_build_items(parse_build_csv(ROWS + BUILD_ROWS)['app']['targets']['preview'])[0]
        args = build_esbuild_args(item, item['external'])
        for expected in ('--format=esm', '--platform=browser', '--external:one', '--external:@scope/two'):
            self.assertIn(expected, args)


if __name__ == '__main__':
    unittest.main()
