import { batch } from '@preact/signals';
import { copyText, showToast } from '../overlay/toast.js';
import { t } from '../config/locales.js';
import { holdModifier, matchesHotkey } from '../config/hotkeys.js';
import { isOpen, mruTabs, platform, sameTab, select, selectedIndex, settings, tabs } from './state.js';
import { arrowDelta, move, pointerLeft, resetWheel, suspendHover } from './selection.js';

let mruStep = 0;
let isSticky = false;
let isLoading = false;
let releasedBeforeReady = false;

function selectMruStep(scroll) {
  const target = mruTabs.value[mruStep];
  const index = tabs.value.findIndex(tab => sameTab(tab, target));
  select(index === -1 ? 0 : index, scroll);
}

function stepMru(reverse) {
  const length = mruTabs.value.length;
  if (length <= 1) return;
  mruStep = (mruStep + (reverse ? length - 1 : 1)) % length;
  selectMruStep(true);
}

export async function trigger({ reverse = false, sticky = false, initialTabs } = {}) {
  if (isOpen.value) {
    if (sticky) {
      await close(false);
      return;
    }
    suspendHover();
    stepMru(reverse);
    return;
  }
  await open({ reverse, sticky, initialTabs });
}

async function open({ reverse, sticky, initialTabs }) {
  isSticky = sticky;
  releasedBeforeReady = false;
  isLoading = true;
  const list = initialTabs?.length ? initialTabs : await platform.getTabs();
  isLoading = false;
  const byRecent = [...list].sort((a, b) => (b.activeTime || 0) - (a.activeTime || 0));

  if (releasedBeforeReady && !sticky) {
    const target = reverse ? byRecent[byRecent.length - 1] : byRecent[1];
    if (byRecent.length > 1 && target) await platform.activate(target);
    return;
  }

  mruStep = reverse ? byRecent.length - 1 : (byRecent.length > 1 ? 1 : 0);
  resetWheel();
  batch(() => {
    tabs.value = list;
    mruTabs.value = byRecent;
    selectMruStep(false);
    isOpen.value = true;
  });
  suspendHover();
  platform.onOpen();
}

export async function close(commit) {
  if (!isOpen.value) return;
  pointerLeft();
  isOpen.value = false;
  isSticky = false;
  const target = tabs.value[selectedIndex.value];
  if (commit && target) await platform.activate(target);
  platform.onClose();
}

export async function closeItem(index) {
  const target = tabs.value[index];
  if (!target) return;
  await platform.close(target);

  const remaining = tabs.value.filter(tab => !sameTab(tab, target));
  if (remaining.length === 0) {
    await close(false);
    return;
  }
  batch(() => {
    tabs.value = remaining;
    mruTabs.value = mruTabs.value.filter(tab => !sameTab(tab, target));
    selectedIndex.value = Math.min(selectedIndex.value, remaining.length - 1);
  });
}

export async function activateItem(index) {
  select(index, false);
  await close(true);
}

async function copySelected() {
  const tab = tabs.value[selectedIndex.value];
  if (!tab) return false;
  const title = tab.title || '';
  const path = tab.path || title;
  const { copyFormat } = settings.value;
  const text = copyFormat === 'path' ? path : copyFormat === 'both' ? `${title}\n${path}`.trim() : title;
  if (!text) return false;

  const copied = await copyText(text, platform.clipboardContainer);
  if (copied) showToast(t('tabs.copied', { text: text.split('\n')[0] }));
  return copied;
}

export function handleKey(event) {
  if (!isOpen.value || event.isComposing || event.keyCode === 229) return false;
  const arrow = arrowDelta(event.key, settings.value.columns);

  if (matchesHotkey(event, 'tabs.cancel')) close(false);
  else if (matchesHotkey(event, 'tabs.confirm')) close(true);
  else if (arrow) move(...arrow);
  else if (matchesHotkey(event, 'tabs.close_item')) closeItem(selectedIndex.value);
  else if (matchesHotkey(event, 'tabs.copy')) copySelected();
  else return false;
  suspendHover();
  return true;
}

export function handleKeyUp(event) {
  if (event.key !== holdModifier('tabs.open')) return;
  if (isLoading) releasedBeforeReady = true;
  if (!isOpen.value || isSticky) return;
  close(true);
}

function parseTrigger(event) {
  if (matchesHotkey(event, 'tabs.open_sticky')) return { reverse: false, sticky: true };
  if (matchesHotkey(event, 'tabs.open_reverse')) return { reverse: true, sticky: false };
  if (matchesHotkey(event, 'tabs.open')) return { reverse: false, sticky: false };
  return null;
}

export function bindKeys(target, { onTrigger, handleSwitcherKeys = true } = {}) {
  const onKeyDown = (event) => {
    const triggerInfo = onTrigger ? parseTrigger(event) : null;
    if (triggerInfo) {
      event.preventDefault();
      event.stopPropagation();
      onTrigger(triggerInfo);
      return;
    }
    if (handleSwitcherKeys && handleKey(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('keyup', handleKeyUp, true);
  return () => {
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('keyup', handleKeyUp, true);
  };
}

const PAGE_SWITCHER_ATTR = 'data-page-tab-switcher';
const PAGE_TRIGGER_EVENT = 'page-tab-switcher-trigger';

export function hasPageSwitcher() {
  return document.documentElement.hasAttribute(PAGE_SWITCHER_ATTR);
}

export function forwardToPageSwitcher({ reverse = false, sticky = false } = {}) {
  if (!hasPageSwitcher()) return false;
  window.dispatchEvent(new CustomEvent(PAGE_TRIGGER_EVENT, { detail: JSON.stringify({ reverse, sticky }) }));
  return true;
}

export function bindPageSwitcher(onTrigger) {
  const onForwarded = (event) => {
    try {
      onTrigger(JSON.parse(event.detail));
    } catch {}
  };
  document.documentElement.setAttribute(PAGE_SWITCHER_ATTR, '');
  window.addEventListener(PAGE_TRIGGER_EVENT, onForwarded);
  const unbindKeys = bindKeys(window, { onTrigger });
  return () => {
    document.documentElement.removeAttribute(PAGE_SWITCHER_ATTR);
    window.removeEventListener(PAGE_TRIGGER_EVENT, onForwarded);
    unbindKeys();
  };
}
