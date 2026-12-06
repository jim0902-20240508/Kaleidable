import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server.build import engine
from server.preview import window_memory
from server.preview.window_memory import WindowMemory, default_state, inset, launch_bounds, normalize_state, pending_title

URL = 'http://127.0.0.1:8811/index.html'


class StateTest(unittest.TestCase):
    def test_new_state_keeps_normal_rect(self):
        state = {'normal': [2100, 100, 3100, 800], 'maximized': True}
        self.assertEqual(normalize_state(state), state)

    def test_legacy_normal_state_uses_rect(self):
        self.assertEqual(normalize_state({'rect': [0, 0, 400, 800], 'maximized': False}), {'normal': [0, 0, 400, 800], 'maximized': False})

    def test_legacy_maximized_state_is_inset(self):
        state = normalize_state({'rect': [1912, -8, 3848, 1040], 'maximized': True})
        self.assertTrue(state['maximized'])
        self.assertEqual(state['normal'], inset([1912, -8, 3848, 1040]))
        self.assertGreater(state['normal'][0], 1912)
        self.assertLess(state['normal'][2], 3848)

    def test_broken_state_is_ignored(self):
        for data in (None, [], {}, {'normal': [1, 2, 3]}, {'normal': [10, 10, 5, 20]}, {'rect': ['a', 0, 1, 1]}):
            self.assertIsNone(normalize_state(data))

    def test_launch_bounds_follow_screen_scale(self):
        self.assertEqual(launch_bounds([1500, 150, 3000, 1050], 1.5), [1000, 100, 1000, 600])

    def test_pending_title_has_no_port(self):
        self.assertEqual(pending_title(URL), '127.0.0.1_/index.html')


class RestoreStateTest(unittest.TestCase):
    def memory(self, saved, on_screen=True, maximize=True):
        with mock.patch.object(window_memory, 'load_all_states', return_value={'app': saved} if saved else {}):
            memory = WindowMemory('app', 'App', 'Brave.exe', URL, 380, 850, maximize)
        with mock.patch.object(window_memory, 'IS_WINDOWS', True), \
                mock.patch.object(window_memory, 'enable_dpi_awareness'), \
                mock.patch.object(window_memory, 'find_windows', return_value=[]), \
                mock.patch.object(window_memory, 'is_rect_on_screen', return_value=on_screen), \
                mock.patch.object(window_memory, 'monitor_of', return_value=1), \
                mock.patch.object(window_memory, 'monitor_bounds', return_value=[0, 0, 1920, 1080]):
            memory.snapshot_existing_windows()
        return memory

    def test_saved_window_comes_first(self):
        saved = {'normal': [2100, 100, 3100, 800], 'maximized': False}
        self.assertEqual(self.memory(saved).restore_state, saved)

    def test_config_is_used_without_record_or_screen(self):
        expected = {'normal': inset([0, 0, 1920, 1080]), 'maximized': True}
        self.assertEqual(self.memory(None).restore_state, expected)
        self.assertEqual(self.memory({'normal': [9100, 0, 9900, 800], 'maximized': False}, on_screen=False).restore_state, expected)
        self.assertEqual(self.memory(None, maximize=False).restore_state, {'normal': [10, 10, 390, 860], 'maximized': False})

    def test_launch_window_without_snapshot(self):
        with mock.patch.object(window_memory, 'load_all_states', return_value={}):
            self.assertIsNone(WindowMemory('app', 'App', 'brave.exe', URL, 380, 850, False).launch_window())

    def test_default_state_without_screen_info(self):
        with mock.patch.object(window_memory, 'monitor_of', return_value=0), mock.patch.object(window_memory, 'monitor_bounds', return_value=None):
            self.assertEqual(default_state(400, 300, True), {'normal': [10, 10, 410, 310], 'maximized': True})


