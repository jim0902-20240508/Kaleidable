import { scrollSettings } from '@global/list/scroll.js';
import { effect, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { hotkeyText, matchesHotkey } from '@global/config/hotkeys.js';
import { LabeledButton } from '@global/ui/icons.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { contextMenuState } from '@global/popup/context-menu.js';
import { dataRows, table, updateCells, viewFile } from '../document/table.js';
import { showCopyToast } from '../environment/dom.js';
import { SettingsMenu } from '../filter/settings-menu.js';
import { MarkdownEditor } from '../markdown/editor.js';
import { cellKey } from '../range/select.js';
import { currentHit, highlightMatcher, inSearchScope, rowScope } from '../search/highlight.js';
import { activeMatcher, hitPosition, stepIndex } from '../search/search.js';
import { SearchBar, openSearch, searchOpen, toggleSearch } from '../search/search-bar.js';
import { findDirection } from '../search/search-fields.js';
import { DocumentToolbar, TOOLBAR_TOOLTIP, ViewTab } from '../search/toolbar.js';
import { SourceView, findInSource, flushSourceEdits, isSourcePending, selectInSource, sourceMatchPosition } from '../source/source-view.js';
import { exposeLinkAddress } from '../environment/url-link.js';
import { cellDisplay } from '../table/cell-view.js';
import { checkboxValue, isChecked } from '../table/columns.js';
import { CellInput, applyTextHotkey, cellEdit, changedValue, placeCaretAtEnd, unifyLineBreaks } from './cell.js';
import { editorText } from '../cell-format/tag-order.js';

export const rowDetail = signal(null);
const detailSource = signal(false);
let lastSessionId = 0;

const rowOf = session => table.peek().rows.find(row => row.id === session.rowId);
const isChanged = field => unifyLineBreaks(field.read()) !== unifyLineBreaks(field.saved);

function writeFields(session, indices) {
  const row = rowOf(session);
  if (!row) return;
  const changed = indices.filter(index => session.fields.has(index) && isChanged(session.fields.get(index)));
  if (changed.length === 0) return;
  updateCells(changed.map(index => ({
    rowId: row.id,
    column: index,
    value: changedValue(table.peek().columns[index].type, row.cells[index], session.fields.get(index).read()),
  })));
  const next = rowOf(session);
  changed.forEach(index => session.fields.get(index).reset(next.cells[index] ?? ''));
}

function flushRowDetail() {
  const session = rowDetail.peek();
  if (!session) return true;
  if (detailSource.peek()) return flushSourceEdits();
  writeFields(session, [...session.fields.keys()]);
  return true;
}

function hasPendingEdits() {
  const session = rowDetail.peek();
  if (!session) return false;
  return detailSource.peek() ? isSourcePending() : [...session.fields.values()].some(isChanged);
}

function closeRowDetail() {
  currentHit.value = null;
  detailSource.value = false;
  rowDetail.value = null;
}

function finish() {
  if (flushRowDetail()) closeRowDetail();
}

function showRow(rowId, column, scope = null) {
  if (!flushRowDetail()) return;
  hideTooltip();
  currentHit.value = null;
  const position = Math.max(0, dataRows.peek().findIndex(item => item.id === rowId));
  const focused = signal(column ?? orderedColumns(table.peek().columns)[0]?.index);
  rowDetail.value = { id: ++lastSessionId, rowId, column, scope, position, focused, pages: signal({}), fields: new Map() };
}

function stepRow(delta) {
  const session = rowDetail.peek();
  const rows = session?.scope ? dataRows.peek().filter(item => session.scope.has(item.id)) : dataRows.peek();
  if (!session || rows.length === 0) return;
  const found = rows.findIndex(item => item.id === session.rowId);
  const current = found >= 0 ? found : Math.min(session.position, rows.length - 1);
  const target = rows[found < 0 && delta > 0 ? current : current + delta];
  if (target) showRow(target.id, session.focused.peek() ?? null, session.scope);
}

const rowStep = event => (matchesHotkey(event, 'row.previous') ? -1 : matchesHotkey(event, 'row.next') ? 1 : 0);

function openRowDetail(rowId, column = null, rowIds = []) {
  cellEdit.commit();
  const chosen = new Set(rowIds.filter(Boolean));
  const scope = chosen.size > 1 ? chosen : null;
  showRow(rowId, column, scope);
}

function toggleDetailSource() {
  if (!flushRowDetail()) return;
  currentHit.value = null;
  detailSource.value = !detailSource.value;
}

const panelElement = () => document.querySelector('.row-detail');
const fieldElement = index => panelElement()?.querySelector(`[data-column="${index}"]`);

function fieldMatches(rowId, index, value, matcher) {
  return inSearchScope(rowId, index) && matcher.segments(value ?? '').some(part => part.match);
}

const matchingColumns = (session, row, matcher) => orderedColumns(table.value.columns).filter(({ index }) => fieldMatches(session.rowId, index, row.cells[index], matcher));

function detailPosition(session, row) {
  const matcher = activeMatcher(highlightMatcher.value);
  if (!matcher) return null;
  if (detailSource.value) return sourceMatchPosition(matcher);
  return hitPosition(matchingColumns(session, row, matcher).map(({ index }) => cellKey(session.rowId, index)), currentHit.value);
}

function goToField(pickIndex) {
  const session = rowDetail.peek();
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!session || !matcher) return;
  flushRowDetail();
  const hits = matchingColumns(session, rowOf(session), matcher);
  if (hits.length === 0) return;
  const { index } = hits[pickIndex(hits)];
  currentHit.value = cellKey(session.rowId, index);
  fieldElement(index)?.scrollIntoView({ block: 'nearest' });
  session.fields.forEach(field => field.editor?.previewMatches(null));
  session.fields.get(index)?.editor?.previewMatches(matcher, false, 0);
}

