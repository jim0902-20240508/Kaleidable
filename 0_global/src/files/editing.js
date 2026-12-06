import { computed, signal } from '@preact/signals';
import { createSelection, listRange } from '../list/selection.js';
import { treeSettings } from '../list/tree.js';
import { showToast } from '../overlay/toast.js';
import { copyPaths } from './copy-paths.js';
import { t } from '../config/locales.js';
import { baseName, isInsidePath, parentPath } from '../workspace/state.js';
import { pathKey } from '../workspace/path-rule.js';

const FAILURE_TEXT = {
  exists: (item) => t('tree.target_exists', { name: baseName(item.to || item.from) }),
  invalid_name: () => t('tree.rename_invalid'),
  into_self: () => t('tree.move_into_self'),
  recycle_failed: (item) => t('tree.recycle_failed', { name: baseName(item.from) })
};

export function failureMessage(item) {
  const describe = FAILURE_TEXT[item.detail];
  return describe ? describe(item) : t('tree.edit_failed', { error: item.detail || baseName(item.from) });
}

export function flattenRows(nodes) {
  const rows = [];
  const walk = (node) => {
    rows.push(node.entry);
    node.children.forEach(walk);
  };
  nodes.forEach(walk);
  return rows;
}

export function topLevelPaths(paths) {
  return paths.filter((path) => !paths.some((other) => other !== path && isInsidePath(path, other)));
}

export function movedPaths(results) {
  return Object.fromEntries(results.filter((item) => item.ok && item.to && item.to !== item.from).map((item) => [item.from, item.to]));
}

const TABLE_EXTENSIONS = ['csv', 'tsv'];

function initialContent(name) {
  const column = treeSettings.value.newFileColumn;
  const extension = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  return column && TABLE_EXTENSIONS.includes(extension) ? `${column}\n` : '';
}

function samePaths(a, b) {
  const keys = new Set(a.map(pathKey));
  return a.length === b.length && b.every((path) => keys.has(pathKey(path)));
}

