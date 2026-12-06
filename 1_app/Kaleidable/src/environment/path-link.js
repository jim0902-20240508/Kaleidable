import { workspaceApi } from '@global/files/api.js';
import { t } from '@global/config/locales.js';
import { cleanPath } from '@global/sources/sources.js';
import { activePath, documentHost } from '../tabs/active.js';
import { showCopyToast } from './dom.js';

const ABSOLUTE_PATH = /^([A-Za-z]:[\\/]|[\\/]|~)/;

export function resolveFilePath(documentPath, target) {
  const path = cleanPath(target);
  if (ABSOLUTE_PATH.test(path)) return path;
  const folder = documentPath.slice(0, Math.max(documentPath.lastIndexOf('/'), documentPath.lastIndexOf('\\')) + 1);
  return folder + path;
}

const extensionOf = path => {
  const name = path.split(/[\\/]/).pop();
  return name.includes('.') ? name.split('.').pop().toLowerCase() : '';
};

export async function openFilePath(target) {
  const path = resolveFilePath(activePath.peek(), target);
  if (window.APP_STATE?.openExtensions?.includes(extensionOf(path))) {
    documentHost.openPath(path);
    return;
  }
  try {
    await workspaceApi.open(path);
  } catch (error) {
    showCopyToast(t('file.open_failed', { title: path, error: error.message }));
  }
}
