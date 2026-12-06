import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { contextMenuState } from '@global/popup/context-menu.js';
import { useDismiss } from '@global/popup/dismiss.js';
import { moveFloating, placeFloating } from '@global/overlay/floating.js';
import { getTooltipConfig, hideTooltip, isTruncated, truncationTargets } from '@global/overlay/tooltip.js';
import { table, updateCells, viewFile } from '../document/table.js';
import { CellInput, applyTextHotkey, changedValue, editing, unifyLineBreaks } from '../edit/cell.js';
import { MATH_LAYERS } from '../markdown/math.js';
import { isValidValue } from '../schema/check.js';

const READ_ONLY_TYPES = ['checkbox', 'select', 'multiselect'];
const OWN_LAYERS = `.global-context-menu, .global-popover, .global-tooltip, .cm-tooltip, ${MATH_LAYERS}`;
const SIDES = ['right', 'left', 'below', 'above'];
const LEAVE_DELAY_MS = 150;

const shown = signal(null);
let panel = null;
let pendingKey = '';
let openTimer = 0;
let closeTimer = 0;

export const hoverEditable = type => window.APP_STATE?.editableTooltip === true && !READ_ONLY_TYPES.includes(type);

const isBusy = () => Boolean(panel?.contains(document.activeElement) || document.activeElement?.closest(MATH_LAYERS) || contextMenuState.peek());

function cancelOpen() {
  clearTimeout(openTimer);
  pendingKey = '';
}

function dismissWindow() {
  clearTimeout(closeTimer);
  shown.value = null;
}

function commit() {
  const current = shown.peek();
  dismissWindow();
  if (!current || current.draft === current.original || viewFile.peek() !== current.path) return;
  const row = table.peek().rows.find(item => item.id === current.rowId);
  const type = table.peek().columns[current.column]?.type;
  if (!row || !type) return;
  const value = changedValue(type, row.cells[current.column], current.draft);
  updateCells([{ rowId: current.rowId, column: current.column, value }]);
}

function scheduleClose() {
  cancelOpen();
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    if (!isBusy()) commit();
  }, Math.max(LEAVE_DELAY_MS, getTooltipConfig().hideDelay));
}

function open({ cell, row, columnIndex, key }, options) {
  pendingKey = '';
  if (!cell.isConnected || editing.peek() || isBusy()) return;
  commit();
  const onlyTruncated = options.onlyTruncated ?? getTooltipConfig().onlyTruncated;
  if (onlyTruncated && !truncationTargets(cell, options).some(isTruncated)) return;
  hideTooltip();
  const type = table.peek().columns[columnIndex].type;
  const original = row.cells[columnIndex] ?? '';
  const draft = type === 'longtext' ? unifyLineBreaks(original) : original;
  shown.value = { key, cell, rowId: row.id, column: columnIndex, path: viewFile.peek(), original: draft, draft };
}

function enter(found, options, event) {
  if (event.ctrlKey || event.metaKey || editing.peek() || contextMenuState.peek()) return;
  if (shown.peek()?.key === found.key) {
    clearTimeout(closeTimer);
    return;
  }
  if (pendingKey === found.key || isBusy()) return;
  cancelOpen();
  if ((found.row.cells[found.columnIndex] ?? '') === '') return;
  pendingKey = found.key;
  openTimer = setTimeout(() => open(found, options), getTooltipConfig().showDelay);
}

export const hoverEditor = { enter, leave: scheduleClose, commit };

function Window({ current }) {
  const ref = useRef(null);
  const contentRef = useRef(null);
  const column = table.value.columns[current.column];

  const place = () => {
    const element = ref.current;
    if (!element || !current.cell.isConnected) return;
    moveFloating(element, (size, viewport) => placeFloating(current.cell.getBoundingClientRect(), size, viewport, { sides: SIDES }));
  };
  useLayoutEffect(() => {
    panel = ref.current;
    place();
    const observer = new ResizeObserver(place);
    observer.observe(contentRef.current);
    return () => {
      observer.disconnect();
      panel = null;
    };
  }, []);
  useDismiss(true, {
    isInside: path => path.includes(ref.current) || path.some(node => node?.matches?.(OWN_LAYERS)),
    onDismiss: commit,
  });
  useEffect(() => {
    const onScroll = (event) => {
      if (!ref.current?.contains(event.target) && !isBusy()) commit();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, []);

  const change = draft => (shown.value = { ...shown.peek(), draft });
  const finishByKey = (event) => {
    const breaksLine = column.type === 'longtext' && event.shiftKey;
    const commits = event.key === 'Tab' || (event.key === 'Enter' && !breaksLine && !event.ctrlKey && !event.metaKey);
    if (!commits && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (commits) commit();
    else dismissWindow();
  };
  const onInputKey = (event) => {
    if (!event.isComposing && !applyTextHotkey(event, column.type)) finishByKey(event);
  };
  const saveFirst = (event) => {
    if (matchesHotkey(event, 'file.save')) commit();
  };
  const keepInside = (event) => {
    if (!matchesHotkey(event, 'file.save')) event.stopPropagation();
  };
  const stop = event => event.stopPropagation();
  const valid = isValidValue(column.type, current.draft);

  return html`
    <div class="cell-hover-editor" ref=${ref} role="dialog" onMouseEnter=${() => clearTimeout(closeTimer)} onMouseLeave=${scheduleClose} onKeyDownCapture=${saveFirst} onKeyDown=${keepInside} onMouseDown=${stop} onPointerDown=${stop} onClick=${stop} onDblClick=${stop} onContextMenu=${stop}>
      <div ref=${contentRef}>
        ${!valid && html`<div key="error" class="cell-tooltip-error">${t('cell_check.invalid_value', { type: t(`column.type_${column.type}`) })}</div>`}
        <div key="input" class="cell-hover-input">
          <${CellInput} column=${column} columnIndex=${current.column} value=${current.draft} onChange=${change} inputProps=${{ onKeyDown: onInputKey }} rich=${{ onKey: finishByKey, isolated: false }} />
        </div>
      </div>
    </div>
  `;
}

export function HoverEditorHost() {
  const current = shown.value;
  const editingCell = editing.value;
  useEffect(() => {
    if (editingCell) commit();
  }, [editingCell]);
  useEffect(() => () => {
    cancelOpen();
    commit();
  }, []);
  if (!current || !table.value.columns[current.column]) return null;
  return html`<${Window} key=${current.key} current=${current} />`;
}
