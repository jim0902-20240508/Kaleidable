import { effect } from '@preact/signals';
import { mount } from '@global/ui/preact.js';
import { createOutline } from '@global/outline/state.js';
import { createOutlineMemory } from '@global/outline/memory.js';
import { OutlinePanel } from '@global/outline/panel.js';
import { extractHeadings } from '@global/headings/headings.js';
import { t } from '@global/config/locales.js';
import { attachHorizontalResize } from '@global/outline/resize.js';
import { showCopyToast } from '../environment/dom.js';
import { commitRows, dataRows, newRowId, table } from '../document/table.js';
import { editingRowId } from '../edit/cell.js';
import { focus } from '../range/select.js';
import { sourceMode } from '../source/source-view.js';
import { scrollToRow } from '../table/table.js';
import { sourceCursorRow, textCursorLine } from './cursor.js';
import { createWorkspacePage, SettingsPage } from '../workspace/panel.js';
import { createDryCheck } from './dry.js';
import { enableDragClick } from './drag-click.js';
import { lineEditChanges } from './outline-markdown.js';
import { buildOutlineSource, editTextLines, findOutlineColumn, OUTLINE_FILE_NAME, rebuildRows } from './outline-csv.js';

const PANEL_CSS_URL = '/@global/outline/panel.css';
const SIDEBAR_MIN_WIDTH = 120;
const SIDEBAR_MAX_WIDTH = 600;
const SIDEBAR_WIDTH_KEY = 'kaleidable_sidebar_width:left';
const REFRESH_DELAY_MS = 300;

const current = { path: '', token: 0, source: null, session: null };
let refreshTimer = null;

export function init(ctx) {
  const documentContent = document.getElementById('document-content');
  if (!documentContent) return;
  injectPanelCss();
  const outline = createOutline();
  const memory = createOutlineMemory(outline);
  const sidebar = createSidebar(documentContent, outline);
  const dry = createDryCheck(outline, navigate);
  mount(OutlinePanel, sidebar, {
    outline,
    onNavigate: navigate,
    headerItems: [{ icon: 'search', text: t('dry.menu'), onSelect: dry.openMenu }],
    nodeClass: dry.wetClass,
    getSourceText: getOutlineSource,
    onApplyEdits: (edits, sourceText) => {
      const applied = applyOutlineEdits(edits, sourceText);
      if (applied && current.session) refresh();
      return applied;
    },
    workspacePage: createWorkspacePage(ctx),
    settingsPage: SettingsPage,
  });

  const refresh = ({ resetNodes = false } = {}) => {
    clearTimeout(refreshTimer);
    const source = current.session ? { text: current.session.getContent().toString() } : outlineSource();
    current.source = source;
    const headings = source ? extractHeadings(source.text, OUTLINE_FILE_NAME) : [];
    outline.setHeadings(source?.rowByLine ? headings.map(heading => ({ ...heading, displayLine: source.rowByLine[heading.line]?.number })) : headings, { resetNodes });
    showCursor();
  };
  const showCursor = () => {
    const textLine = textCursorLine.value;
    const rowId = cursorRowId();
    outline.setCursorLine(current.session ? textLine : current.source?.lineByRow[rowId] ?? null);
  };
  effect(showCursor);
  effect(() => {
    table.value;
    if (!current.session) refresh();
  });

  ctx.outline = {
    show: ({ path, token, session = null }) => {
      current.path = path;
      current.token = token;
      current.session = session;
      refresh({ resetNodes: true });
      memory.open(path);
    },
    clear: () => {
      clearTimeout(refreshTimer);
      memory.open('');
      Object.assign(current, { path: '', token: 0, source: null, session: null });
      outline.setHeadings([], { resetNodes: true });
    },
    refreshLater: () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, REFRESH_DELAY_MS);
    },
    snapshot: () => outline.snapshot(),
    restore: view => outline.restore(view),
  };
}

function cursorRowId() {
  const sourceRow = sourceCursorRow.value;
  const editingRow = editingRowId.value;
  const position = focus.value;
  const rows = dataRows.value;
  if (sourceMode.value) return sourceRow;
  return editingRow ?? (position ? rows[position.r]?.id : null);
}

function createSidebar(documentContent, outline) {
  const sidebar = document.createElement('div');
  sidebar.className = 'outline-sidebar';
  const resizer = document.createElement('div');
  resizer.className = 'outline-resizer';
  const documentArea = documentContent.closest('.document-area') || documentContent;
  documentArea.parentNode.insertBefore(sidebar, documentArea);
  documentArea.parentNode.insertBefore(resizer, documentArea);
  attachHorizontalResize(resizer, sidebar, { min: SIDEBAR_MIN_WIDTH, max: SIDEBAR_MAX_WIDTH, storageKey: SIDEBAR_WIDTH_KEY, defaultWidth: window.APP_STATE?.sidebarWidths?.left });
  enableDragClick(sidebar, '.outline-item, .outline-arrow, .outline-tab', { isEnabled: () => !outline.editMode.active.peek() });
  return sidebar;
}

function injectPanelCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = PANEL_CSS_URL;
  document.head.appendChild(link);
}

function navigate(heading) {
  if (current.session) {
    if (sessionIsReady()) current.session.goToLine(heading.line);
    return;
  }
  const source = current.source;
  const target = source?.rowByLine[heading.line];
  if (target) scrollToRow(target.id, source.columnIndex);
}

function sessionIsReady() {
  if (current.session.isReady()) return true;
  showCopyToast(t('markdown.not_ready'));
  return false;
}

function getOutlineSource() {
  if (current.session) return sessionIsReady() ? { text: current.session.getContent().toString(), fileName: OUTLINE_FILE_NAME } : null;
  const source = outlineSource();
  if (!source) {
    showCopyToast(t('outline.no_category'));
    return null;
  }
  return { text: source.text, fileName: OUTLINE_FILE_NAME };
}

function applyOutlineEdits(edits, sourceText) {
  if (current.session) return applyTextEdits(current.session, edits, sourceText);
  const source = outlineSource();
  if (!source || source.text !== sourceText) {
    showCopyToast(t('outline.changed'));
    return false;
  }
  const rows = rebuildRows(editTextLines(sourceText, edits), table.value.rows, source.columnIndex, current.token, newRowId);
  commitRows(rows);
  return true;
}

function applyTextEdits(session, edits, sourceText) {
  if (!sessionIsReady()) return false;
  if (session.getContent().toString() !== sourceText) {
    showCopyToast(t('outline.changed'));
    return false;
  }
  session.applyChanges(lineEditChanges(sourceText, edits));
  return true;
}

function outlineSource() {
  const { columns, rows } = table.value;
  const columnIndex = findOutlineColumn(columns);
  if (columnIndex === null) return null;
  return { columnIndex, ...buildOutlineSource(rows, columnIndex, current.token) };
}
