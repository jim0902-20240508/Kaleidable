import { t } from '@global/config/locales.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { batch, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { TabBar, moveTabIds, tabBarCss } from '@global/tabs/tab-bar.js';
import { pageMemory } from '@global/paging/pages.js';
import { fileStores } from '@global/sources/page.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { copyPaths } from '@global/files/copy-paths.js';
import { workspaceApi } from '@global/files/api.js';
import { watchChanges } from '@global/files/watch.js';
import { SwitcherView } from '@global/tabs/switcher.js';
import { configure, isOpen } from '@global/tabs/state.js';
import { bindPageSwitcher, trigger } from '@global/tabs/hotkeys.js';
import { remapPath } from '@global/workspace/state.js';
import { pathKey, slashPath } from '@global/workspace/path-rule.js';
import { api } from '../environment/api.js';
import { askInTurn, showCopyToast } from '../environment/dom.js';
import { createDocumentTypes, expectedMtimeFor } from './document-types.js';
import { activeId, documentHost, tabs } from './active.js';
import { baseKind, createSync, delimiterOf, isRichView, openProjection, projectionSpec, sharesProjection } from './projection.js';
import { activeViewOf, setActiveView } from '../views/state.js';
import { previewText } from '../convert/session.js';
import { syncWorkspace } from '../workspace/panel.js';
import { fileDraft } from './drafts.js';
import { UndoManager, setActiveUndoManager } from '../document/undo.js';
import { cellEdit } from '../edit/cell.js';
import { rowDetailPanel } from '../edit/row-detail.js';
import { findMarkup } from '../edit/markup-hotkeys.js';
import { createMarkdownSession, MarkdownPage } from '../markdown/page.js';
import { registerDocumentOpener } from '../markdown/resources.js';
import { closeView, openView, viewState, table, tableFromData, tableToData } from '../document/table.js';

const OPEN_TABS_KEY = 'open_tabs';
const ACTIVE_TAB_KEY = 'active_tab';
const LAST_PATH_KEY = 'last_path';
const SWITCHER_CSS_URL = '/@global/tabs/switcher.css';
const UNDO_LIMIT = 100;
const CLOSE_CONFIRM_MS = 3000;
const AUTOSAVE_DELAY_MS = 300;
const CONFLICT_STATUS = 409;
const UNREADABLE_STATUS = 400;
const CONFLICT_OVERWRITE = 'overwrite';
const CONFLICT_DISCARD = 'discard';
const CLOSE_SAVE = 'save';
const CLOSE_DISCARD = 'discard';
const CLOSE_CANCEL = 'cancel';
const EMPTY_TABLE = { columns: [], rows: [] };
const TAB_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];
const OWN_FOCUS = '.row-detail, .markdown-page';
const TABLE_TYPING = '#document-content input, #document-content textarea, .source-view, .row-detail input, .row-detail textarea, .row-detail .cm-content';

const documentsById = new Map();
const isEnteringPath = signal(false);
const main = signal({ kind: 'empty' });

let ctxRef = null;
let nextId = 1;
let pendingClose = { id: null, time: 0 };
const closedPaths = [];

const fileNameOf = path => path.split(/[\\/]/).pop() || t('file.untitled');
const samePath = (a, b) => pathKey(a.trim()) === pathKey(b.trim());
const documentContent = () => document.getElementById('document-content');
const typeOf = createDocumentTypes({ api, tableFromData, tableToData });
const isShown = doc => Boolean(doc) && doc.id === activeId.value && doc.id === main.value.id;
const autoSaveOn = () => window.APP_STATE?.autoSave !== false;

function refreshTabs() {
  tabs.value = [...documentsById.values()].map(({ id, title, path, fullPath, dirty, pinned, activeTime }) => ({ id, title, path, fullPath, dirty, pinned, activeTime }));
}

const pinnedPaths = () => [...documentsById.values()].filter(doc => doc.pinned).map(doc => doc.path);

async function savePinned() {
  if (!(await fileStores.pinnedTabs.save(pinnedPaths()))) showCopyToast(t('file.pin_save_failed'));
}

function reorderDocuments(ids) {
  const docs = ids.map(id => documentsById.get(id)).filter(Boolean);
  documentsById.clear();
  docs.forEach(doc => documentsById.set(doc.id, doc));
  refreshTabs();
  persistTabs();
}

function moveTab(draggedId, targetId, before) {
  const ids = moveTabIds(tabs.value, draggedId, targetId, before);
  if (!ids) return;
  const pinnedBefore = JSON.stringify(pinnedPaths());
  reorderDocuments(ids);
  if (JSON.stringify(pinnedPaths()) !== pinnedBefore) savePinned();
}