function findInDetail(backward = false) {
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!matcher) return;
  if (detailSource.peek()) findInSource(matcher, backward);
  else goToField(hits => stepIndex(hits.findIndex(({ index }) => cellKey(rowDetail.peek().rowId, index) === currentHit.peek()), hits.length, backward));
}

function selectInDetail(index) {
  const matcher = activeMatcher(highlightMatcher.peek());
  if (!matcher) return;
  if (detailSource.peek()) selectInSource(matcher, index);
  else goToField(() => index);
}

function selectedText() {
  const session = rowDetail.peek();
  const element = document.activeElement;
  if (element?.selectionEnd > element?.selectionStart) return element.value.slice(element.selectionStart, element.selectionEnd);
  return window.getSelection().toString() || (session && rowOf(session)?.cells.join('\n')) || '';
}

function useField(session, index, field) {
  const ref = useRef(field);
  useLayoutEffect(() => {
    session.fields.set(index, ref.current);
    return () => session.fields.delete(index);
  }, []);
  return ref.current;
}

function FieldFrame({ session, column, index, value, wide, paged, onLeave, children }) {
  const leave = (event) => {
    const frame = event.currentTarget;
    if (rowDetail.peek() !== session || frame.contains(event.relatedTarget)) return;
    setTimeout(() => {
      if (rowDetail.peek() !== session || !frame.isConnected || frame.contains(document.activeElement) || contextMenuState.peek()) return;
      writeFields(session, [index]);
      onLeave?.();
    });
  };
  const matcher = activeMatcher(highlightMatcher.value);
  const classes = [
    'row-detail-field',
    wide && 'wide',
    paged && 'paged',
    matcher && fieldMatches(session.rowId, index, value, matcher) && 'search-hit',
    currentHit.value === cellKey(session.rowId, index) && 'search-current',
  ].filter(Boolean).join(' ');
  return html`
    <div class=${classes} data-column=${index} onFocusIn=${() => { session.focused.value = index; }} onFocusOut=${leave}>
      <span class="row-detail-name">${column.name}</span>
      <div class="row-detail-value">${children}</div>
    </div>
  `;
}

function CheckboxField({ session, column, index, value }) {
  const toggle = () => updateCells([{ rowId: session.rowId, column: index, value: checkboxValue(!isChecked(value)) }]);
  return html`
    <${FieldFrame} session=${session} column=${column} index=${index} value=${value}>
      <input type="checkbox" class="cell-checkbox" checked=${isChecked(value)} onClick=${toggle} />
    </${FieldFrame}>
  `;
}

function FieldDisplay({ row, index, onOpen }) {
  const onClick = (event) => {
    if (!event.target.closest('a')) onOpen();
  };
  const onMouseDown = (event) => {
    if (event.target.closest('a')) event.preventDefault();
  };
  const onFocus = (event) => {
    if (event.target === event.currentTarget) onOpen();
  };
  return html`<div key="display" class="row-detail-display cell-wrap" tabIndex="0" onFocus=${onFocus} onClick=${onClick} onMouseDown=${onMouseDown} onPointerDown=${exposeLinkAddress}>${cellDisplay(row, index)}</div>`;
}

