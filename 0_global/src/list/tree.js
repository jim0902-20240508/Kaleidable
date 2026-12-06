import { signal } from '@preact/signals';
import { html } from '../ui/preact.js';
import { clipboardAction, matchesHotkey } from '../config/hotkeys.js';
import { scrollSettings } from './scroll.js';
import stickyCss from './sticky.css';
import rowCss from './tree.css';

export const treeCss = `${stickyCss}${rowCss}`;

const DEFAULT_TREE_SETTINGS = { iconTheme: 'material', workspaceCounts: true, newFileName: '', newFileColumn: '' };

export const treeSettings = signal(DEFAULT_TREE_SETTINGS);

export function configureTree({ iconTheme, workspaceCounts, newFileName, newFileColumn } = {}) {
  treeSettings.value = {
    iconTheme: String(iconTheme || DEFAULT_TREE_SETTINGS.iconTheme),
    workspaceCounts: workspaceCounts !== false,
    newFileName: String(newFileName ?? DEFAULT_TREE_SETTINGS.newFileName),
    newFileColumn: String(newFileColumn ?? DEFAULT_TREE_SETTINGS.newFileColumn)
  };
}

const joinClasses = (...names) => names.filter(Boolean).join(' ');

export function TreeNode({ depth, row, rowClass, rowProps = {}, rowStyle = {}, childrenClass, collapsed = false, sticky = true, pinned = false, children }) {
  const isSticky = sticky && depth < scrollSettings.value.stickyLevels;
  return html`
    <div class="tree-node">
      <div
        ...${rowProps}
        class=${joinClasses('tree-row global-item', rowClass, isSticky && 'sticky', pinned && 'pinned global-sticky-row')}
        style=${{ ...rowStyle, '--tree-depth': depth }}
      >${row}</div>
      ${children
        ? html`<div class=${joinClasses('tree-children', childrenClass, collapsed && 'collapsed')}>${children}</div>`
        : null}
    </div>
  `;
}

export function handleTreeEditKey(event, actions) {
  if (event.target?.tagName === 'INPUT') return false;
  const action = clipboardAction(event);
  if (actions.copyPath && matchesHotkey(event, 'tree.copy_path')) actions.copyPath();
  else if (action) actions[action]();
  else if (actions.startCreate && matchesHotkey(event, 'tree.new_file')) actions.startCreate();
  else if (actions.openDefault && matchesHotkey(event, 'tree.open_default')) actions.openDefault();
  else if (matchesHotkey(event, 'tree.rename')) actions.startRename();
  else if (matchesHotkey(event, 'tree.duplicate')) actions.duplicate();
  else if (matchesHotkey(event, 'tree.select_all')) actions.selectAll();
  else if (matchesHotkey(event, 'tree.delete')) actions.delete();
  else if (event.key === 'Escape') actions.selection.clear();
  else return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}