function setPinned(id, pinned) {
  const doc = documentsById.get(id);
  if (!doc || Boolean(doc.pinned) === pinned) return;
  doc.pinned = pinned;
  const others = [...documentsById.values()].filter(item => item !== doc);
  reorderDocuments([...others.filter(item => item.pinned), doc, ...others.filter(item => !item.pinned)].map(item => item.id));
  savePinned();
}

function persistTabs() {
  const active = documentsById.get(activeId.value);
  localStorage.setItem(OPEN_TABS_KEY, JSON.stringify([...documentsById.values()].map(doc => doc.path)));
  localStorage.setItem(ACTIVE_TAB_KEY, active ? active.path : '');
}

function setDirty(doc, dirty) {
  if (doc.dirty === dirty) return;
  doc.dirty = dirty;
  refreshTabs();
}

function cancelSaveTimer(doc) {
  clearTimeout(doc.saveTimer);
  doc.saveTimer = null;
}

function writePending(doc) {
  const pending = doc.pendingSave;
  if (pending && !fileDraft.write(pending.path, doc.mtime, doc.type.toData(pending.content))) showCopyToast(t('file.draft_failed'));
}

function storeDraft(doc) {
  cancelSaveTimer(doc);
  writePending(doc);
}

function matchesSaved(doc, content) {
  return !doc.saving && !doc.resolvingConflict && doc.savedContent !== null && doc.type.sameContent(content, doc.savedContent);
}

function clearPending(doc) {
  cancelSaveTimer(doc);
  doc.pendingSave = null;
  fileDraft.remove(doc.path);
  setDirty(doc, false);
}

function markChanged(doc, content) {
  if (matchesSaved(doc, content)) {
    clearPending(doc);
    return;
  }
  setDirty(doc, true);
  doc.pendingSave = { path: doc.path, content };
  clearTimeout(doc.saveTimer);
  doc.saveTimer = setTimeout(() => (autoSaveOn() ? flushSave(doc) : storeDraft(doc)), AUTOSAVE_DELAY_MS);
}

function markBaseChanged(doc, content) {
  doc.revision += 1;
  markChanged(doc, content);
}

function onTableChange(doc) {
  if (isShown(doc) && !doc.projection && doc.type.kind === 'table') markBaseChanged(doc, table.value);
}

function onProjectionChange(doc, projection) {
  if (doc.projection !== projection || !isShown(doc)) return;
  if (projection.spec.kind === 'table') projection.table = table.value;
  setDirty(doc, true);
  projection.sync.schedule();
  if (projection.session) ctxRef.outline?.refreshLater();
}

const baseContent = doc => (doc.type.kind === 'text' ? doc.session.getContent() : doc.content);

const baseData = doc => (doc.type.kind === 'text' ? { text: baseContent(doc).toString() } : tableToData(doc.content));

function writeBase(doc, projection, result, previous) {
  if (!result || JSON.stringify(result) === JSON.stringify(previous)) {
    if (!doc.pendingSave) setDirty(doc, false);
    return;
  }
  if (doc.type.kind === 'text') {
    doc.session.replaceContent(result.text);
  } else {
    doc.content = tableFromData(result);
    doc.undo.clear();
  }
  markBaseChanged(doc, baseContent(doc));
  projection.revision = doc.revision;
}

async function createProjection(doc, id, spec) {
  const projection = await openProjection({ spec, base: baseData(doc), fromData: tableFromData });
  projection.revision = doc.revision;
  if (spec.kind === 'table') {
    projection.table = projection.initial;
    projection.content = () => projection.table;
    projection.undo = new UndoManager(UNDO_LIMIT, () => onProjectionChange(doc, projection));
  } else {
    const session = createMarkdownSession(projection.initial, () => onProjectionChange(doc, projection), () => doc.path, { plain: !isRichView(spec), delimiter: delimiterOf(spec), view: projection });
    projection.session = session;
    projection.content = session.getContent;
    projection.undo = { pushCommand() {}, undo: session.undo, redo: session.redo, clear() {} };
  }
  projection.sync = createSync({ projection, tableToData, readBase: () => baseData(doc), writeBase: (result, previous) => writeBase(doc, projection, result, previous) });
  doc.projections.set(id, projection);
  return projection;
}

function wantedProjection(doc) {
  const id = doc.type && !doc.type.plain ? activeViewOf(doc.path) : '';
  const spec = projectionSpec(id, doc.type?.kind);
  if (!spec) return { id, spec, projection: null };
  const cached = doc.projections.get(id);
  return { id, spec, projection: cached && cached.revision === doc.revision && sharesProjection(cached, spec) ? cached : null };
}

