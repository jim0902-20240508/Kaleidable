import { computed, signal } from '@preact/signals';
import { HOTKEYS } from '../generated/hotkeys.js';

const baseHotkeys = signal(HOTKEYS);
const customHotkeys = signal({});

export const hotkeys = computed(() => ({ ...baseHotkeys.value, ...customHotkeys.value }));

const MODIFIER_EVENT_KEYS = { alt: 'Alt', ctrl: 'Control', meta: 'Meta', shift: 'Shift' };
const BACKQUOTE = '`';
export const isMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');

export function addHotkeys(table) {
  baseHotkeys.value = { ...baseHotkeys.value, ...table };
}

export function setCustomHotkeys(table) {
  customHotkeys.value = table || {};
}

export function parseHotkey(text) {
  const parts = String(text).split('+').map(part => part.trim()).filter(Boolean);
  const key = parts.pop() || '';
  const modifiers = new Set(parts.map(part => part.toLowerCase()));
  const mod = modifiers.has('mod');
  return {
    key,
    alt: modifiers.has('alt'),
    shift: modifiers.has('shift'),
    ctrl: modifiers.has('ctrl') || (mod && !isMac()),
    meta: modifiers.has('meta') || (mod && isMac())
  };
}

function matchesKey(event, key) {
  if (key === BACKQUOTE) return event.code === 'Backquote' || event.key === BACKQUOTE;
  if (/^[a-z]$/i.test(key)) return event.code === `Key${key.toUpperCase()}` || String(event.key).toLowerCase() === key.toLowerCase();
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}` || event.key === key;
  return String(event.key).toLowerCase() === key.toLowerCase();
}

function matchesBinding(event, binding) {
  const plain = !binding.alt && !binding.shift && !binding.ctrl && !binding.meta;
  if (plain) return !event.ctrlKey && !event.metaKey && matchesKey(event, binding.key);
  return Boolean(event.altKey) === binding.alt
    && Boolean(event.shiftKey) === binding.shift
    && Boolean(event.ctrlKey) === binding.ctrl
    && Boolean(event.metaKey) === binding.meta
    && matchesKey(event, binding.key);
}

export function matchesHotkey(event, id) {
  return (hotkeys.value[id] || []).some(text => matchesBinding(event, parseHotkey(text)));
}

export const matchedHotkey = (event, ids) => ids.find(id => matchesHotkey(event, id)) ?? null;

export const matchesHotkeyText = (event, text) => String(text).split('/').map(part => part.trim()).filter(Boolean)
  .some(part => matchesBinding(event, parseHotkey(part)));

export const isCapturingHotkey = event => Boolean(event.target?.closest?.('[data-hotkey-capture]'));

export function bindHotkeys(target, commands, { isBlocked = () => false } = {}) {
  const ids = Object.keys(commands);
  const onKeyDown = (event) => {
    if (event.isComposing || event.defaultPrevented || isCapturingHotkey(event)) return;
    const id = matchedHotkey(event, ids);
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && !isBlocked()) commands[id]();
  };
  target.addEventListener('keydown', onKeyDown, true);
  return () => target.removeEventListener('keydown', onKeyDown, true);
}

export function hotkeyBindings(id) {
  return (hotkeys.value[id] || []).map(parseHotkey);
}

export function holdModifier(id) {
  const [binding] = hotkeyBindings(id);
  const name = binding && ['alt', 'ctrl', 'meta', 'shift'].find(modifier => binding[modifier]);
  return name ? MODIFIER_EVENT_KEYS[name] : null;
}

export const displayHotkey = (text) => (isMac()
  ? text.replace(/\bMod\b/g, 'Cmd').replace(/\bAlt\+/g, 'Option+')
  : text.replace(/\bMod\b/g, 'Ctrl'));

export function hotkeyText(id) {
  return (hotkeys.value[id] || []).map(displayHotkey).join(' / ');
}

const CLIPBOARD_HOTKEYS = { copy: 'Mod+C', cut: 'Mod+X', paste: 'Mod+V' };

export const clipboardHotkeyText = (action) => displayHotkey(CLIPBOARD_HOTKEYS[action] || '');
const CLIPBOARD_KEYS = { c: 'copy', x: 'cut', v: 'paste' };

export function clipboardAction(event) {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return null;
  const letter = /^Key[A-Z]$/.test(event.code || '') ? event.code.slice(3).toLowerCase() : String(event.key).toLowerCase();
  return CLIPBOARD_KEYS[letter] || null;
}

const CLIPBOARD_COMMAND = /^clipboard\.(copy|cut|paste)$/;
const clipboardCommand = command => CLIPBOARD_COMMAND.exec(command)?.[1] ?? null;

export function commandHotkeyTexts(command) {
  const action = clipboardCommand(command);
  return action ? [clipboardHotkeyText(action)] : (hotkeys.value[command] || []).map(displayHotkey);
}

export function matchesCommand(event, command) {
  const action = clipboardCommand(command);
  return action ? clipboardAction(event) === action : matchesHotkey(event, command);
}
