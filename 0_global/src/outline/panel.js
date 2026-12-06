import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { hierarchyVar } from '../ui/hierarchy.js';
import { copyText, showToast } from '../overlay/toast.js';
import { useTooltip } from '../overlay/tooltip.js';
import { t } from '../config/locales.js';
import { matchesHotkey } from '../config/hotkeys.js';
import { formatOutlineAsText } from '../headings/headings.js';
import { LevelSlider } from './level-slider.js';
import { itemCss } from '../controls/item.js';
import { RenameInput } from '../controls/rename-input.js';
import { LabeledButton, buttonLabelCss } from '../ui/icons.js';
import { scrollSettings } from '../list/scroll.js';
import { TreeNode, handleTreeEditKey, treeCss } from '../list/tree.js';
import { Pager, pagerCss, useTreePaging } from '../paging/pager.js';
import { treePages } from '../paging/pages.js';
import { flattenOutline } from './pages.js';
import { editMenuItems, editModeItem } from '../popup/edit-menu.js';
import { ContextMenuHost, contextMenuCss, openContextMenu } from '../popup/context-menu.js';
import { SearchInput, searchInputCss } from '../list/search-input.js';
import { createOutlineEditing } from '../headings/editing.js';
import { usePressSelection } from '../list/selection.js';

function openHeaderMenu(event, { onReset, onCopy, extraItems, editMode, onToggleEdit }) {
  const rect = event.currentTarget.getBoundingClientRect();
  openContextMenu({
    x: rect.left,
    y: rect.bottom,
    items: [
      onReset && { icon: 'rotateCcw', text: t('outline.reset'), onSelect: onReset },
      { icon: 'copy', text: t('outline.copy_outline'), onSelect: onCopy },
      ...extraItems.map(item => ({ ...item, onSelect: () => item.onSelect({ x: rect.left, y: rect.bottom }) })),
      onToggleEdit && editModeItem(editMode, onToggleEdit),
    ],
  });
}