class FindWindowTest(unittest.TestCase):
    def setUp(self):
        with mock.patch.object(window_memory, 'load_all_states', return_value={}):
            self.memory = WindowMemory('app', 'App', 'Brave.exe', URL, 380, 850, False)
        self.titles = {1: 'App', 2: '127.0.0.1_/index.html', 3: 'App - Brave', 4: 'App', 5: 'App'}
        self.processes = {5: 'other.exe'}
        self.memory.stale_hwnds = {4}
        for name, values, default in (('get_window_title', self.titles, ''), ('get_process_name', self.processes, 'brave.exe')):
            patcher = mock.patch.object(window_memory, name, side_effect=lambda hwnd, values=values, default=default: values.get(hwnd, default))
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_only_new_exact_titles_of_the_browser_match(self):
        self.assertEqual([hwnd for hwnd in self.titles if self.memory.matches(hwnd)], [1, 2])

    def test_firefox_title_may_have_suffix(self):
        self.memory.exe_name = 'firefox.exe'
        self.processes.update({hwnd: 'firefox.exe' for hwnd in self.titles})
        self.assertTrue(self.memory.matches(3))

    def test_ambiguous_windows_are_not_moved(self):
        with mock.patch.object(window_memory, 'find_windows', return_value=[1, 2]):
            self.assertIsNone(self.memory.wait_for_window(1, 0))
        with mock.patch.object(window_memory, 'find_windows', return_value=[1]):
            self.assertEqual(self.memory.wait_for_window(1, 0), 1)


@unittest.skipUnless(os.name == 'nt', 'Windows only')
class RestoreWindowTest(unittest.TestCase):
    STATE = {'normal': [2100, 100, 3100, 800], 'maximized': False}

    def test_placement_is_applied_again_when_parking_is_still_running(self):
        thread = mock.Mock()
        thread.is_alive.return_value = True
        order = mock.Mock()
        with mock.patch.object(window_memory, 'monitor_of', return_value=1), \
                mock.patch.object(window_memory, 'monitor_bounds', return_value=[1920, 0, 3840, 1080]), \
                mock.patch.object(window_memory, 'park_until_visible', return_value=[thread]), \
                mock.patch.object(window_memory, 'join_all', order.join), \
                mock.patch.object(window_memory, 'apply_placement', order.place):
            window_memory.restore_window(7, self.STATE)
        self.assertEqual([call[0] for call in order.method_calls], ['join', 'place', 'join', 'place'])

    def test_placement_is_applied_even_when_waiting_fails(self):
        with mock.patch.object(window_memory, 'monitor_of', return_value=1), \
                mock.patch.object(window_memory, 'monitor_bounds', return_value=[1920, 0, 3840, 1080]), \
                mock.patch.object(window_memory, 'park_until_visible', return_value=[]), \
                mock.patch.object(window_memory, 'join_all', side_effect=RuntimeError), \
                mock.patch.object(window_memory, 'apply_placement') as place:
            with self.assertRaises(RuntimeError):
                window_memory.restore_window(7, self.STATE)
        place.assert_called_once_with(7, self.STATE)

    def test_visible_window_is_not_parked(self):
        with mock.patch.object(window_memory, 'user32') as user32:
            user32.IsWindowVisible.return_value = True
            self.assertEqual(window_memory.park_until_visible(7, [0, 0, 1920, 1080]), [])
            user32.SetWindowPos.assert_not_called()


class OpenPreviewWindowTest(unittest.TestCase):
    def test_watching_starts_before_the_browser(self):
        order = mock.Mock()
        order.launch_window.return_value = {'bounds': [1, 2, 3, 4], 'maximize': False}
        with mock.patch.object(engine, 'launch_independent_window', order.launch):
            engine.open_preview_window(URL, {'maximize': True}, order)
        self.assertEqual([call[0] for call in order.method_calls], ['launch_window', 'start', 'launch'])
        order.launch.assert_called_once_with(URL, width=380, height=850, maximize=False, bounds=[1, 2, 3, 4])

    def test_config_is_used_without_memory(self):
        with mock.patch.object(engine, 'launch_independent_window') as launch:
            engine.open_preview_window(URL, {'maximize': True, 'width': '500'}, None)
        launch.assert_called_once_with(URL, width=500, height=850, maximize=True)


if __name__ == '__main__':
    unittest.main()