function prepareProjection(doc, id, spec) {
  main.value = { kind: 'loading' };
  clearTable();
  createProjection(doc, id, spec).then(
    () => { if (activeId.value === doc.id) showDocument(doc); },
    (error) => {
      showCopyToast(t('convert.failed', { error: error.message }));
      setActiveView('', doc.path);
      if (activeId.value === doc.id) showDocument(doc);
    },
  );
}

const activeProjection = () => {
  const doc = documentsById.get(activeId.value);
  return isShown(doc) ? doc.projection : null;
};

const isViewPending = () => Boolean(activeProjection()?.sync.isPending());

async function flushView() {
  if (!isViewPending()) return true;
  const done = await activeProjection().sync.flush();
  if (!done) showCopyToast(t('views.not_applied'));
  return done;
}

function refreshView() {
  const doc = documentsById.get(activeId.value);
  if (!isShown(doc)) return;
  rememberActiveView();
  cancelEdits();
  showDocument(doc);
}

function setContent(doc, content) {
  doc.content = content;
  doc.revision += 1;
  if (doc.type.kind !== 'text') return;
  const session = createMarkdownSession(content, () => {
    if (doc.session !== session) return;
    markBaseChanged(doc, session.getContent());
    if (isShown(doc)) ctxRef.outline?.refreshLater();
  }, () => doc.path, { plain: Boolean(doc.type.plain), getNote: () => doc.loadNote });
  doc.session = session;
  doc.undo = { pushCommand() {}, undo: session.undo, redo: session.redo, clear() {} };
}

function clearContent(doc) {
  cancelSaveTimer(doc);
  doc.pendingSave = null;
  doc.loading = null;
  doc.content = null;
  doc.savedContent = null;
  doc.session = null;
  doc.projection?.sync.cancel();
  doc.projection = null;
  doc.projections = new Map();
  doc.revision = 0;
  doc.outsideStamp = null;
  doc.undo = new UndoManager(UNDO_LIMIT, () => onTableChange(doc));
}

function focusText(doc) {
  requestAnimationFrame(() => {
    if (isShown(doc) && document.activeElement === document.body) doc.session?.focus();
  });
}

const conflictChoices = () => [
  { id: CONFLICT_OVERWRITE, label: t('file.conflict_overwrite') },
  { id: CONFLICT_DISCARD, label: t('file.conflict_discard') },
];

const askConflict = doc => askInTurn({ title: t('file.conflict_title', { title: doc.title }), message: t('file.conflict_message'), choices: conflictChoices() });

function cancelEdits() {
  cellEdit.cancel();
  rowDetailPanel.close();
}

function commitEdits() {
  cellEdit.commit();
  return rowDetailPanel.flush();
}

async function discardChanges(doc) {
  if (activeId.value === doc.id) cancelEdits();
  fileDraft.remove(doc.path);
  clearContent(doc);
  doc.type = typeOf(doc.path);
  setDirty(doc, false);
  if (activeId.value !== doc.id) return;
  activeId.value = null;
  await activate(doc.id);
}

async function resolveConflict(doc, notify) {
  doc.resolvingConflict = true;
  if (doc.type.keepsDraft) storeDraft(doc);
  const choice = await askConflict(doc);
  doc.resolvingConflict = false;
  if (choice === CONFLICT_OVERWRITE) {
    focusText(doc);
    return flushSave(doc, { notify, overwrite: true });
  }
  await discardChanges(doc);
  return !doc.dirty;
}

async function flushSave(doc, { notify = false, overwrite = false } = {}) {
  if (doc.resolvingConflict) {
    storeDraft(doc);
    return false;
  }
  cancelSaveTimer(doc);
  if (doc.saving) {
    doc.saveAgain = true;
    doc.notifyAgain = doc.notifyAgain || notify;
    return false;
  }
  const pending = doc.pendingSave;
  if (!pending) {
    if (notify) showCopyToast(t('table.saved'));
    return true;
  }
  if (!typeOf.accepts(pending.path, doc.type)) {
    if (doc.type.keepsDraft) writePending(doc);
    showCopyToast(t('table.save_failed', { error: t('file.type_changed') }));
    return false;
  }
  doc.saving = true;
  let conflict = false;
  try {
    const expectedMtime = expectedMtimeFor(doc.type, doc.mtime, { autoSave: autoSaveOn() && !doc.outsideStamp, overwrite });
    const result = await doc.type.save(pending.path, pending.content, expectedMtime);
    doc.mtime = result.mtime;
    doc.outsideStamp = null;
    doc.savedContent = pending.content;
    if (doc.pendingSave === pending) {
      doc.pendingSave = null;
      fileDraft.remove(pending.path);
      setDirty(doc, false);
    } else if (doc.type.keepsDraft && !doc.saveTimer) {
      writePending(doc);
    }
    if (notify) showCopyToast(t('table.saved'));
  } catch (err) {
    if (err.status === CONFLICT_STATUS) {
      conflict = true;
    } else {
      if (doc.type.keepsDraft) writePending(doc);
      showCopyToast(t('table.save_failed', { error: err.message }));
    }
  }
  doc.saving = false;
  const { saveAgain, notifyAgain } = doc;
  doc.saveAgain = false;
  doc.notifyAgain = false;
  if (conflict) return resolveConflict(doc, notify || notifyAgain);
  if (saveAgain) flushSave(doc, { notify: notifyAgain });
  return !doc.dirty;
}

