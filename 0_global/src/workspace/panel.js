import { useEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { Icon } from '../ui/icons.js';
import { RenameInput } from '../controls/rename-input.js';
import { scrollSettings } from '../list/scroll.js';
import { TreeNode, handleTreeEditKey, treeSettings } from '../list/tree.js';
import { useTreePaging } from '../paging/pager.js';
import { treePages } from '../paging/pages.js';
import { editMenuItems } from '../popup/edit-menu.js';
import { HIERARCHY_LEVELS, hierarchyVar } from '../ui/hierarchy.js';
import { useTooltip } from '../overlay/tooltip.js';
import { copyText, showToast } from '../overlay/toast.js';
import { openContextMenu } from '../popup/context-menu.js';
import { usePressSelection } from '../list/selection.js';
import { t } from '../config/locales.js';
import { clipboardAction } from '../config/hotkeys.js';
import { TreeHeader, useEditModeHotkey } from '../outline/panel.js';
import { currentIconTheme } from './icon-theme.js';
import { flattenWorkspaceTree, formatCount } from './state.js';
import { pathKey } from './path-rule.js';
import workspaceCss from './panel.css';

const MIDDLE_BUTTON = 1;
const TRUNCATED_NAME_TOOLTIP = { onlyTruncated: true, truncatedSelector: '.workspace-name' };
const STATUS_TEXT = { loading: 'workspace.loading', failed: 'workspace.load_failed', missing: 'workspace.missing_folder', empty: 'workspace.empty_dir' };
function EntryIcon({ entry, open }) {
  const theme = currentIconTheme();
  const url = entry.isDir ? theme.folderIcon(entry.name, open) : theme.fileIcon(entry.name);
  if (url) return html`<img class="workspace-icon" src=${url} alt="" loading="lazy" />`;
  return html`<span class="workspace-icon"><${Icon} name=${entry.isDir ? (open ? 'folderOpen' : 'folder') : 'file'} /></span>`;
}

function StatusRow({ depth, status, flat = false }) {
  return html`<${TreeNode} depth=${depth} sticky=${!flat} rowClass="workspace-status" row=${html`<span class="workspace-name">${t(STATUS_TEXT[status])}</span>`} />`;
}

function stemEnd(entry) {
  const dot = entry.isDir ? -1 : entry.name.lastIndexOf('.');
  return dot > 0 ? dot : entry.name.length;
}

function rowClasses(editing, path) {
  if (!editing) return 'workspace-item';
  return ['workspace-item', editing.selection.isSelected(path) && 'selected', editing.isCut(path) && 'workspace-cut'].filter(Boolean).join(' ');
}

const isCreatingIn = (editing, entry) => {
  const parent = editing?.creating.value;
  return Boolean(parent) && entry.isDir && pathKey(parent) === pathKey(entry.path);
};

function DraftRow({ editing, parent, depth, flat = false }) {
  const name = treeSettings.value.newFileName;
  return html`<${TreeNode}
    depth=${depth}
    sticky=${false}
    rowClass="workspace-item"
    rowStyle=${{ '--hierarchy-color': hierarchyVar('color', Math.min(depth + 1, HIERARCHY_LEVELS)) }}
    row=${html`
      <span class="workspace-arrow"></span>
      <${EntryIcon} entry=${{ name, isDir: false }} />
      <${RenameInput} key=${flat ? 'flat' : 'nested'} className="workspace-rename" value=${name} selectEnd=${stemEnd({ name, isDir: false })} onCommit=${value => editing.create(parent, value)} onCancel=${editing.cancelCreate} />
    `}
  />`;
}

function WorkspaceNode({ workspace, editing, editMode, node, onOpen, flat = false, pinned = false }) {
  const { entry, depth, open, status, count, children } = node;
  const itemRef = useTooltip(entry.name, TRUNCATED_NAME_TOOLTIP);
  const isRenaming = editing?.renaming.value === entry.path;
  const press = usePressSelection();

  const activate = (newTab) => {
    if (entry.isDir) workspace.toggle(entry.path);
    else onOpen?.(entry, { newTab });
  };
  const onClick = (event) => {
    if (!editMode) {
      editing?.selection.clear();
      activate(event.ctrlKey || event.metaKey);
      return;
    }
    event.currentTarget.closest('.workspace-tree')?.focus({ preventScroll: true });
  };
  const onPointerDown = (event) => {
    if (!editMode || isRenaming) return;
    press(event, {
      isSelected: () => editing.selection.isSelected(entry.path),
      click: (modifiers) => editing.selection.click(entry.path, modifiers),
      onTap: (wasSelected) => {
        if (wasSelected) editing.selection.click(entry.path, {}, { keep: false });
      }
    });
  };
  const onDblClick = () => {
    if (editMode) activate(false);
  };
  const onMouseDown = (event) => {
    if (event.button === MIDDLE_BUTTON || (editMode && event.shiftKey)) event.preventDefault();
  };
  const onAuxClick = (event) => {
    if (event.button !== MIDDLE_BUTTON || entry.isDir) return;
    event.preventDefault();
    activate(true);
  };
  const onContextMenu = (event) => {
    if (!editing) return;
    event.preventDefault();
    if (!editing.selection.isSelected(entry.path)) editing.selection.click(entry.path, {}, { keep: false });
    openContextMenu({ x: event.clientX, y: event.clientY, items: editMenuItems({ ...editing.can.value, selectAll: true }, editing) });
  };
  const onArrowClick = (event) => {
    if (!editMode || !entry.isDir) return;
    event.stopPropagation();
    workspace.toggle(entry.path);
  };

  return html`
    <${TreeNode}
      depth=${depth}
      rowClass=${rowClasses(editing, entry.path)}
      rowProps=${{ ref: itemRef, onClick, onDblClick, onMouseDown, onPointerDown, onAuxClick, onContextMenu }}
      rowStyle=${{ '--hierarchy-color': hierarchyVar('color', Math.min(depth + 1, HIERARCHY_LEVELS)) }}
      collapsed=${!open}
      sticky=${!flat}
      pinned=${pinned}
      row=${html`
        <span class=${`workspace-arrow${open ? '' : ' collapsed'}`} onClick=${onArrowClick} onPointerDown=${editMode && entry.isDir ? (event) => event.stopPropagation() : undefined}>${entry.isDir ? '▶' : ''}</span>
        <${EntryIcon} entry=${entry} open=${open} />
        ${isRenaming
          ? html`<${RenameInput} className="workspace-rename" value=${entry.name} selectEnd=${stemEnd(entry)} onCommit=${name => editing.rename(entry.path, name)} onCancel=${editing.cancelRename} />`
          : html`<span class="workspace-name">${entry.name}</span>`}
        <span class="tree-count">${formatCount(count)}</span>
      `}
    >
      ${open && !flat
        ? [
          isCreatingIn(editing, entry) && html`<${DraftRow} key="draft" editing=${editing} parent=${entry.path} depth=${depth + 1} />`,
          status
            ? !(status === 'empty' && isCreatingIn(editing, entry)) && html`<${StatusRow} key="status" depth=${depth + 1} status=${status} />`
            : children.map((child) => html`<${WorkspaceNode} key=${child.entry.path} workspace=${workspace} editing=${editing} editMode=${editMode} node=${child} onOpen=${onOpen} />`)
        ]
        : null}
    <//>
  `;
}

const PAGE_STORAGE_KEY = 'workspace_tree';

function withDraftRow(rows, editing) {
  const index = rows.findIndex(row => row.node && isCreatingIn(editing, row.node.entry));
  if (index < 0) return rows;
  const { node, depth } = rows[index];
  const draft = { draft: true, path: node.entry.path, depth: depth + 1 };
  const rest = rows.slice(index + 1).filter(row => !(row.status === 'empty' && row.path === node.entry.path));
  return [...rows.slice(0, index + 1), draft, ...rest];
}

export function WorkspacePage({ workspace, editing, onOpen }) {
  useEffect(() => {
    workspace.refresh();
  }, [workspace]);

  const copy = async () => {
    const copied = await copyText(workspace.formatTreeAsText());
    showToast(copied ? t('workspace.copied') : t('outline.copy_failed'));
  };
  const editMode = Boolean(editing) && workspace.editMode.active.value;
  const toggleEdit = () => {
    workspace.editMode.toggle();
    if (!workspace.editMode.active.value) {
      editing.selection.clear();
      editing.cancelRename();
      editing.cancelCreate();
    }
  };
  const onKeyDown = (event) => {
    if (editMode) handleTreeEditKey(event, editing);
  };
  const treeRef = useRef(null);
  useEditModeHotkey(editing ? toggleEdit : null, treeRef);
  useEffect(() => {
    if (!editing) return undefined;
    const sync = () => editing.syncClipboard();
    const pasteOutsideTree = (event) => {
      const focus = document.activeElement;
      const onPage = focus === document.body || treeRef.current?.parentElement?.contains(focus);
      if (event.defaultPrevented || event.isComposing || clipboardAction(event) !== 'paste' || !onPage || focus?.tagName === 'INPUT' || !treeRef.current?.offsetParent) return;
      event.preventDefault();
      editing.paste();
    };
    window.addEventListener('focus', sync);
    window.addEventListener('keydown', pasteOutsideTree);
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('keydown', pasteOutsideTree);
    };
  }, [editing]);
  const nodes = workspace.visibleTree.value;
  const paged = scrollSettings.value.paged;
  const rows = paged ? withDraftRow(flattenWorkspaceTree(nodes), editing) : [];
  const { pages, current, showPage } = useTreePaging({ treeRef, active: paged, rows, page: workspace.page, storageKey: PAGE_STORAGE_KEY });
  const draftIndex = rows.findIndex(row => row.draft);
  useEffect(() => {
    if (draftIndex >= 0) showPage(treePages.find(pages, draftIndex));
  }, [draftIndex >= 0, pages.length]);
  const nodeProps = { workspace, editing, editMode, onOpen };
  const flatRow = (row, isPinned) => {
    if (row.draft) return html`<${DraftRow} key="draft" editing=${editing} parent=${row.path} depth=${row.depth} flat=${true} />`;
    if (row.status) return html`<${StatusRow} key=${`status-${row.path}`} depth=${row.depth} status=${row.status} flat=${true} />`;
    return html`<${WorkspaceNode} key=${row.node.entry.path} ...${nodeProps} node=${row.node} flat=${true} pinned=${isPinned} />`;
  };
  const pageRows = () => {
    const { start, end, pinned = [] } = pages[current];
    return [...pinned.map(index => flatRow(rows[index], true)), ...rows.slice(start, end).map(row => flatRow(row, false))];
  };
  const emptyText = workspace.visibleWorkspaces.value.length === 0 ? t('workspace.empty') : t('workspace.no_match');
  return html`
    <div class="workspace-page">
      <style>${workspaceCss}</style>
      <${TreeHeader}
        searchText=${workspace.searchText.value}
        placeholder=${t('workspace.search_placeholder')}
        onSearch=${(text) => (workspace.searchText.value = text)}
        onCopy=${copy}
        level=${workspace.expandLevel.value}
        onLevelDot=${workspace.setExpandLevel}
        onLevelChange=${workspace.setExpandLevel}
        onLevelDragEnd=${workspace.setExpandLevel}
        editMode=${editMode}
        onToggleEdit=${editing ? toggleEdit : undefined}
        pager=${paged ? { current, count: pages.length, onPage: showPage } : null}
      />
      <div class=${`outline-tree workspace-tree${editMode ? ' editing' : ''}${paged ? ' paged' : ''}`} ref=${treeRef} tabIndex=${editMode ? 0 : undefined} onKeyDown=${onKeyDown}>
        ${nodes.length === 0
          ? html`<div class="outline-empty">${emptyText}</div>`
          : paged
            ? pageRows()
            : nodes.map((node) => html`<${WorkspaceNode} key=${node.entry.path} ...${nodeProps} node=${node} />`)}
      </div>
    </div>
  `;
}
