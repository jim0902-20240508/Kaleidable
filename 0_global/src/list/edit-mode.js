import { effect, signal } from '@preact/signals';

function readFlag(storage, key) {
  try {
    return storage?.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function writeFlag(storage, key, value) {
  try {
    storage?.setItem(key, String(value));
  } catch {}
}

export function createEditMode(storageKey, storage = globalThis.sessionStorage) {
  const active = signal(readFlag(storage, storageKey));
  effect(() => writeFlag(storage, storageKey, active.value));
  return {
    active,
    toggle() {
      active.value = !active.value;
    }
  };
}