function resetDocument(doc, path) {
  clearContent(doc);
  doc.path = path;
  doc.type = typeOf(path);
  doc.loadNote = '';
  doc.fullPath = '';
  doc.title = fileNameOf(path);
  doc.scrollTop = 0;
  doc.outlineView = null;
}

function createDocument(path) {
  const doc = { id: nextId++, dirty: false, activeTime: 0 };
  resetDocument(doc, path);
  documentsById.set(doc.id, doc);
  return doc;
}

function loadDocument(doc) {
  if (!doc.loading) {
    const loading = readDocument(doc, () => doc.loading === loading).finally(() => {
      if (doc.loading === loading) doc.loading = null;
    });
    doc.loading = loading;
  }
  return doc.loading;
}

async function loadData(doc, isCurrent) {
  try {
    return await doc.type.load(doc.path);
  } catch (err) {
    const fallback = typeOf.fallback(doc.path);
    if (!isCurrent() || err.status !== UNREADABLE_STATUS || !fallback || doc.type === fallback) throw err;
    doc.type = fallback;
    doc.loadNote = err.message;
    return loadData(doc, isCurrent);
  }
}

async function readDocument(doc, isCurrent) {
  let data;
  try {
    data = await loadData(doc, isCurrent);
  } catch (err) {
    if (!isCurrent()) return;
    throw err;
  }
  if (!isCurrent()) return;
  const { type } = doc;
  doc.title = data.filename || doc.title;
  doc.fullPath = data.path || '';
  doc.mtime = data.mtime;
  refreshTabs();
  let draft = fileDraft.read(doc.path, type.isData);
  if (draft && type.isSame(draft.data, data)) {
    fileDraft.remove(doc.path);
    draft = null;
  }
  const changedOutside = Boolean(draft) && draft.mtime !== data.mtime;
  if (changedOutside) {
    const choice = await askConflict(doc);
    if (!isCurrent()) return;
    if (choice === CONFLICT_DISCARD) {
      fileDraft.remove(doc.path);
      draft = null;
    }
  }
  const saved = type.fromData(data);
  doc.savedContent = saved;
  setContent(doc, draft ? type.fromData(draft.data) : saved);
  if (!draft) return;
  doc.pendingSave = { path: doc.path, content: doc.content };
  setDirty(doc, true);
  if (changedOutside) await flushSave(doc, { overwrite: true });
  else if (autoSaveOn()) await flushSave(doc);
}

function rememberActiveView() {
  const doc = documentsById.get(activeId.value);
  if (!isShown(doc)) return;
  doc.outlineView = ctxRef.outline?.snapshot();
  const { projection } = doc;
  if (projection?.session || (!projection && doc.type.kind === 'text')) {
    (projection?.session ?? doc.session).remember();
    return;
  }
  if (projection) projection.table = table.value;
  else doc.content = table.value;
  doc.scrollTop = documentContent().scrollTop;
}

function clearTable() {
  ctxRef.outline?.clear();
  table.value = EMPTY_TABLE;
}

function showDocument(doc) {
  const wanted = wantedProjection(doc);
  if (wanted.spec && !wanted.projection) {
    doc.projection = null;
    prepareProjection(doc, wanted.id, wanted.spec);
    return;
  }
  const { projection } = wanted;
  doc.projection = projection;
  const kind = projection?.spec.kind ?? doc.type?.kind;
  const session = projection ? projection.session : doc.session;
  baseKind.value = doc.type?.kind ?? 'table';
  previewText.value = projection?.session && doc.type.kind === 'text' ? doc.session.getContent().toString() : null;
  setActiveUndoManager(projection?.undo ?? doc.undo);
  ctxRef.outline?.clear();
  table.value = kind === 'table' ? projection?.table ?? doc.content : EMPTY_TABLE;
  if (kind === 'table') openView(doc.path, table.value.columns);
  else closeView();
  main.value = kind ? { kind, id: doc.id, session } : { kind: 'unsupported', title: doc.title };
  ctxRef.outline?.show({ path: doc.path, token: doc.id, session: session && !session.plain ? session : null });
  if (doc.outlineView) ctxRef.outline?.restore(doc.outlineView);
  requestAnimationFrame(() => { documentContent().scrollTop = doc.scrollTop; });
}

