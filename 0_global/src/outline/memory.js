import { batch, effect, signal } from '@preact/signals';

const DEFAULT_STORAGE_KEY = 'outline_views';
const DEFAULT_LIMIT = 200;

export function headingKeys(headings) {
  const seen = new Map();
  return headings.map((heading) => {
    const base = `${heading.level}|${heading.text}`;
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return `${base}|${occurrence}`;
  });
}

function readViews(storage, key) {
  try {
    const value = JSON.parse(storage?.getItem(key) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function writeViews(storage, key, views) {
  try {
    storage?.setItem(key, JSON.stringify(views));
  } catch {}
}

function trimViews(views, limit) {
  const paths = Object.keys(views);
  if (paths.length <= limit) return views;
  const kept = paths.sort((a, b) => views[b].time - views[a].time).slice(0, limit);
  return Object.fromEntries(kept.map((path) => [path, views[path]]));
}

export function createOutlineMemory(outline, { storageKey = DEFAULT_STORAGE_KEY, limit = DEFAULT_LIMIT, storage = globalThis.localStorage, now = Date.now } = {}) {
  const currentPath = signal('');

  let waiting = null;

  function restoreView(saved) {
    const keys = headingKeys(outline.headings.peek());
    const indexByKey = new Map(keys.map((key, index) => [key, index]));
    const overrides = new Map(
      (saved?.overrides ?? [])
        .filter(([key]) => indexByKey.has(key))
        .map(([key, open]) => [indexByKey.get(key), open])
    );
    batch(() => {
      outline.expandLevel.value = saved?.expandLevel ?? outline.settings.peek().defaultExpandLevel;
      outline.expandOverrides.value = overrides;
      outline.page.value = saved?.page ?? 0;
    });
  }

  function open(path) {
    const saved = path ? readViews(storage, storageKey)[path] : null;
    waiting = saved && outline.headings.peek().length === 0 ? saved : null;
    batch(() => {
      currentPath.value = path || '';
      restoreView(saved);
    });
  }

  const dispose = effect(() => {
    const path = currentPath.value;
    const expandLevel = outline.expandLevel.value;
    const overrides = outline.expandOverrides.value;
    const page = outline.page.value;
    const keys = headingKeys(outline.headings.value);
    if (!path || keys.length === 0) return;
    if (waiting) {
      const saved = waiting;
      waiting = null;
      restoreView(saved);
      return;
    }
    const views = readViews(storage, storageKey);
    views[path] = {
      expandLevel,
      overrides: [...overrides].filter(([index]) => keys[index] !== undefined).map(([index, open]) => [keys[index], open]),
      page,
      time: now()
    };
    writeViews(storage, storageKey, trimViews(views, limit));
  });

  return { open, dispose };
}