function ShortField({ session, row, column, index, value }) {
  const shown = editorText(column.type, index, value);
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);
  const [draft, setDraft] = useState(shown);
  const field = useField(session, index, { saved: shown, draft: shown });
  field.read = () => field.draft;
  field.change = (next) => {
    field.draft = next;
    setDraft(next);
  };
  field.reset = (next) => {
    field.saved = next;
    field.change(next);
  };
  useLayoutEffect(() => {
    if (shown !== field.saved) field.reset(shown);
  }, [value]);
  useLayoutEffect(() => {
    if (open && inputRef.current) placeCaretAtEnd(inputRef.current);
  }, [open]);
  const submit = (event) => {
    event.preventDefault();
    writeFields(session, [index]);
  };
  const onKeyDown = (event) => {
    if (event.isComposing || applyTextHotkey(event, column.type) || event.key !== 'Enter') return;
    submit(event);
  };
  const onRichKey = (event) => {
    if (event.key === 'Tab') event.stopPropagation();
    else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.stopPropagation();
      submit(event);
    }
  };
  const rich = { onKey: onRichKey, isolated: false, autoFocus: true };
  return html`
    <${FieldFrame} session=${session} column=${column} index=${index} value=${value} onLeave=${() => setOpen(false)}>
      ${open
    ? html`<${CellInput} key="input" column=${column} columnIndex=${index} value=${draft} onChange=${field.change} inputRef=${inputRef} inputProps=${{ onKeyDown }} rich=${rich} />`
    : html`<${FieldDisplay} row=${row} index=${index} onOpen=${() => setOpen(true)} />`}
    </${FieldFrame}>
  `;
}

function LongField({ session, column, index, value }) {
  const [version, setVersion] = useState(0);
  const field = useField(session, index, { saved: value, text: value, editor: null, refocus: session.column === index });
  field.read = () => (field.editor ? field.editor.getText() : field.saved);
  field.reset = (next) => {
    const same = unifyLineBreaks(field.read()) === unifyLineBreaks(next);
    field.saved = next;
    field.text = next;
    if (same) return;
    field.editor = null;
    setVersion(current => current + 1);
  };
  useLayoutEffect(() => {
    if (value !== field.saved) field.reset(value);
  }, [value]);
  const paged = scrollSettings.value.paged;
  const showHits = () => field.editor?.showMatches(activeMatcher(highlightMatcher.peek()));
  useEffect(() => {
    field.editor?.previewMatches(null);
    showHits();
  }, [highlightMatcher.value]);
  const onReady = (editor) => {
    field.editor = editor;
    showHits();
    if (!field.refocus) return;
    field.refocus = false;
    editor.focus();
    fieldElement(index)?.scrollIntoView({ block: 'nearest' });
  };
  const storePage = (info) => { session.pages.value = { ...session.pages.peek(), [index]: info }; };
  return html`
    <${FieldFrame} session=${session} column=${column} index=${index} value=${value} wide=${true} paged=${paged}>
      <${MarkdownEditor} key=${`${version}:${paged}`} embedded=${true} cursorAtEnd=${false} paged=${paged} firstLine=${field.line ?? 1} onPage=${(line) => { field.line = line; }} onPageInfo=${storePage} getText=${() => unifyLineBreaks(field.text)} getPath=${() => viewFile.peek()} onReady=${onReady} onChange=${() => {}} onError=${() => { field.editor = null; }} onRemove=${() => { field.editor = null; }} />
    </${FieldFrame}>
  `;
}

const fieldKinds = { checkbox: CheckboxField, longtext: LongField };

function orderedColumns(columns) {
  const entries = columns.map((column, index) => ({ column, index }));
  return [...entries.filter(entry => entry.column.type !== 'longtext'), ...entries.filter(entry => entry.column.type === 'longtext')];
}

function focusField(panel, column) {
  const scope = panel.querySelector(column === null ? '.row-detail-body' : `[data-column="${column}"]`);
  const target = scope?.querySelector('input, textarea, .row-detail-display');
  (target ?? panel).focus();
}

function revertField(session, target) {
  const frame = target.closest?.('[data-column]');
  const field = frame && session.fields.get(Number(frame.dataset.column));
  if (!field || !isChanged(field)) return false;
  field.refocus = true;
  field.reset(field.saved);
  return true;
}

function fieldPager(session) {
  const index = session.focused.value;
  const info = session.pages.value[index];
  if (table.value.columns[index]?.type !== 'longtext' || !info) return { current: 0, count: 1, onPage: () => {} };
  return { ...info, onPage: next => session.fields.get(index)?.editor?.showPage(next) };
}