function showEmpty() {
  clearTable();
  closeView();
  main.value = { kind: 'empty' };
  setActiveUndoManager(new UndoManager(UNDO_LIMIT));
}

function canLeaveActive() {
  const applied = ctxRef.flushSourceEdits?.() !== false && commitEdits();
  return applied || !documentsById.has(activeId.value);
}

async function activate(id) {
  if (isViewPending() && !(await flushView())) return;
  const doc = documentsById.get(id);
  if (!doc || !canLeaveActive()) return;
  rememberActiveView();
  cancelEdits();
  ctxRef.clearSelection?.();
  batch(() => {
    activeId.value = id;
    doc.activeTime = Date.now();
    refreshTabs();
  });
  localStorage.setItem(LAST_PATH_KEY, doc.path);
  setActiveUndoManager(doc.undo);
  persistTabs();

  const needsLoad = Boolean(doc.type) && (doc.content === null || Boolean(doc.loading));
  if (needsLoad) {
    main.value = { kind: 'loading' };
    clearTable();
    try {
      await loadDocument(doc);
    } catch (err) {
      if (!documentsById.has(id)) return;
      showCopyToast(t('file.open_failed', { title: doc.title, error: err.message }));
      removeDocument(id);
      return;
    }
    if (activeId.value !== id || doc.content === null || isShown(doc)) return;
  }
  showDocument(doc);
}

function removeDocument(id) {
  const ids = [...documentsById.keys()];
  const index = ids.indexOf(id);
  const removed = documentsById.get(id);
  if (removed) closedPaths.push(removed.path);
  documentsById.delete(id);
  refreshTabs();
  if (activeId.value !== id) {
    persistTabs();
    return;
  }
  cancelEdits();
  activeId.value = null;
  const remainingIds = [...documentsById.keys()];
  if (remainingIds.length === 0) {
    persistTabs();
    showEmpty();
    return;
  }
  activate(remainingIds[Math.min(index, remainingIds.length - 1)]);
}

async function closeUnsavedDocument(doc) {
  const choice = await askInTurn({
    title: t('file.unsaved_title', { title: doc.title }),
    message: t('file.unsaved_message'),
    choices: [
      { id: CLOSE_SAVE, label: t('file.close_save') },
      { id: CLOSE_DISCARD, label: t('file.close_discard') },
      { id: CLOSE_CANCEL, label: t('file.close_cancel') },
    ],
    cancelId: CLOSE_CANCEL,
    focusId: CLOSE_SAVE,
  });
  if (choice === CLOSE_CANCEL) {
    focusText(doc);
    return;
  }
  if (choice === CLOSE_SAVE && !(await flushSave(doc))) return;
  if (choice === CLOSE_DISCARD) {
    cancelSaveTimer(doc);
    doc.pendingSave = null;
    fileDraft.remove(doc.path);
  }
  if (documentsById.has(doc.id)) removeDocument(doc.id);
}

function closeDocument(id) {
  const doc = documentsById.get(id);
  if (!doc || doc.pinned || doc.resolvingConflict) return;
  if (id === activeId.value && isViewPending()) {
    flushView().then(done => done && closeDocument(id));
    return;
  }
  if (id === activeId.value) {
    ctxRef.flushSourceEdits?.();
    if (!commitEdits()) return;
  }
  if (doc.dirty && !autoSaveOn()) {
    closeUnsavedDocument(doc);
    return;
  }
  const now = Date.now();
  const isConfirmed = pendingClose.id === id && now - pendingClose.time < CLOSE_CONFIRM_MS;
  if (doc.dirty && !isConfirmed) {
    pendingClose = { id, time: now };
    showCopyToast(t('file.unsaved_close', { title: doc.title }));
    return;
  }
  pendingClose = { id: null, time: 0 };
  removeDocument(id);
}

