import { batch, computed, signal } from '@preact/signals';
import { buildTree, extractHeadings, filterTree } from '../headings/headings.js';
import { createEditMode } from '../list/edit-mode.js';

const DEFAULT_SETTINGS = {
  defaultExpandLevel: 9,
  showCounts: true,
  searchPlaceholder: ''
};

const isLine = value => value !== null && value !== undefined && !Number.isNaN(Number(value));

function nearestHeadingIndex(list, targetLine) {
  let nearestIndex = -1;
  let nearestLine = -1;
  list.forEach((heading, index) => {
    if (!isLine(heading.line)) return;
    const headingLine = Number(heading.line);
    if (headingLine <= targetLine && headingLine > nearestLine) {
      nearestLine = headingLine;
      nearestIndex = index;
    }
  });
  return nearestIndex;
}

function pathTo(nodes, index) {
  for (const node of nodes) {
    if (node.index === index) return [index];
    const below = pathTo(node.children, index);
    if (below) return [node.index, ...below];
  }
  return null;
}

export function createOutline(initialSettings = {}) {
  const settings = signal({ ...DEFAULT_SETTINGS, ...initialSettings });
  const headings = signal([]);
  const counts = signal(null);
  const searchText = signal('');
  const page = signal(0);
  const expandLevel = signal(settings.value.defaultExpandLevel);
  const expandOverrides = signal(new Map());
  const activeIndex = signal(-1);
  const revealRequest = signal(0);
  const editMode = createEditMode('outline_edit_mode');
  const tree = computed(() => buildTree(headings.value, counts.value));
  const visibleTree = computed(() => filterTree(tree.value, searchText.value.trim()));
  const cursorLine = signal(null);
  const cursorRow = computed(() => {
    if (!isLine(cursorLine.value)) return -1;
    const path = pathTo(tree.value, nearestHeadingIndex(headings.value, Number(cursorLine.value)));
    let nodes = visibleTree.value;
    let shown = -1;
    for (const index of path ?? []) {
      const node = nodes.find(item => item.index === index);
      if (!node) break;
      shown = index;
      if (isCollapsed(node)) break;
      nodes = node.children;
    }
    return shown;
  });

  function configure(nextSettings) {
    settings.value = { ...settings.value, ...nextSettings };
    expandLevel.value = settings.value.defaultExpandLevel;
  }

  function setHeadings(list, { resetNodes = false } = {}) {
    batch(() => {
      if (resetNodes) {
        expandOverrides.value = new Map();
        activeIndex.value = -1;
      }
      headings.value = list;
    });
  }

  function setCounts(countsByLine) {
    counts.value = countsByLine;
  }

  function setSource(content, fileName, options) {
    setHeadings(extractHeadings(content, fileName), options);
  }

  function isCollapsed(node) {
    const override = expandOverrides.value.get(node.index);
    return override === undefined ? node.heading.level >= expandLevel.value : !override;
  }

  function toggleNode(node) {
    const next = new Map(expandOverrides.value);
    next.set(node.index, isCollapsed(node));
    expandOverrides.value = next;
  }

  function setExpandLevel(level, { keepOverrides = false } = {}) {
    batch(() => {
      expandLevel.value = level;
      if (!keepOverrides) expandOverrides.value = new Map();
    });
  }

  function resetView() {
    setExpandLevel(settings.value.defaultExpandLevel);
  }

  function revealLine(line) {
    if (!isLine(line) || headings.value.length === 0) return;
    batch(() => {
      activeIndex.value = Math.max(0, nearestHeadingIndex(headings.value, Number(line)));
      revealRequest.value += 1;
    });
  }

  function setCursorLine(line) {
    if (cursorLine.peek() === line) return;
    batch(() => {
      cursorLine.value = line;
      if (isLine(line) && !editMode.active.peek()) activeIndex.value = -1;
    });
  }

  function snapshot() {
    return {
      searchText: searchText.value,
      expandLevel: expandLevel.value,
      expandOverrides: [...expandOverrides.value],
      activeIndex: activeIndex.value
    };
  }

  function restore(saved = {}) {
    batch(() => {
      searchText.value = saved.searchText ?? '';
      expandLevel.value = saved.expandLevel ?? settings.value.defaultExpandLevel;
      expandOverrides.value = new Map(saved.expandOverrides ?? []);
      activeIndex.value = saved.activeIndex ?? -1;
    });
  }

  return {
    settings,
    headings,
    counts,
    searchText,
    page,
    expandLevel,
    expandOverrides,
    activeIndex,
    revealRequest,
    editMode,
    tree,
    visibleTree,
    cursorRow,
    setCursorLine,
    configure,
    setHeadings,
    setCounts,
    setSource,
    isCollapsed,
    toggleNode,
    setExpandLevel,
    resetView,
    revealLine,
    snapshot,
    restore
  };
}
