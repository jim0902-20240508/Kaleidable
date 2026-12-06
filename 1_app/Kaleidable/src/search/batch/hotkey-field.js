import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { clipboardAction, displayHotkey, hotkeys, isMac, matchedHotkey, matchesHotkeyText } from '@global/config/hotkeys.js';
import { showCopyToast } from '../../environment/dom.js';

const PASS_KEYS = ['Tab', 'Escape'];
const CLEAR_KEYS = ['Delete', 'Backspace'];
const MODIFIER_KEYS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'];
const SEPARATOR_KEYS = [' ', '+', '/'];
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;

function keyName(event) {
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3);
  if (/^Digit[0-9]$/.test(event.code)) return event.code.slice(5);
  if (event.code === 'Backquote') return '`';
  return SEPARATOR_KEYS.includes(event.key) ? '' : event.key;
}

function hotkeyOf(event) {
  const key = keyName(event);
  if (!key || !(event.ctrlKey || event.altKey || event.metaKey || FUNCTION_KEY.test(key))) return '';
  const control = event.ctrlKey && (isMac() ? 'Ctrl' : 'Mod');
  const meta = event.metaKey && (isMac() ? 'Mod' : 'Meta');
  const modifiers = [control, event.altKey && 'Alt', event.shiftKey && 'Shift', meta];
  return [...modifiers.filter(Boolean), key].join('+');
}

function ownerOf(event, profile, profiles) {
  return matchedHotkey(event, Object.keys(hotkeys.peek()))
    ?? profiles.find(other => other.id !== profile.id && matchesHotkeyText(event, other.hotkey))?.id
    ?? null;
}

export function HotkeyField({ profile, profiles, disabled, onChange }) {
  const onKeyDown = (event) => {
    if (PASS_KEYS.includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.isComposing || event.repeat || MODIFIER_KEYS.includes(event.key)) return;
    const isBare = !event.ctrlKey && !event.altKey && !event.metaKey;
    if (isBare && CLEAR_KEYS.includes(event.key)) {
      onChange('');
      return;
    }
    const text = hotkeyOf(event);
    if (!text || clipboardAction(event)) {
      showCopyToast(t('replace.hotkey_modifier'));
      return;
    }
    const owner = ownerOf(event, profile, profiles);
    if (owner) showCopyToast(t('replace.hotkey_conflict', { keys: displayHotkey(text), name: owner }));
    else onChange(text);
  };
  return html`
    <input
      class="text-input replace-hotkey"
      readonly
      data-hotkey-capture
      value=${displayHotkey(profile?.hotkey ?? '')}
      placeholder=${t('replace.hotkey')}
      aria-label=${t('replace.hotkey')}
      title=${t('replace.hotkey_hint')}
      disabled=${disabled}
      onKeyDown=${onKeyDown}
    />
  `;
}