export function useEditModeHotkey(toggle, treeRef) {
  const latest = useRef(toggle);
  latest.current = toggle;
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!latest.current || event.defaultPrevented || event.isComposing || !matchesHotkey(event, 'tree.edit_mode')) return;
      event.preventDefault();
      latest.current();
      requestAnimationFrame(() => {
        if (treeRef.current?.classList.contains('editing')) treeRef.current.focus();
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function TreeHeader({ searchText, placeholder, onSearch, onReset, onCopy, level, onLevelDot, onLevelChange, onLevelDragEnd, editMode = false, onToggleEdit, extraItems = [], pager = null }) {
  return html`
    <div class="outline-header">
      <div class="outline-toolbar">
        <div class="outline-search">
          <${SearchInput} value=${searchText} placeholder=${placeholder} onInput=${onSearch} />
        </div>
        ${pager && html`<${Pager} ...${pager} />`}
        <div class="outline-buttons">
          <${LabeledButton} class="outline-menu" icon="ellipsis" text=${t('outline.more')} active=${editMode} onClick=${event => openHeaderMenu(event, { onReset, onCopy, extraItems, editMode, onToggleEdit })} />
        </div>
      </div>
      <div class="outline-slider-row">
        <${LevelSlider} level=${level} onDotClick=${onLevelDot} onLevelChange=${onLevelChange} onDragEnd=${onLevelDragEnd} />
      </div>
    </div>
  `;
}

function countLabel(outline, node) {
  const hasChildren = node.children.length > 0;
  const hasCounts = outline.counts.value !== null;
  if (!outline.settings.value.showCounts || (!hasChildren && !hasCounts)) return null;
  return hasChildren ? `${node.direct}/${node.total}` : String(node.direct);
}

const TRUNCATED_TEXT_TOOLTIP = { onlyTruncated: true, truncatedSelector: '.outline-text' };
const editingByOutline = new WeakMap();

export function outlineEditingFor(outline) {
  if (!editingByOutline.has(outline)) editingByOutline.set(outline, createOutlineEditing(outline));
  return editingByOutline.get(outline);
}

export function outlineActions(editing, io) {
  return {
    selection: editing.selection,
    startRename: editing.startRename,
    selectAll: editing.selectAll,
    copy: () => editing.copy(io),
    cut: () => editing.cut(io),
    paste: () => editing.paste(io),
    duplicate: () => editing.duplicate(io),
    delete: () => editing.delete(io)
  };
}


function rowClass(outline, editing, editMode, index, nodeClass) {
  const picked = editing.selection.isSelected(index);
  const highlighted = editMode ? picked : picked || outline.activeIndex.value === index;
  const drop = editing.drop.value;
  const dropClass = drop && drop.index === index ? ` drop-${drop.position}` : '';
  const extra = nodeClass?.(index);
  const cursor = outline.cursorRow.value === index ? ' cursor' : '';
  return `outline-item${highlighted ? ' selected' : ''}${cursor}${dropClass}${extra ? ` ${extra}` : ''}`;
}

function OutlineNode({ outline, editing, editMode, io, node, depth, onNavigate, onRowPointerDown, nodeClass, flat = false, pinned = false }) {
  const { heading, children, index } = node;
  const hasChildren = children.length > 0;
  const collapsed = hasChildren && outline.isCollapsed(node);
  const itemRef = useTooltip(heading.text, TRUNCATED_TEXT_TOOLTIP);
  const isRenaming = editing.renaming.value === index;

  const navigate = () => {
    outline.activeIndex.value = index;
    onNavigate?.(heading);
  };
  const onClick = () => {
    if (editMode) return;
    editing.selection.clear();
    navigate();
  };
  const onDblClick = () => {
    if (editMode) navigate();
  };
  const toggle = (event) => {
    event.stopPropagation();
    outline.toggleNode(node);
  };
  const onContextMenu = (event) => {
    event.preventDefault();
    if (!editing.selection.isSelected(index)) editing.selection.click(index, {}, { keep: false });
    openContextMenu({ x: event.clientX, y: event.clientY, items: editMenuItems({ ...editing.can.value, selectAll: true }, outlineActions(editing, io)) });
  };
  const onPointerDown = (event) => {
    if (editMode && !isRenaming) onRowPointerDown(event, index);
  };

  return html`
    <${TreeNode}
      depth=${depth}
      rowClass=${rowClass(outline, editing, editMode, index, nodeClass)}
      rowProps=${{ 'data-index': index, ref: itemRef, onClick, onDblClick, onContextMenu, onPointerDown }}
      rowStyle=${{ '--hierarchy-color': hierarchyVar('color', heading.level) }}
      collapsed=${collapsed && !flat}
      sticky=${!flat}
      pinned=${pinned}
      row=${html`
        <span
          class=${`outline-arrow${hasChildren ? ' has-children' : ''}${collapsed ? ' collapsed' : ''}`}
          onClick=${hasChildren ? toggle : undefined}
          onPointerDown=${hasChildren ? (event) => event.stopPropagation() : undefined}
        >${hasChildren ? '▶' : ''}</span>
        ${isRenaming
          ? html`<${RenameInput} className="outline-rename" value=${heading.text} onCommit=${(name) => editing.rename(io, index, name)} onCancel=${editing.cancelRename} />`
          : html`<span class="outline-text">${heading.text}</span>`}
        <span class="tree-count">${countLabel(outline, node)}</span>
        <span class="outline-line">${(heading.displayLine ?? heading.line) ? `L${heading.displayLine ?? heading.line}` : ''}</span>
      `}
    >
      ${hasChildren && !flat
        ? children.map((child) => html`<${OutlineNode} key=${child.index} outline=${outline} editing=${editing} editMode=${editMode} io=${io} node=${child} depth=${depth + 1} onNavigate=${onNavigate} onRowPointerDown=${onRowPointerDown} nodeClass=${nodeClass} />`)
        : null}
    <//>
  `;
}

function dropTargetAt(root, tree, x, y) {
  const element = (root.elementFromPoint ? root : document).elementFromPoint(x, y);
  const row = element?.closest?.('.outline-item');
  if (!row || !tree.contains(row)) return null;
  const rect = row.getBoundingClientRect();
  return { index: Number(row.dataset.index), position: y < rect.top + rect.height / 2 ? 'before' : 'after' };
}

function useRowDrag(treeRef, editing, io) {
  const press = usePressSelection();
  return (event, index) => {
    if (event.button === 0) treeRef.current?.focus({ preventScroll: true });
    press(event, {
      isSelected: () => editing.selection.isSelected(index),
      click: (modifiers) => editing.selection.click(index, modifiers),
      onTap: (wasSelected) => {
        if (wasSelected) editing.selection.click(index, {}, { keep: false });
      },
      canDrag: () => editing.can.value.drag,
      onDragMove: (moveEvent) => {
        const tree = treeRef.current;
        const target = tree && dropTargetAt(tree.getRootNode(), tree, moveEvent.clientX, moveEvent.clientY);
        editing.drop.value = target && !editing.selection.isSelected(target.index) ? target : null;
      },
      onDrop: () => {
        const target = editing.drop.value;
        if (target) editing.move(io, target.index, target.position);
      },
      onEnd: () => {
        editing.drop.value = null;
      }
    });
  };
}

function OutlineTree({ outline, editing, editMode, io, onNavigate, nodeClass, treeRef, paged, rows, paging }) {
  const { pages, current, showPage } = paging;
  const nodes = outline.visibleTree.value;
  const requestId = outline.revealRequest.value;
  const onRowPointerDown = useRowDrag(treeRef, editing, io);

  useEffect(() => {
    if (!requestId) return;
    const activeIndex = outline.activeIndex.peek();
    if (paged) {
      const rowIndex = rows.findIndex(row => row.node.index === activeIndex);
      if (rowIndex >= 0) showPage(treePages.find(pages, rowIndex));
      return;
    }
    treeRef.current
      ?.querySelector(`.outline-item[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [requestId]);

  useEffect(() => {
    editing.selection.clear();
    editing.cancelRename();
  }, [outline.headings.value]);

  useEffect(() => {
    if (!paged) treeRef.current?.querySelector('.outline-item.cursor')?.scrollIntoView({ block: 'nearest' });
  }, [outline.cursorRow.value]);

  const onKeyDown = (event) => {
    if (editMode) handleTreeEditKey(event, outlineActions(editing, io));
  };

  const nodeProps = { outline, editing, editMode, io, onNavigate, onRowPointerDown, nodeClass };
  const pageRows = () => {
    const { start, end, pinned = [] } = pages[current];
    const flatRow = (row, isPinned) => html`<${OutlineNode} key=${row.node.index} ...${nodeProps} node=${row.node} depth=${row.depth} flat=${true} pinned=${isPinned} />`;
    return [...pinned.map(index => flatRow(rows[index], true)), ...rows.slice(start, end).map(row => flatRow(row, false))];
  };
  return html`
    <div class=${`outline-tree${editMode ? ' editing' : ''}${paged ? ' paged' : ''}`} ref=${treeRef} tabIndex=${editMode ? 0 : undefined} onKeyDown=${onKeyDown}>
      ${nodes.length === 0
        ? html`<div class="outline-empty">${outline.searchText.value.trim() ? t('outline.no_match') : t('outline.empty')}</div>`
        : paged
          ? pageRows()
          : nodes.map((node) => html`<${OutlineNode} key=${node.index} ...${nodeProps} node=${node} depth=${0} />`)}
    </div>
  `;
}

const PAGE_KEY = 'outline_page';
const PAGE_ICONS = { outline: 'listTree', workspace: 'folder', settings: 'settings' };

export function PageTabs({ pages, page, setPage }) {
  return html`
    <div class="outline-tabs">
      ${pages.map((name) => html`
        <${LabeledButton} key=${name} class=${`outline-tab${page === name ? ' active' : ''}`} icon=${PAGE_ICONS[name]} text=${t(`outline.tab_${name}`)} onClick=${() => setPage(name)} />
      `)}
    </div>
  `;
}

function readSavedPage(pages) {
  try {
    const saved = sessionStorage.getItem(PAGE_KEY);
    return pages.includes(saved) ? saved : pages[0];
  } catch {
    return pages[0];
  }
}

function usePage(pages) {
  const [page, setPage] = useState(() => readSavedPage(pages));
  const choose = (name) => {
    setPage(name);
    try {
      sessionStorage.setItem(PAGE_KEY, name);
    } catch {}
  };
  return [pages.includes(page) ? page : pages[0], choose];
}

export function OutlinePanel({ outline, onNavigate, onReset, getSourceText, onApplyEdits, headerItems, nodeClass, workspacePage: WorkspacePage, settingsPage: SettingsPage }) {
  const pages = ['outline', WorkspacePage && 'workspace', SettingsPage && 'settings'].filter(Boolean);
  const [page, setPage] = usePage(pages);
  return html`
    <div class="outline-panel">
      <style>${itemCss}${buttonLabelCss}${treeCss}${contextMenuCss}${searchInputCss}${pagerCss}</style>
      ${pages.length > 1 && html`<${PageTabs} pages=${pages} page=${page} setPage=${setPage} />`}
      ${page === 'workspace' && html`<div class="outline-workspace"><${WorkspacePage} /></div>`}
      ${page === 'settings' && html`<div class="outline-settings"><${SettingsPage} /></div>`}
      ${page === 'outline' && html`<${OutlineContent} outline=${outline} onNavigate=${onNavigate} onReset=${onReset} getSourceText=${getSourceText} onApplyEdits=${onApplyEdits} headerItems=${headerItems} nodeClass=${nodeClass} />`}
      <${ContextMenuHost} />
    </div>
  `;
}

function OutlineContent({ outline, onNavigate, onReset, getSourceText, onApplyEdits, headerItems = [], nodeClass }) {
  const editing = outlineEditingFor(outline);
  const io = getSourceText && onApplyEdits ? { getSourceText, onApplyEdits } : null;
  const editMode = outline.editMode.active.value;
  const treeRef = useRef(null);
  const paged = scrollSettings.value.paged;
  const rows = paged ? flattenOutline(outline.visibleTree.value, outline.isCollapsed) : [];
  const paging = useTreePaging({ treeRef, active: paged, rows, page: outline.page });
  const toggleEdit = () => {
    outline.editMode.toggle();
    if (!outline.editMode.active.value) {
      editing.selection.clear();
      editing.cancelRename();
    }
  };
  useEditModeHotkey(toggleEdit, treeRef);
  const reset = () => {
    outline.resetView();
    onReset();
  };
  const copy = async () => {
    const list = outline.headings.value;
    const copied = await copyText(formatOutlineAsText(list));
    showToast(copied ? t('outline.copied', { count: list.length }) : t('outline.copy_failed'));
  };
  return html`
    <div class="outline-content">
      <${TreeHeader}
        searchText=${outline.searchText.value}
        placeholder=${outline.settings.value.searchPlaceholder || t('outline.search_placeholder')}
        onSearch=${(text) => (outline.searchText.value = text)}
        onReset=${onReset && reset}
        onCopy=${copy}
        level=${outline.expandLevel.value}
        onLevelDot=${(level) => outline.setExpandLevel(level)}
        onLevelChange=${(level) => outline.setExpandLevel(level, { keepOverrides: true })}
        onLevelDragEnd=${(level) => outline.setExpandLevel(level)}
        editMode=${editMode}
        onToggleEdit=${toggleEdit}
        extraItems=${[
          { icon: 'listOrdered', text: t('tree.number_headings'), disabled: !io || editing.busy.value, onSelect: () => editing.number(io) },
          { icon: 'eraser', text: t('tree.unnumber_headings'), disabled: !io || editing.busy.value, onSelect: () => editing.unnumber(io) },
          ...headerItems
        ]}
        pager=${paged ? { current: paging.current, count: paging.pages.length, onPage: paging.showPage } : null}
      />
      <${OutlineTree} outline=${outline} editing=${editing} editMode=${editMode} io=${io} onNavigate=${onNavigate} nodeClass=${nodeClass} treeRef=${treeRef} paged=${paged} rows=${rows} paging=${paging} />
    </div>
  `;
}
