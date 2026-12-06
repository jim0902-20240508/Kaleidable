import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { scrollSettings } from '@global/list/scroll.js';
import { depthTrails } from '@global/list/sticky.js';
import { HIERARCHY_LEVELS } from '@global/ui/hierarchy.js';
import { t } from '@global/config/locales.js';
import { hotkeyText, matchedHotkey, matchesHotkey } from '@global/config/hotkeys.js';
import { createWheelPaging } from '@global/paging/wheel.js';
import { savedSettings, toggleSetting } from '../config/apply.js';
import { findMarkup } from '../edit/markup-hotkeys.js';
import { provideCellEditor } from '../edit/rich-cell-editor.js';
import { showCopyToast } from '../environment/dom.js';
import { SearchFields } from '../search/search-fields.js';
import { DocumentToolbar } from '../search/toolbar.js';
import { activeMatcher, createMatcher } from '../search/search.js';
import { loadCharacterMap } from './commands/traditional.js';
import { attachContentWidth } from './content-width.js';
import { openEditorMenu } from './editor-menu.js';
import { LINK_ACTIONS, linkTitleService } from './link-title.js';
import { TAB_SIZE } from './commands/lists.js';
import { textCursorLine } from '../outline/cursor.js';
import { loadMath } from './math.js';
import { openMathPopover } from './math-popover.js';
import { renderInline, renderMarkdown } from './render.js';
import { markdownResources } from './resources.js';
import { openBlockMenu } from './table/convert.js';
import { mountTableGrid } from './table/grid.js';

const OPENABLE_LINK = /^(https?:|mailto:)/i;
const COMMAND_HOTKEYS = {
  'markdown.bold': 'bold',
  'markdown.italic': 'italic',
  'markdown.toggle_bullet_list': 'bulletList',
  'markdown.toggle_numbered_list': 'numberedList',
  'markdown.toggle_callout': 'callout',
  'markdown.insert_table': 'insertTable',
  'markdown.promote_heading': 'promoteHeading',
  'markdown.demote_heading': 'demoteHeading',
  'markdown.sort_lines': 'sortLines',
  'markdown.move_line_up': 'moveLineUp',
  'markdown.move_line_down': 'moveLineDown',
  'markdown.add_cursor_above': 'addCursorAbove',
  'markdown.add_cursor_below': 'addCursorBelow',
  'edit.undo': 'undo',
  'edit.redo': 'redo',
};
const CELL_HISTORY = ['undo', 'redo'];
const CELL_FORMATS = ['bold', 'italic'];
const DEFAULT_OPTIONS = { lineNumbers: true, tabSize: TAB_SIZE, newTable: { rows: 2, columns: 3 }, bullets: [], numberScheme: '', sortLocale: '', calloutType: 'note' };

export const currentMarkdown = signal(null);
export const markdownSelection = signal('');
const cursorRevision = signal(0);

const storeSelection = (text) => { markdownSelection.value = text; };
const storeCursor = (line) => {
  textCursorLine.value = line;
  cursorRevision.value = cursorRevision.peek() + 1;
};

let bundle = null;

export function loadEditorBundle() {
  bundle ||= Promise.all([import('../generated/markdown-bundle.js'), loadMath()]).then(([module, math]) => {
    provideCellEditor(MarkdownEditor);
    return { ...module, math };
  }).catch((error) => {
    bundle = null;
    throw error;
  });
  return bundle;
}

export const preloadEditor = () => loadEditorBundle().catch(error => console.warn('Markdown 編輯器載入失敗，儲存格使用純文字輸入框:', error.message));

const cellMath = math => math && { ...math, markup: (latex, display) => math.markup(latex, display, { inCell: true }) };

const commandOptions = () => ({ ...DEFAULT_OPTIONS, ...window.APP_STATE?.markdown, customBullets: savedSettings.peek().customBullets });

function toggleCustomBullets() {
  showCopyToast(t(toggleSetting('customBullets') ? 'markdown.custom_bullets_on' : 'markdown.custom_bullets_off'));
}

function openLink(url) {
  if (OPENABLE_LINK.test(url)) window.open(url, '_blank', 'noopener');
}