export function createWorkspaceEditing(workspace, { api, onPathsChanged, onCreated, notify = showToast } = {}) {
  const rows = computed(() => flattenRows(workspace.visibleTree.value));
  const orderedPaths = computed(() => rows.value.map((entry) => entry.path));
  const selection = createSelection({ rangeBetween: (from, to) => listRange(orderedPaths.value)(from, to) });
  const clipboard = signal(null);
  const renaming = signal(null);
  const creating = signal(null);
  const busy = signal(false);
  let pendingWrite = Promise.resolve(true);
  let pasting = false;

  const entryOf = (path) => rows.value.find((entry) => entry.path === path);
  const isRoot = (path) => workspace.visibleWorkspaces.value.some((root) => pathKey(root) === pathKey(path));
  const selectedPaths = computed(() => orderedPaths.value.filter((path) => selection.selected.value.has(path)));
  const movablePaths = computed(() => topLevelPaths(selectedPaths.value.filter((path) => !isRoot(path))));
  const cutKeys = computed(() => new Set(clipboard.value?.mode === 'cut' ? clipboard.value.paths.map(pathKey) : []));

  const pasteTarget = computed(() => {
    const anchor = selection.anchor.value;
    const path = anchor && selection.selected.value.has(anchor) ? anchor : selectedPaths.value[0];
    const entry = path && entryOf(path);
    if (!entry) return null;
    return entry.isDir ? entry.path : parentPath(entry.path);
  });

  const createTarget = computed(() => pasteTarget.value ?? workspace.visibleWorkspaces.value[0] ?? null);

  const can = computed(() => ({
    count: movablePaths.value.length || selectedPaths.value.length,
    create: Boolean(createTarget.value),
    openDefault: selectedPaths.value.length > 0,
    rename: selectedPaths.value.length === 1 && !isRoot(selectedPaths.value[0]),
    copy: selectedPaths.value.length > 0,
    copyPath: selectedPaths.value.length > 0,
    cut: movablePaths.value.length > 0,
    paste: Boolean(createTarget.value),
    duplicate: movablePaths.value.length > 0,
    delete: movablePaths.value.length > 0
  }));

  async function apply(results, directories, movesSources) {
    const failures = results.filter((item) => !item.ok);
    if (failures.length > 0) notify(failureMessage(failures[0]));
    const mapping = movesSources ? movedPaths(results) : {};
    const touched = new Map(directories.filter(Boolean).map((path) => [pathKey(path), path]));
    results.filter((item) => item.ok).forEach((item) => {
      [item.from, item.to].filter(Boolean).forEach((path) => {
        const parent = parentPath(path);
        if (parent) touched.set(pathKey(parent), parent);
      });
    });
    const targets = results.filter((item) => item.ok && item.to).map((item) => item.to);
    if (Object.keys(mapping).length > 0) onPathsChanged?.(mapping);
    await Promise.all([workspace.remapPaths(mapping), ...[...touched.values()].map(workspace.reload)]);
    if (targets.length > 0) selection.replace(targets);
    return results;
  }

  async function run(task, { directories = [], movesSources = false } = {}) {
    if (busy.value) return [];
    busy.value = true;
    try {
      return await apply(await task(), directories, movesSources);
    } catch (error) {
      notify(t('tree.edit_failed', { error: error.message }));
      return [];
    } finally {
      busy.value = false;
    }
  }

  function startRename() {
    if (can.value.rename) renaming.value = selectedPaths.value[0];
  }

  function cancelRename() {
    renaming.value = null;
  }

  function rename(path, name) {
    renaming.value = null;
    const trimmed = String(name ?? '').trim();
    if (!trimmed || trimmed === baseName(path)) return Promise.resolve([]);
    return run(() => api.rename(path, trimmed), { movesSources: true });
  }

  function startCreate() {
    const parent = createTarget.value;
    if (!parent) return Promise.resolve();
    renaming.value = null;
    workspace.searchText.value = '';
    creating.value = parent;
    return workspace.expand(parent);
  }

  function cancelCreate() {
    creating.value = null;
  }

  async function create(parent, name) {
    creating.value = null;
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return [];
    const results = await run(() => api.create(parent, trimmed, initialContent(trimmed)), { directories: [parent] });
    const made = results.find((item) => item.ok);
    if (made) onCreated?.(made.to);
    return results;
  }

  async function openDefault() {
    await Promise.all(selectedPaths.value.map((path) => Promise.resolve()
      .then(() => api.open(path))
      .catch(() => notify(t('workspace.open_failed', { name: baseName(path) })))));
  }

  async function writeSystemClipboard(next) {
    if (!api.clipboardWrite) return false;
    try {
      return await api.clipboardWrite(next?.paths ?? [], next?.mode ?? 'copy');
    } catch (error) {
      console.warn('system clipboard write failed', error);
      return false;
    }
  }

  function setClipboard(next) {
    clipboard.value = next;
    pendingWrite = pendingWrite.then(() => writeSystemClipboard(next));
  }

  async function readSystemClipboard() {
    const written = await pendingWrite;
    if (!api.clipboardRead) return null;
    try {
      const system = await api.clipboardRead();
      if (!system.supported) return null;
      const matches = Boolean(clipboard.value) && samePaths(clipboard.value.paths, system.paths);
      return { ...system, matches, written };
    } catch (error) {
      console.warn('system clipboard read failed', error);
      return null;
    }
  }

  async function currentClipboard() {
    const system = await readSystemClipboard();
    const local = clipboard.value;
    if (!system) return { value: local, shared: false };
    if (system.matches) {
      if (system.mode && system.mode !== local.mode) clipboard.value = { mode: system.mode, paths: local.paths };
      return { value: clipboard.value, shared: true };
    }
    if (local && !system.written) return { value: local, shared: false };
    clipboard.value = system.paths.length > 0 ? { mode: system.mode || 'copy', paths: system.paths } : null;
    return { value: clipboard.value, shared: true };
  }

  async function syncClipboard() {
    if (clipboard.value?.mode !== 'cut') return;
    const system = await readSystemClipboard();
    if (system?.written && !system.matches) clipboard.value = null;
  }

  function copy() {
    if (can.value.copy) setClipboard({ mode: 'copy', paths: topLevelPaths(selectedPaths.value) });
  }

  const copyPath = () => copyPaths(selectedPaths.value, notify);

  function cut() {
    if (can.value.cut) setClipboard({ mode: 'cut', paths: movablePaths.value });
  }

  async function pasteInto(target) {
    const { value: current, shared } = await currentClipboard();
    if (!current) {
      notify(t('tree.clipboard_empty'));
      return [];
    }
    if (current.mode !== 'cut') return run(() => api.copy(current.paths, target), { directories: [target] });
    const results = await run(() => api.move(current.paths, target), { directories: [target], movesSources: true });
    const moved = new Set(results.filter((item) => item.ok).map((item) => pathKey(item.from)));
    if (clipboard.value === current && moved.size > 0) {
      const left = current.paths.filter((path) => !moved.has(pathKey(path)));
      const next = left.length > 0 ? { ...current, paths: left } : null;
      if (shared) setClipboard(next);
      else clipboard.value = next;
    }
    return results;
  }

  async function paste() {
    const target = createTarget.value;
    if (!target || pasting || busy.value) return [];
    pasting = true;
    try {
      return await pasteInto(target);
    } finally {
      pasting = false;
    }
  }

  function duplicate() {
    if (!can.value.duplicate) return Promise.resolve([]);
    return run(() => api.duplicate(movablePaths.value));
  }

  async function forgetRemoved(removed) {
    const local = clipboard.value;
    if (!local) return;
    const paths = local.paths.filter((path) => !removed.some((gone) => isInsidePath(path, gone)));
    if (paths.length === local.paths.length) return;
    const system = await readSystemClipboard();
    if (clipboard.value !== local) return;
    const next = paths.length > 0 ? { ...local, paths } : null;
    if (system?.matches) setClipboard(next);
    else clipboard.value = next;
  }

  async function remove() {
    if (!can.value.delete) return [];
    const results = await run(() => api.delete(movablePaths.value));
    const removed = results.filter((item) => item.ok).map((item) => item.from);
    if (removed.length === 0) return results;
    selection.clear();
    await forgetRemoved(removed);
    notify(t('tree.recycled', { count: removed.length }));
    return results;
  }

  function selectAll() {
    selection.selectAll(orderedPaths.value);
  }

  return {
    selection,
    clipboard,
    renaming,
    creating,
    startCreate,
    cancelCreate,
    create,
    openDefault,
    syncClipboard,
    busy,
    selectedPaths,
    pasteTarget,
    can,
    isCut: (path) => cutKeys.value.has(pathKey(path)),
    isRoot,
    startRename,
    cancelRename,
    rename,
    copy,
    copyPath,
    cut,
    paste,
    duplicate,
    delete: remove,
    selectAll
  };
}