function openPath(rawPath) {
  if (isViewPending()) return flushView().then(done => (done ? openPath(rawPath) : undefined));
  if (!canLeaveActive()) return;
  const path = rawPath.trim().replace(/^["']|["']$/g, '');
  const existing = [...documentsById.values()].find(doc => samePath(doc.path, path));
  return activate((existing || createDocument(path)).id);
}

async function openForLink(path) {
  await openPath(path);
  const doc = documentsById.get(activeId.value);
  return doc && samePath(doc.path, path) ? doc.session : null;
}

function replaceActive(rawPath) {
  if (isViewPending()) {
    flushView().then(done => done && replaceActive(rawPath));
    return;
  }
  if (!canLeaveActive()) return;
  const path = rawPath.trim().replace(/^["']|["']$/g, '');
  const current = documentsById.get(activeId.value);
  const existing = [...documentsById.values()].find(doc => samePath(doc.path, path));
  if (existing || !current || current.dirty) {
    openPath(path);
    return;
  }
  resetDocument(current, path);
  activeId.value = null;
  activate(current.id);
}

function renamePaths(mapping) {
  viewState.renamePaths(path => remapPath(path, mapping));
  let changed = false;
  let pinnedChanged = false;
  let reloadActive = false;
  documentsById.forEach(doc => {
    const path = remapPath(doc.path, mapping);
    if (path === doc.path) return;
    if (doc.pinned) pinnedChanged = true;
    fileDraft.move(doc.path, path);
    if (doc.type?.kind === 'text') pageMemory.move(doc.path, path);
    if (doc.pendingSave) doc.pendingSave = { ...doc.pendingSave, path };
    doc.path = path;
    doc.fullPath = '';
    doc.title = fileNameOf(path);
    changed = true;
    if (typeOf.accepts(path, doc.type) || doc.dirty) return;
    clearContent(doc);
    doc.type = typeOf(path);
    doc.outlineView = null;
    if (doc.id === activeId.value) reloadActive = true;
  });
  if (!changed) return;
  refreshTabs();
  persistTabs();
  if (pinnedChanged) savePinned();
  const active = documentsById.get(activeId.value);
  if (!active) return;
  localStorage.setItem(LAST_PATH_KEY, active.path);
  if (!reloadActive) return;
  cancelEdits();
  activeId.value = null;
  activate(active.id);
}

function activeDocument() {
  const doc = documentsById.get(activeId.value);
  return doc ? { path: doc.path, dirty: doc.dirty } : null;
}

async function saveActive() {
  if (ctxRef.flushSourceEdits?.() === false || !commitEdits() || !(await flushView())) return;
  const doc = documentsById.get(activeId.value);
  if (!isShown(doc)) {
    showCopyToast(t('table.no_save_path'));
    return;
  }
  if (doc.type.kind === 'table') doc.pendingSave = { path: doc.path, content: doc.projection ? doc.content : table.value };
  await flushSave(doc, { notify: true });
}

function UnsupportedFile({ title }) {
  return html`
    <div class="placeholder">
      <h2>${title}</h2>
      <p>${t('file.unsupported')}</p>
    </div>
  `;
}

function MainView() {
  const state = main.value;
  if (state.kind === 'table') return html`<${ctxRef.TableView} />`;
  if (state.kind === 'text') return html`<${MarkdownPage} key=${state.session.id} session=${state.session} />`;
  if (state.kind === 'unsupported') return html`<${UnsupportedFile} title=${state.title} />`;
  if (state.kind === 'loading') return html`<div class="placeholder"><p>${t('file.loading')}</p></div>`;
  return html`<div class="placeholder"><h2>Kaleidable</h2><p>${t('file.empty_hint')}</p></div>`;
}

function OpenPathForm() {
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);
  const submit = (event) => {
    event.preventDefault();
    const path = inputRef.current.value.trim();
    isEnteringPath.value = false;
    if (path) openPath(path);
  };
  const cancelOnEscape = (event) => {
    if (event.key === 'Escape') isEnteringPath.value = false;
  };
  return html`
    <form class="document-path-form" onSubmit=${submit}>
      <input
        ref=${inputRef}
        class="document-path-input"
        placeholder=${t('file.path_placeholder')}
        autocomplete="off"
        onKeyDown=${cancelOnEscape}
        onBlur=${() => (isEnteringPath.value = false)}
      />
    </form>
  `;
}

function showOutsideTable(doc, next) {
  const columnsChanged = JSON.stringify(next.columns) !== JSON.stringify(doc.savedContent.columns);
  doc.savedContent = next;
  doc.content = next;
  doc.undo = new UndoManager(UNDO_LIMIT, () => onTableChange(doc));
  if (!isShown(doc)) return;
  ctxRef.clearSelection?.();
  setActiveUndoManager(doc.undo);
  if (columnsChanged) openView(doc.path, next.columns);
  table.value = next;
}

async function followOutside(doc, stamp) {
  if (doc.dirty || doc.pendingSave) {
    if (doc.outsideStamp === stamp) return;
    doc.outsideStamp = stamp;
    showCopyToast(t('file.changed_outside', { title: doc.title }));
    return;
  }
  if (isShown(doc) && (doc.projection || doc.type.kind === 'table') && document.activeElement?.closest(TABLE_TYPING)) return;
  if (isShown(doc) && doc.projection?.sync.isPending()) return;
  const { type, path, mtime } = doc;
  const data = await type.load(path);
  const isStale = documentsById.get(doc.id) !== doc || doc.path !== path || doc.mtime !== mtime;
  if (isStale || doc.dirty || doc.saving || doc.savedContent === null) return;
  const next = type.fromData(data);
  doc.mtime = data.mtime;
  doc.outsideStamp = null;
  if (type.sameContent(next, doc.savedContent)) return;
  if (doc.projection) {
    doc.savedContent = next;
    if (type.kind === 'table') doc.content = next;
    else doc.session.replaceContent(next);
    doc.revision += 1;
    if (isShown(doc)) showDocument(doc);
    return;
  }
  doc.revision += 1;
  if (type.kind === 'table') {
    showOutsideTable(doc, next);
    return;
  }
  doc.savedContent = next;
  doc.session.replaceContent(next);
  if (isShown(doc)) ctxRef.outline?.refreshLater();
}

async function syncDocuments() {
  const loaded = [...documentsById.values()].filter(doc => doc.fullPath && doc.savedContent !== null && !doc.loading && !doc.saving && !doc.resolvingConflict);
  if (loaded.length === 0) return;
  const known = loaded.map(doc => doc.mtime);
  const { stamps, identities } = await workspaceApi.track(loaded.map(doc => doc.fullPath));
  loaded.filter(doc => stamps[doc.fullPath]).forEach(doc => {
    doc.identity = identities[doc.fullPath] || doc.identity;
    doc.locateTried = false;
  });
  const changed = loaded.filter((doc, index) => doc.mtime === known[index] && stamps[doc.fullPath] && stamps[doc.fullPath] !== doc.mtime);
  const missing = loaded.filter(doc => !stamps[doc.fullPath] && doc.identity && !doc.locateTried);
  missing.forEach(doc => { doc.locateTried = true; });
  await Promise.all([...changed.map(doc => followOutside(doc, stamps[doc.fullPath])), ...missing.map(followMoved)]);
}

async function followMoved(doc) {
  const roots = ctxRef.workspaceRoots?.() || [];
  const found = roots.length > 0 ? await workspaceApi.locate(doc.identity, roots) : '';
  if (!found || documentsById.get(doc.id) !== doc || samePath(found, doc.fullPath)) return;
  renamePaths({ [doc.path]: found, [doc.fullPath]: found });
}

const copyTabPath = tab => copyPaths([tab.fullPath || tab.path], showCopyToast);

function onCopyPathKey(event) {
  if (event.defaultPrevented || event.isComposing || !matchesHotkey(event, 'tree.copy_path')) return;
  const tab = tabs.peek().find(item => item.id === activeId.peek());
  if (!tab) return;
  event.preventDefault();
  copyTabPath(tab);
}

function openTabMenu(tab, event, selectedTabs = [tab]) {
  const targets = selectedTabs.length > 0 ? selectedTabs : [tab];
  const allPinned = targets.every(item => item.pinned);
  const closable = targets.filter(item => !item.pinned);
  openContextMenu({
    x: event.clientX,
    y: event.clientY,
    items: [
      { text: t(allPinned ? 'file.unpin_tab' : 'file.pin_tab'), icon: 'pin', onSelect: () => targets.forEach(item => setPinned(item.id, !allPinned)) },
      ...editMenuItems({ count: targets.length, copyPath: true }, { copyPath: () => copyPaths(targets.map(item => item.fullPath || item.path), showCopyToast) }),
      closable.length > 0 && { text: t('file.close_tab'), icon: 'x', command: 'file.close_tab', onSelect: () => closable.forEach(item => closeDocument(item.id)) },
      tab.id === activeId.peek() && { text: t('file.save_tab'), icon: 'save', command: 'file.save', onSelect: saveActive },
      { text: t('file.new_tab'), icon: 'plus', command: 'file.new_tab', onSelect: () => (isEnteringPath.value = true) },
      { text: t('file.reopen_tab'), icon: 'rotateCcw', command: 'file.reopen_tab', disabled: closedPaths.length === 0, onSelect: reopenClosedTab },
      { text: t('file.next_tab'), icon: 'arrowRight', command: 'file.next_tab', disabled: tabs.peek().length < 2, onSelect: () => stepTab(1) },
      { text: t('file.previous_tab'), icon: 'arrowLeft', command: 'file.previous_tab', disabled: tabs.peek().length < 2, onSelect: () => stepTab(-1) },
    ],
  });
}

function DocumentTabs() {
  return html`
    <style>${tabBarCss}</style>
    <${TabBar}
      tabs=${tabs.value}
      activeId=${activeId.value}
      onActivate=${tab => activate(tab.id)}
      onClose=${tab => closeDocument(tab.id)}
      onAdd=${() => (isEnteringPath.value = true)}
      onMove=${moveTab}
      onContextMenu=${openTabMenu}
      addInput=${isEnteringPath.value && html`<${OpenPathForm} />`}
    />
  `;
}

function mountSwitcher() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = SWITCHER_CSS_URL;
  document.head.appendChild(link);
  const root = document.createElement('div');
  root.className = 'switcher-root';
  document.body.appendChild(root);
  configure({
    getTabs: async () => tabs.value.map(tab => ({ ...tab, path: slashPath(tab.path), fullPath: slashPath(tab.fullPath) })),
    activate: async tab => activate(tab.id),
    close: async tab => closeDocument(tab.id),
  });
  mount(SwitcherView, root);
  bindPageSwitcher(trigger);
}

async function restoreTabs() {
  let savedPaths = [];
  try {
    savedPaths = JSON.parse(localStorage.getItem(OPEN_TABS_KEY) || '[]');
  } catch {}
  const pinned = (await fileStores.pinnedTabs.load().catch(() => null)) || [];
  pinned.forEach(path => { createDocument(path).pinned = true; });
  const unpinned = savedPaths.filter(path => !pinned.some(pinnedPath => samePath(pinnedPath, path)));
  const paths = pinned.length + unpinned.length > 0 ? unpinned : [''];
  paths.forEach(path => createDocument(path));
  refreshTabs();
  const activePath = localStorage.getItem(ACTIVE_TAB_KEY) || '';
  const activeDoc = [...documentsById.values()].find(doc => samePath(doc.path, activePath)) || documentsById.values().next().value;
  activate(activeDoc.id);
}

function activateAt(index) {
  const list = tabs.value;
  if (list.length > 0) activate(list[(index + list.length) % list.length].id);
}

function stepTab(step) {
  activateAt(tabs.value.findIndex(tab => tab.id === activeId.value) + step);
}

function reopenClosedTab() {
  const path = closedPaths.pop();
  if (path) openPath(path);
}

function tabCommand(event) {
  if (matchesHotkey(event, 'file.new_tab')) return () => (isEnteringPath.value = true);
  if (matchesHotkey(event, 'file.reopen_tab')) return reopenClosedTab;
  if (matchesHotkey(event, 'file.next_tab')) return () => stepTab(1);
  if (matchesHotkey(event, 'file.previous_tab')) return () => stepTab(-1);
  if (matchesHotkey(event, 'file.last_tab')) return () => activateAt(-1);
  const number = TAB_NUMBERS.find(value => matchesHotkey(event, `file.tab_${value}`));
  return number && tabs.value[number - 1] ? () => activate(tabs.value[number - 1].id) : null;
}

function onFileHotkey(event) {
  if (findMarkup(event)) return;
  const command = isOpen.value ? null : tabCommand(event);
  if (command) {
    event.preventDefault();
    command();
  } else if (matchesHotkey(event, 'browser.block')) {
    event.preventDefault();
  } else if (matchesHotkey(event, 'file.save')) {
    event.preventDefault();
    if (!document.activeElement?.closest(OWN_FOCUS)) document.activeElement?.blur?.();
    saveActive();
  } else if (matchesHotkey(event, 'file.close_tab') && !isOpen.value) {
    event.preventDefault();
    if (activeId.value) closeDocument(activeId.value);
  }
}

function takeLaunchPaths() {
  const paths = new URLSearchParams(location.search).getAll('open');
  if (paths.length) history.replaceState(null, '', location.pathname);
  return paths;
}

async function openDesktopRequests(launchPaths = []) {
  const queued = [...launchPaths, ...(window.desktopBacklog ?? []).splice(0)];
  for (const path of queued) await openPath(path);
}

export function initDocuments(ctx) {
  ctxRef = ctx;
  ctx.saveActive = saveActive;
  Object.assign(documentHost, { openPath, flushView, refreshView });
  registerDocumentOpener(openForLink);
  window.addEventListener('keydown', onFileHotkey, true);
  window.addEventListener('keydown', onCopyPathKey);
  window.addEventListener('desktop-open', () => openDesktopRequests());
  window.addEventListener('pagehide', () => {
    const editedDetail = rowDetailPanel.pending() && rowDetailPanel.flush();
    const active = documentsById.get(activeId.value);
    documentsById.forEach(doc => (doc.type?.keepsDraft || (!autoSaveOn() && doc.saveTimer) || (editedDetail && doc === active)) && storeDraft(doc));
  });
  documentContent().innerHTML = '';
  mount(MainView, documentContent());
  mount(DocumentTabs, document.getElementById('document-tabs'));
  mountSwitcher();
  restoreTabs();
  openDesktopRequests(takeLaunchPaths());
  watchChanges(() => Promise.all([syncDocuments(), syncWorkspace()]), window.APP_STATE?.watchInterval);
  return {
    openPath,
    replaceActive,
    renamePaths,
    activeDocument,
    saveActive,
  };
}
