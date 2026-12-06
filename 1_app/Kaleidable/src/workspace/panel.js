import { html } from '@global/ui/preact.js';
import { ConfigPage, fileStores } from '@global/sources/page.js';
import { baseName, createWorkspaceTree } from '@global/workspace/state.js';
import { workspaceApi } from '@global/files/api.js';
import { createWorkspaceEditing } from '@global/files/editing.js';
import { WorkspacePage } from '@global/workspace/panel.js';
import { WorkspaceSettings } from '@global/workspace/settings.js';
import { t } from '@global/config/locales.js';
import { showCopyToast } from '../environment/dom.js';

const workspace = createWorkspaceTree({ api: workspaceApi, storageKey: 'kaleidable_workspace', store: fileStores.workspaces });
let renameOpenDocuments = null;
let openCreatedDocument = null;
const editing = createWorkspaceEditing(workspace, {
  api: workspaceApi,
  onPathsChanged: mapping => renameOpenDocuments?.(mapping),
  onCreated: path => openCreatedDocument?.(path)
});

const extensionOf = name => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
const opensHere = (ctx, name) => Boolean(ctx.documents) && (window.APP_STATE?.openExtensions || []).includes(extensionOf(name));

function openEntry(ctx, entry, { newTab }) {
  if (opensHere(ctx, entry.name)) {
    if (newTab) ctx.documents.openPath(entry.path);
    else ctx.documents.replaceActive(entry.path);
    return;
  }
  workspaceApi.open(entry.path).catch(() => showCopyToast(t('workspace.open_failed', { name: entry.name })));
}

export function createWorkspacePage(ctx) {
  renameOpenDocuments = mapping => ctx.documents?.renamePaths(mapping);
  ctx.workspaceRoots = () => workspace.visibleWorkspaces.value;
  openCreatedDocument = path => {
    if (opensHere(ctx, baseName(path))) ctx.documents.openPath(path);
  };
  return () => html`<${WorkspacePage} workspace=${workspace} editing=${editing} onOpen=${(entry, options) => openEntry(ctx, entry, options)} />`;
}

export const syncWorkspace = () => workspace.sync();

export function SettingsPage() {
  return html`<${ConfigPage}><${WorkspaceSettings} workspace=${workspace} listFolder=${workspaceApi.list} /><//>`;
}
