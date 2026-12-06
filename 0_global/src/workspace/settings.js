import { useEffect, useMemo } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { t } from '../config/locales.js';
import { PathList } from '../sources/panel.js';
import { MISSING_FOLDER } from './state.js';

function workspaceResult(workspace, entry) {
  const entries = workspace.entriesOf(entry.path);
  if (!entry.path || entries === undefined) return null;
  if (entries === null) return { path: entry.path, ok: false, error: t('workspace.load_failed') };
  if (entries === MISSING_FOLDER) return { path: entry.path, ok: false, error: t('workspace.missing_folder') };
  return { path: entry.path, ok: true };
}

const foldersOnly = listFolder => listFolder && (async path => {
  const entries = await listFolder(path);
  return Array.isArray(entries) ? entries.filter(entry => entry.isDir) : entries;
});

export function WorkspaceSettings({ workspace, listFolder }) {
  const folderLister = useMemo(() => foldersOnly(listFolder), [listFolder]);
  useEffect(() => {
    workspace.refresh();
  }, [workspace]);
  return html`
    <${PathList}
      title=${t('config_panel.workspaces_files')}
      entries=${workspace.workspaces.value}
      onChange=${workspace.setWorkspaces}
      resultOf=${(entry) => workspaceResult(workspace, entry)}
      listFolder=${folderLister}
    />
  `;
}
