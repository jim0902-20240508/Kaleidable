import { t } from '@global/config/locales.js';
import { bindHotkeys, isCapturingHotkey, matchesHotkeyText } from '@global/config/hotkeys.js';
import { isOpen } from '@global/tabs/state.js';
import { ruleGroups } from '../search/batch/profiles.js';
import { currentTarget } from '../search/batch/targets.js';
import { isReplaceWindowOpen, mountReplaceWindow, runGroup, startReplace, toggleReplaceWindow } from '../search/batch/window.js';
import { registerCommands } from '../environment/commands.js';
import { api } from '../environment/api.js';
import { showCopyToast } from '../environment/dom.js';
import { findUrls } from '../environment/url-link.js';

async function openPrivate() {
  const urls = findUrls(currentTarget()?.getText() ?? '');
  if (urls.length === 0) {
    showCopyToast(t('private.no_url'));
    return;
  }
  try {
    await api.openPrivate(urls);
  } catch (error) {
    showCopyToast(t('private.failed', { error: error.message }));
  }
}

const PAGE_COMMANDS = {
  'replace.toggle_window': { icon: 'replaceAll', label: 'replace.toggle_window', run: toggleReplaceWindow },
  'replace.all': { icon: 'replaceAll', label: 'replace.all_text', run: () => startReplace(false) },
  'replace.selection': { icon: 'textSelect', label: 'replace.selection_text', run: () => startReplace(true) },
  'view.toggle_source': { icon: 'code', label: 'source.toggle', run: () => currentTarget()?.toggleSource() },
  'view.open_private': { icon: 'eyeOff', label: 'private.open', run: openPrivate },
};

const isBlocked = () => isOpen.value || isReplaceWindowOpen() || Boolean(document.querySelector('.global-dialog-layer'));

function onGroupHotkey(event) {
  if (event.isComposing || event.defaultPrevented || isCapturingHotkey(event)) return;
  const profile = ruleGroups.list.peek().find(({ hotkey }) => hotkey && matchesHotkeyText(event, hotkey));
  if (!profile) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat && !isBlocked()) runGroup(profile);
}

export function init() {
  mountReplaceWindow();
  registerCommands(PAGE_COMMANDS);
  bindHotkeys(window, Object.fromEntries(Object.entries(PAGE_COMMANDS).map(([command, { run }]) => [command, run])), { isBlocked });
  window.addEventListener('keydown', onGroupHotkey, true);
}