function DetailSource({ row, number }) {
  const rows = useMemo(() => [row], [row]);
  return html`<${SourceView} rows=${rows} numbers=${[number]} page=${row.id} paged=${false} />`;
}

function DetailPanel({ session, row }) {
  const panelRef = useRef(null);
  const focusSearch = useRef(!searchOpen.peek());
  useLayoutEffect(() => focusField(panelRef.current, session.column), []);
  useEffect(() => {
    if (searchOpen.value) return;
    focusSearch.current = true;
    if (document.activeElement === document.body) panelRef.current.focus();
  }, [searchOpen.value]);
  const rowNumber = dataRows.value.findIndex(item => item.id === row.id) + 1;
  if (rowNumber > 0) session.position = rowNumber - 1;
  const title = rowNumber > 0 ? t('row_detail.title', { row: rowNumber }) : t('row.detail');
  const isPopupOpen = () => Boolean(panelRef.current.querySelector('.global-popover'));
  const onKeyDownCapture = (event) => {
    if (isPopupOpen() || event.isComposing || event.defaultPrevented) return;
    if (matchesHotkey(event, 'markdown.search')) {
      event.preventDefault();
      event.stopPropagation();
      openSearch(panelRef.current);
      return;
    }
    const step = rowStep(event);
    const done = matchesHotkey(event, 'row.detail') || matchesHotkey(event, 'markdown.done');
    if (!step && !done) return;
    event.preventDefault();
    event.stopPropagation();
    if (step) stepRow(step);
    else if (!event.repeat) finish();
  };
  const onKeyDown = (event) => {
    if (isPopupOpen() || event.isComposing || event.defaultPrevented) return;
    const backward = searchOpen.peek() ? findDirection(event, false) : null;
    if (backward !== null) {
      event.preventDefault();
      findInDetail(backward);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!revertField(session, event.target)) finish();
    }
  };
  const source = detailSource.value;
  return html`
    <section class="row-detail" ref=${panelRef} role="dialog" aria-label=${title} tabIndex="-1" onKeyDownCapture=${onKeyDownCapture} onKeyDown=${onKeyDown}>
      <${DocumentToolbar}
        start=${html`<${ViewTab} icon="pencil" text=${title} note=${source ? '' : table.value.columns[session.focused.value]?.name} />`}
        pager=${!source && scrollSettings.value.paged ? fieldPager(session) : null}
        search=${searchOpen.value && html`<${SearchBar} onFind=${findInDetail} onSelect=${selectInDetail} position=${detailPosition(session, row)} flush=${flushRowDetail} autoFocus=${focusSearch.current} />`}
        searchActive=${searchOpen.value}
        onToggleSearch=${toggleSearch}
        sourceMode=${source}
        onToggleSource=${toggleDetailSource}
        convert=${false}
      >
        <${SettingsMenu} onClose=${() => panelRef.current?.focus()} />
        <${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="check" text=${t('row_detail.done')} tooltip=${t('row_detail.done_hint', { keys: hotkeyText('row.detail') })} onClick=${finish} />
      </${DocumentToolbar}>
      <div class=${`row-detail-body${source ? ' source' : ''}`}>
        ${source
    ? html`<${DetailSource} key="source" row=${row} number=${Math.max(1, rowNumber)} />`
    : orderedColumns(table.value.columns).map(({ column, index }) => html`<${fieldKinds[column.type] ?? ShortField} key=${`${index}:${column.type}:${column.name}`} session=${session} row=${row} column=${column} index=${index} value=${row.cells[index] ?? ''} />`)}
      </div>
    </section>
  `;
}

function DetailHost() {
  const session = rowDetail.value;
  const row = session && table.value.rows.find(item => item.id === session.rowId);
  useEffect(() => {
    if (!session || row) return;
    showCopyToast(t('row_detail.row_missing'));
    closeRowDetail();
  }, [session, row]);
  return row ? html`<${DetailPanel} key=${session.id} session=${session} row=${row} />` : null;
}

export function init() {
  mount(DetailHost, document.getElementById('row-detail-root'));
  effect(() => {
    document.getElementById('document-content').inert = Boolean(rowDetail.value);
  });
  effect(() => {
    const session = rowDetail.value;
    rowScope.value = session ? new Set(table.value.columns.map((_, index) => cellKey(session.rowId, index))) : null;
  });
}

export const rowDetailPanel = {
  open: openRowDetail,
  flush: flushRowDetail,
  pending: hasPendingEdits,
  close: closeRowDetail,
  find: findInDetail,
  focus: () => panelElement()?.focus({ preventScroll: true }),
  text: selectedText,
  toggleSource: toggleDetailSource,
};
