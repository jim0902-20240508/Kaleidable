import { signal } from '@preact/signals';
import { treeSettings } from '../list/tree.js';

const TABLE_URL = '/@global/generated/material-icons.json';
const ICON_BASE_URL = '/@dev_modules/material-icon-theme/icons/';

const iconTable = signal(null);
let requested = false;

function requestTable() {
  if (requested || typeof fetch !== 'function') return;
  requested = true;
  fetch(TABLE_URL)
    .then((response) => (response.ok ? response.json() : null))
    .then((table) => {
      iconTable.value = table;
    })
    .catch(() => {});
}

function extensionCandidates(name) {
  const parts = name.split('.');
  return parts.slice(1).map((_, index) => parts.slice(index + 1).join('.'));
}

export function matchFileIcon(table, fileName) {
  const name = fileName.toLowerCase();
  if (table.fileNames[name]) return table.fileNames[name];
  const extension = extensionCandidates(name).find((candidate) => table.fileExtensions[candidate]);
  return extension ? table.fileExtensions[extension] : table.file;
}

export function matchFolderIcon(table, folderName, expanded) {
  const name = folderName.toLowerCase();
  if (expanded) return table.folderNamesExpanded[name] || table.folderExpanded;
  return table.folderNames[name] || table.folder;
}

function iconUrl(matcher) {
  requestTable();
  const table = iconTable.value;
  return table ? `${ICON_BASE_URL}${matcher(table)}` : null;
}

export const materialTheme = {
  fileIcon: (name) => iconUrl((table) => matchFileIcon(table, name)),
  folderIcon: (name, expanded) => iconUrl((table) => matchFolderIcon(table, name, expanded))
};

const THEMES = { material: materialTheme };
const DEFAULT_THEME = 'material';

export const currentIconTheme = () => THEMES[treeSettings.value.iconTheme] || THEMES[DEFAULT_THEME];