export function MarkdownEditor({ start, actions, getText, getPath = () => '', plain = false, delimiter = '', embedded = false, compact = false, snapshot = null, cursorAtEnd = true, paged = false, firstLine = 1, onPage, onPageInfo, onReady, onChange, onError, onRemove }) {
  const hostRef = useRef(null);
  const editorRef = useRef(null);
  const searchRef = useRef(null);
  const registeredRef = useRef(null);
  const [status, setStatus] = useState({ loading: true, error: '' });
  const [sourceMode, setSourceMode] = useState(false);
  const [pageInfo, setPageInfo] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [text, setText] = useState('');
  const [regex, setRegex] = useState(false);
  const [replacement, setReplacement] = useState('');
  const matcher = useMemo(() => (searchOpen ? createMatcher(text, { regex }) : null), [searchOpen, text, regex]);
  const ready = !status.loading && !status.error;

  const unregister = () => {
    editorRef.current?.stopPaging();
    if (currentMarkdown.peek() !== registeredRef.current) return;
    currentMarkdown.value = null;
    storeSelection('');
    storeCursor(null);
  };

  useLayoutEffect(() => unregister, []);
  useLayoutEffect(() => (compact ? undefined : attachContentWidth(hostRef.current)), []);

  useLayoutEffect(() => {
    let removed = false;
    const changePage = (info, moved) => {
      setPageInfo(info);
      onPageInfo?.(info);
      if (moved) onPage?.(info.from);
    };
    const create = ({ createMarkdownEditor, math }) => {
      if (removed) return;
      editorRef.current = createMarkdownEditor({ ...commandOptions(), ...(compact ? { lineNumbers: false } : {}), stickyHeadings: { levels: compact || embedded ? 0 : scrollSettings.peek().stickyLevels, trailsOf: depthTrails },plain, delimiter, fieldLevels: HIERARCHY_LEVELS, parent: hostRef.current, snapshot, cursorAtEnd, paged, firstLine, onPage: changePage, createWheelPaging, mountTableGrid, openBlockMenu, linkTitles: linkTitleService, renderMarkdown, renderInline, math: compact ? cellMath(math) : math, onFormulaSelect: openMathPopover, resources: markdownResources(getPath), text: snapshot ? '' : getText(), onChange, onSelection: embedded ? () => {} : storeSelection, onCursor: embedded ? () => {} : storeCursor, onLink: openLink });
      setSourceMode(editorRef.current.isSourceMode());
      setStatus({ loading: false, error: '' });
      onReady(editorRef.current);
      if (embedded) return;
      registeredRef.current ={ editor: editorRef.current, toggleSource: toggleSourceMode };
      currentMarkdown.value = registeredRef.current;
      storeSelection(editorRef.current.getSelection());
    };
    loadEditorBundle().then(create).catch((error) => {
      if (removed) return;
      setStatus({ loading: false, error: error.message });
      onError();
    });
    return () => {
      removed = true;
      if (!editorRef.current) return;
      unregister();
      onRemove?.();
      editorRef.current.destroy();
    };
  }, []);

  useEffect(() => {
    if (ready && !embedded) editorRef.current.showMatches(activeMatcher(matcher));
  }, [ready, matcher]);

  const openSearch = () => {
    setSearchOpen(true);
    searchRef.current?.select();
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setText('');
    editorRef.current.focus();
  };
  const toggleSourceMode = () => {
    const enabled = !editorRef.current.isSourceMode();
    editorRef.current.setSourceMode(enabled);
    setSourceMode(enabled);
    editorRef.current.focus();
  };
  const convertToTraditional = async () => {
    const editor = editorRef.current;
    try {
      const characters = await loadCharacterMap();
      if (currentMarkdown.peek()?.editor === editor) editor.convertToTraditional(characters);
    } catch (error) {
      showCopyToast(t('markdown.traditional_failed', { error: error.message }));
    }
  };
  const find = (backward) => {
    const active = activeMatcher(matcher);
    if (active) editorRef.current.find(active, backward);
  };
  const select = (index) => {
    const active = activeMatcher(matcher);
    if (active) editorRef.current.selectMatch(active, index);
  };
  const replaceAll = () => {
    const active = activeMatcher(matcher);
    if (!active) return;
    const { count, inSelection } = editorRef.current.replaceAll(active, replacement);
    if (count === 0) showCopyToast(t('table.replace_none'));
    else showCopyToast(t(inSelection ? 'table.replaced_selection' : 'markdown.replaced_all', { count, keys: hotkeyText('edit.undo') }));
  };

  const searchCommand = (event) => {
    if (embedded) return null;
    if (matchesHotkey(event, 'markdown.search')) return openSearch;
    if (!searchOpen) return null;
    if (matchesHotkey(event, 'markdown.find_previous')) return () => find(true);
    if (matchesHotkey(event, 'markdown.find_next')) return () => find(false);
    if (event.key === 'Enter' && event.target === searchRef.current) return () => find(event.shiftKey);
    if (event.key === 'Escape' && event.target.closest('.cm-content')) return closeSearch;
    return null;
  };
  const historyCommand = (event) => {
    const name = COMMAND_HOTKEYS[matchedHotkey(event, Object.keys(COMMAND_HOTKEYS))];
    return CELL_HISTORY.includes(name) ? () => editorRef.current.run(name, commandOptions()) : null;
  };
  const editorCommand = (event) => {
    if (!event.target.closest('.cm-content')) return null;
    if (plain || event.target.closest('.markdown-editor') !== event.currentTarget) return historyCommand(event);
    const holder = event.target.closest('.md-table');
    const inCell = Boolean(holder) && event.currentTarget.contains(holder);
    const markup = findMarkup(event);
    if (markup) return inCell ? null : () => editorRef.current.run('toggleMarkup', markup);
    const link = matchedHotkey(event, Object.keys(LINK_ACTIONS));
    if (link) return inCell ? null : () => LINK_ACTIONS[link].run(editorRef.current);
    if (matchesHotkey(event, 'markdown.toggle_custom_bullet')) return toggleCustomBullets;
    if (matchesHotkey(event, 'markdown.to_traditional')) return inCell ? () => {} : convertToTraditional;
    const name = COMMAND_HOTKEYS[matchedHotkey(event, Object.keys(COMMAND_HOTKEYS))];
    if (!name || (inCell && CELL_FORMATS.includes(name))) return null;
    return inCell && !CELL_HISTORY.includes(name) ? () => {} : () => editorRef.current.run(name, commandOptions());
  };
  const searchPosition = () => {
    const active = ready && !embedded ? activeMatcher(matcher) : null;
    if (!active) return null;
    cursorRevision.value;
    return editorRef.current.matchPosition(active);
  };
  const onKeyDown = (event) => {
    if (!ready || event.isComposing || event.defaultPrevented || event.target.closest?.('.global-popover')) return;
    const command = searchCommand(event) ?? editorCommand(event);
    if (!command) return;
    event.preventDefault();
    event.stopPropagation();
    command();
  };

  const onContextMenu = (event) => {
    if (!ready) return;
    openEditorMenu(event, {
      editor: editorRef.current,
      run: (name, options) => editorRef.current.run(name, options ?? commandOptions()),
      openSearch,
      actions: { toggleCustomBullets, toTraditional: convertToTraditional },
      embedded,
      plain,
    });
  };

  return html`
    <div class="markdown-editor" onKeyDownCapture=${onKeyDown} onContextMenu=${onContextMenu}>
      ${!embedded && html`<${DocumentToolbar}
        key="toolbar"
        start=${start}
        pager=${pageInfo && { ...pageInfo, onPage: next => editorRef.current.showPage(next) }}
        search=${searchOpen && html`<${SearchFields} key="search" text=${text} regex=${regex} replacement=${replacement} matcher=${matcher} position=${searchOpen && searchPosition()} placeholder=${t('markdown.search_placeholder')} inputRef=${searchRef} onText=${setText} onRegex=${setRegex} onFind=${find} onSelect=${select} onReplacement=${setReplacement} onReplaceAll=${replaceAll} onClose=${closeSearch} />`}
        searchActive=${searchOpen}
        onToggleSearch=${searchOpen ? closeSearch : openSearch}
        sourceMode=${sourceMode}
        onToggleSource=${plain ? undefined : toggleSourceMode}
        convert=${!plain}
        disabled=${!ready}
      >${actions}</${DocumentToolbar}>`}
      ${status.loading && html`<div key="loading" class="loading">${t('markdown.loading')}</div>`}
      ${status.error && html`<div key="error" class="error-msg">${t('markdown.load_failed', { error: status.error })}</div>`}
      <div key="host" class=${`markdown-editor-host${plain ? ' source-editor' : ''}`} ref=${hostRef}></div>
    </div>
  `;
}
