import { batch, computed, effect, signal } from '@preact/signals';
import { treeSettings } from '../list/tree.js';
import { createEditMode } from '../list/edit-mode.js';
import { pathKey } from './path-rule.js';

export const cleanWorkspacePath = (raw) => String(raw ?? '').trim().replace(/^["']|["']$/g, '').trim().replace(/(?<=[^:\\/])[\\/]+$/, '');
export const baseName = (path) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
export const DEFAULT_LEVEL = 2;
const MIN_LEVEL = 1;
const MAX_LEVEL = 9;
const isInsideKey = (key, rootKey) => key === rootKey || key.startsWith(`${rootKey}/`);
const trimSeparators = (path) => path.replace(/(?<=[^:\\/])[\\/]+$/, '');

export const isInsidePath = (path, parent) => isInsideKey(pathKey(path), pathKey(parent));

export function parentPath(path) {
  const trimmed = trimSeparators(path);
  const index = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  if (index < 0 || index === trimmed.length - 1) return '';
  const parent = trimmed.slice(0, index);
  return /^[A-Za-z]:$/.test(parent) || parent === '' ? trimmed.slice(0, index + 1) : parent;
}

export function remapPath(path, mapping) {
  for (const [from, to] of Object.entries(mapping || {})) {
    if (!isInsidePath(path, from)) continue;
    return to + trimSeparators(path).slice(trimSeparators(from).length);
  }
  return path;
}

function readJson(storage, key, fallback) {
  try {
    return JSON.parse(storage?.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

export function normalizeWorkspaces(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => (typeof item === 'string' ? { path: item, enabled: true } : item))
    .filter((item) => item && typeof item.path === 'string')
    .map((item) => ({ path: cleanWorkspacePath(item.path), enabled: item.enabled !== false }));
}

function readPaths(storage, key) {
  const value = readJson(storage, key, []);
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function writeValue(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {}
}

function readLevel(storage, key) {
  const level = Number(readJson(storage, key, DEFAULT_LEVEL));
  return Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL ? level : DEFAULT_LEVEL;
}

const MAX_SHOWN_COUNT = 999;

const capCount = (value, truncated = false) =>
  truncated || value > MAX_SHOWN_COUNT ? `${MAX_SHOWN_COUNT}+` : String(value);

export function formatCount(count) {
  if (!count || count.direct === 0) return null;
  return `${capCount(count.direct)}/${capCount(count.total, count.truncated)}`;
}

export const MISSING_FOLDER = Symbol('missing-folder');

function loadStatus(entries) {
  if (entries === undefined) return 'loading';
  if (entries === null) return 'failed';
  if (entries === MISSING_FOLDER) return 'missing';
  return entries.length === 0 ? 'empty' : null;
}

export function formatTreeAsText(nodes) {
  const lines = [];
  const walk = (node) => {
    lines.push(`${'  '.repeat(node.depth)}- ${node.entry.name}\n`);
    node.children.forEach(walk);
  };
  nodes.forEach(walk);
  return lines.join('');
}

export function flattenWorkspaceTree(nodes) {
  const rows = [];
  const walk = list => list.forEach((node) => {
    rows.push({ node, depth: node.depth });
    if (!node.open) return;
    if (node.status) rows.push({ status: node.status, path: node.entry.path, depth: node.depth + 1 });
    else walk(node.children);
  });
  walk(nodes);
  return rows;
}

export function createWorkspaceTree({ api, storageKey = 'workspace', storage = globalThis.localStorage, sessionStore = globalThis.sessionStorage, store = null } = {}) {
  const workspacesKey = `${storageKey}_workspaces`;
  const expandedKey = `${storageKey}_expanded`;
  const levelKey = `${storageKey}_level`;
  const workspaces = signal(normalizeWorkspaces(readJson(storage, workspacesKey, [])));
  const expanded = signal(readPaths(storage, expandedKey));
  const expandedKeys = computed(() => new Set(expanded.value.map(pathKey)));
  const children = signal(new Map());
  const counts = signal(new Map());
  const expandLevel = signal(readLevel(storage, levelKey));
  const searchText = signal('');
  const page = signal(0);
  const editMode = createEditMode(`${storageKey}_edit_mode`, sessionStore);
  const visibleWorkspaces = computed(() => workspaces.value.filter((item) => item.enabled && item.path).map((item) => item.path));
  const pending = new Map();
  const loadedPaths = new Map();
  const stamps = new Map();
  const pendingCounts = new Map();
  let levelSequence = 0;
  let storeReady = false;
  let editedBeforeConnect = false;

  effect(() => writeValue(storage, workspacesKey, JSON.stringify(workspaces.value)));
  effect(() => writeValue(storage, expandedKey, JSON.stringify(expanded.value)));
  effect(() => writeValue(storage, levelKey, String(expandLevel.value)));

  const isExpanded = (path) => expandedKeys.value.has(pathKey(path));
  const entriesOf = (path) => children.value.get(pathKey(path));
  const countOf = (path) => counts.value.get(pathKey(path));

  function buildNode(entry, depth) {
    const open = entry.isDir && isExpanded(entry.path);
    const entries = entry.isDir ? entriesOf(entry.path) : undefined;
    const childNodes = open && Array.isArray(entries) ? entries.map((child) => buildNode(child, depth + 1)) : [];
    return { entry, depth, open, status: open ? loadStatus(entries) : null, count: entry.isDir ? countOf(entry.path) : undefined, children: childNodes };
  }

  function searchNode(entry, depth, keyword) {
    const entries = entry.isDir ? entriesOf(entry.path) : undefined;
    const childNodes = Array.isArray(entries) ? entries.map((child) => searchNode(child, depth + 1, keyword)).filter(Boolean) : [];
    if (childNodes.length === 0 && !entry.name.toLowerCase().includes(keyword)) return null;
    return { entry, depth, open: childNodes.length > 0, status: null, count: entry.isDir ? countOf(entry.path) : undefined, children: childNodes };
  }

  const visibleTree = computed(() => {
    const keyword = searchText.value.trim().toLowerCase();
    const roots = visibleWorkspaces.value.map((path) => ({ name: baseName(path), path, isDir: true }));
    if (!keyword) return roots.map((entry) => buildNode(entry, 0));
    return roots.map((entry) => searchNode(entry, 0, keyword)).filter(Boolean);
  });

  function setEntries(path, entries) {
    loadedPaths.set(pathKey(path), path);
    children.value = new Map(children.value).set(pathKey(path), entries);
  }

  function mergeCounts(received) {
    const next = new Map(counts.value);
    Object.entries(received ?? {}).forEach(([path, value]) => next.set(pathKey(path), value));
    counts.value = next;
  }

  function queueRequest(queue, key, force, run) {
    const previous = queue.get(key);
    if (previous && !force) return previous;
    const request = Promise.resolve(previous)
      .then(run)
      .finally(() => {
        if (queue.get(key) === request) queue.delete(key);
      });
    queue.set(key, request);
    return request;
  }

  function loadCounts(path, { force = false } = {}) {
    if (!api.count || treeSettings.value.workspaceCounts === false) return Promise.resolve();
    return queueRequest(pendingCounts, pathKey(path), force, () => Promise.resolve()
      .then(() => api.count(path))
      .then(mergeCounts, () => {}));
  }

  function load(path, { force = false } = {}) {
    return queueRequest(pending, pathKey(path), force, () => Promise.resolve()
      .then(() => api.list(path))
      .then((entries) => {
        setEntries(path, entries);
        if (entries !== MISSING_FOLDER) loadCounts(path, { force });
      }, () => setEntries(path, null)));
  }

  function setExpanded(path, open) {
    if (open === isExpanded(path)) return;
    const key = pathKey(path);
    expanded.value = open ? [...expanded.value, path] : expanded.value.filter((item) => pathKey(item) !== key);
  }

  function toggle(path) {
    const open = !isExpanded(path);
    setExpanded(path, open);
    if (open && entriesOf(path) === undefined) return load(path);
    return Promise.resolve();
  }

  function expand(path) {
    const chain = [...ancestorsInWorkspace(path).reverse(), path];
    chain.forEach((item) => setExpanded(item, true));
    return Promise.all(chain.filter((item) => entriesOf(item) === undefined).map(load));
  }

  function setWorkspaces(list) {
    const previous = new Set(visibleWorkspaces.value.map(pathKey));
    workspaces.value = normalizeWorkspaces(list);
    if (storeReady) store.save(workspaces.value);
    else if (store) editedBeforeConnect = true;
    const added = visibleWorkspaces.value.filter((path) => !previous.has(pathKey(path)));
    batch(() => {
      if (expandLevel.value >= DEFAULT_LEVEL) added.forEach((path) => setExpanded(path, true));
    });
    return Promise.all(added.filter((path) => entriesOf(path) === undefined).map(load));
  }

  const connected = store?.load().then((stored) => {
    if (stored === undefined) return;
    if (Array.isArray(stored) && !editedBeforeConnect) setWorkspaces(stored);
    else if (editedBeforeConnect || workspaces.value.length > 0) store.save(workspaces.value);
    storeReady = true;
  }) ?? Promise.resolve();

  async function setExpandLevel(level) {
    const sequence = ++levelSequence;
    expandLevel.value = level;
    const openPaths = [];
    let frontier = visibleWorkspaces.value;
    for (let depth = 0; depth < level - 1 && frontier.length > 0; depth++) {
      openPaths.push(...frontier);
      await Promise.all(frontier.filter((path) => entriesOf(path) === undefined).map(load));
      if (sequence !== levelSequence) return;
      frontier = frontier.flatMap((path) => (Array.isArray(entriesOf(path)) ? entriesOf(path) : []).filter((entry) => entry.isDir).map((entry) => entry.path));
    }
    if (sequence === levelSequence) expanded.value = openPaths;
  }

  function rootOf(path) {
    return visibleWorkspaces.value.find((root) => isInsidePath(path, root)) ?? null;
  }

  function ancestorsInWorkspace(path) {
    const root = rootOf(path);
    const ancestors = [];
    if (!root) return ancestors;
    for (let current = path; pathKey(current) !== pathKey(root);) {
      current = parentPath(current);
      if (!current || !isInsidePath(current, root)) break;
      ancestors.push(current);
    }
    return ancestors;
  }

  function reload(path) {
    return load(path, { force: true }).then(() => Promise.all(ancestorsInWorkspace(path).map((ancestor) => loadCounts(ancestor, { force: true }))));
  }

  async function sync() {
    const paths = [...loadedPaths.values()];
    if (!api.stamps || paths.length === 0) return;
    const received = await api.stamps(paths);
    const changed = paths.filter((path) => stamps.get(pathKey(path)) !== received[path]);
    changed.forEach((path) => stamps.set(pathKey(path), received[path]));
    await Promise.all(changed.map(reload));
  }

  function remapPaths(mapping) {
    const moved = [];
    expanded.value = expanded.value.map((path) => {
      const next = remapPath(path, mapping);
      if (next !== path) moved.push(next);
      return next;
    });
    return Promise.all(moved.map(load));
  }

  function resetView() {
    searchText.value = '';
    return setExpandLevel(DEFAULT_LEVEL);
  }

  function refresh() {
    const roots = visibleWorkspaces.value.map(pathKey);
    const openPaths = expanded.value.filter((item) => roots.some((root) => isInsideKey(pathKey(item), root)));
    const unloadedRoots = visibleWorkspaces.value.filter((path) => entriesOf(path) === undefined && !isExpanded(path));
    return Promise.all([...openPaths, ...unloadedRoots].map(load));
  }

  return {
    workspaces,
    connected,
    visibleWorkspaces,
    expanded,
    children,
    counts,
    expandLevel,
    searchText,
    page,
    editMode,
    visibleTree,
    isExpanded,
    entriesOf,
    loadCounts,
    toggle,
    expand,
    setWorkspaces,
    setExpandLevel,
    resetView,
    refresh,
    reload,
    sync,
    remapPaths,
    rootOf,
    formatTreeAsText: () => formatTreeAsText(visibleTree.value)
  };
}
