import { effect, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { matchedHotkey } from '@global/config/hotkeys.js';
import { usePressSelection } from '@global/list/selection.js';
import { RichCellEditor, hasCellEditor } from '../../edit/rich-cell-editor.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { contextMenuState, openContextMenu } from '@global/popup/context-menu.js';
import { toggleMarker } from '../../edit/inline-markup.js';
import { findMarkup, toggleFieldMarkup } from '../../edit/markup-hotkeys.js';
import { exposeLinkAddress } from '../../environment/url-link.js';
import { selectionEdges } from '../../range/cell-selection.js';
import { DropLine, InsertLine, boundaryAt, closestEdge, lineInside } from '../../structure/insert-line.js';
import { renderCellInline } from '../render.js';
import { MATH_LAYERS } from '../math.js';
import { decodeCell, encodeCell } from './source.js';
import { HEADER, createGridState } from './state.js';
import { CellStylePanel } from './html-style.js';

const MARKERS = { 'markdown.bold': '**', 'markdown.italic': '_' };
const CLIPBOARD_EVENTS = ['copy', 'cut', 'paste'];
const KEEPS_SELECTION = `.global-context-menu, .global-tooltip, .global-dialog-layer, ${MATH_LAYERS}`;

export const tableSelection = signal(null);

function publishSelection(grid, selection) {
  if (selection) tableSelection.value = { grid, ...selection };
  else if (tableSelection.peek()?.grid === grid) tableSelection.value = null;
}

const isSingleLine = field => field.clientHeight < parseFloat(getComputedStyle(field).lineHeight) * 2;

function moveTarget(event, field, { r, c }) {
  const { selectionStart, selectionEnd, value, singleLine } = field;
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || selectionStart !== selectionEnd) return null;
  const atStart = selectionStart === 0;
  const atEnd = selectionEnd === value.length;
  if (event.key === 'ArrowUp' && (atStart || singleLine)) return { r: r - 1, c };
  if (event.key === 'ArrowDown' && (atEnd || singleLine)) return { r: r + 1, c };
  if (event.key === 'ArrowLeft' && atStart) return { step: -1 };
  if (event.key === 'ArrowRight' && atEnd) return { step: 1 };
  return null;
}

function navigation(event, readField, cell, grid) {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === 'Escape') return grid.finishEditing;
  if (event.key === 'Tab') return () => grid.step(event.shiftKey ? -1 : 1, { append: true });
  if (event.key === 'Enter' && !event.shiftKey) return () => grid.enterFrom(cell);
  const target = moveTarget(event, readField(), cell);
  if (!target) return null;
  return target.step ? () => grid.step(target.step) : () => grid.go(target.r, target.c);
}

function runCommand(event, command) {
  if (!command) return;
  event.preventDefault();
  event.stopPropagation();
  command();
}

function useCellDraft(text, cell, grid) {
  const [draft, setDraft] = useState(text);
  const value = decodeCell(encodeCell(draft)) === text ? draft : text;
  useLayoutEffect(() => {
    if (value !== draft) setDraft(value);
  }, [value]);
  const write = (next) => {
    setDraft(next);
    grid.actions.editCell(cell.r, cell.c, next);
  };
  return [value, write];
}

function RichEditor({ text, cell, grid }) {
  const [value, write] = useCellDraft(text, cell, grid);
  const onKey = (event, editor) => runCommand(event, navigation(event, editor.caret, cell, grid));
  return html`<${RichCellEditor} value=${value} caret=${cell.caret} autoFocus=${true} onChange=${write} onKey=${onKey} onBlur=${() => grid.stopEditing(cell)} />`;
}

function PlainEditor({ text, cell, grid }) {
  const fieldRef = useRef(null);
  const [value, write] = useCellDraft(text, cell, grid);

  useLayoutEffect(() => {
    const field = fieldRef.current;
    field.focus({ preventScroll: true });
    const caret = cell.caret === 'start' ? 0 : field.value.length;
    field.setSelectionRange(caret, caret);
  }, []);
  useLayoutEffect(() => {
    if (fieldRef.current.value !== value) fieldRef.current.value = value;
  }, [value]);

  const toggle = (marker) => {
    const field = fieldRef.current;
    const { from, to, insert, start, end } = toggleMarker(field.value, field.selectionStart, field.selectionEnd, marker);
    field.value = field.value.slice(0, from) + insert + field.value.slice(to);
    field.setSelectionRange(start, end);
    write(field.value);
  };
  const commandOf = (event) => {
    const markup = findMarkup(event);
    if (markup) return () => toggleFieldMarkup(fieldRef.current, markup);
    const marker = matchedHotkey(event, Object.keys(MARKERS));
    if (marker) return () => toggle(MARKERS[marker]);
    const readField = () => {
      const field = fieldRef.current;
      return { selectionStart: field.selectionStart, selectionEnd: field.selectionEnd, value: field.value, singleLine: isSingleLine(field) };
    };
    return navigation(event, readField, cell, grid);
  };
  const onKeyDown = (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    runCommand(event, commandOf(event));
  };
  const onBlur = (event) => {
    if (document.activeElement !== event.currentTarget) grid.stopEditing(cell);
  };
  return html`<textarea ref=${fieldRef} class="md-table-input" rows="1" spellcheck="false" defaultValue=${text} onInput=${event => write(event.currentTarget.value)} onKeyDown=${onKeyDown} onBlur=${onBlur}></textarea>`;
}

function CellEditor(props) {
  const [rich] = useState(hasCellEditor);
  return html`<${rich ? RichEditor : PlainEditor} ...${props} />`;
}

function matchedText({ raw, from }, matches) {
  const parts = [];
  let last = 0;
  for (const match of matches) {
    const start = Math.max(last, match.from - from);
    const end = Math.min(raw.length, match.to - from);
    if (start >= end) continue;
    parts.push(raw.slice(last, start), html`<mark class=${match.current ? 'search-match search-match-current' : 'search-match'}>${raw.slice(start, end)}</mark>`);
    last = end;
  }
  return parts.length > 0 ? [...parts, raw.slice(last)] : null;
}

function CellContent({ cell, matches }) {
  if (!cell?.raw) return html`<div class="md-table-text"></div>`;
  const marked = matchedText(cell, matches);
  if (marked) return html`<div key="matched" class="md-table-text">${marked}</div>`;
  return html`<div key="rendered" class="md-table-text" onPointerDown=${exposeLinkAddress} dangerouslySetInnerHTML=${{ __html: renderCellInline(cell.text) }}></div>`;
}

function openGridMenu(event, grid, items, { below = false } = {}) {
  event.preventDefault();
  hideTooltip();
  grid.hover.value = null;
  grid.focusRoot();
  const rect = event.currentTarget.getBoundingClientRect();
  const point = below ? { x: rect.left, y: rect.bottom } : { x: event.clientX, y: event.clientY };
  openContextMenu({ ...point, items: items() });
}

const openLineMenu = (event, grid, kind, index) => openGridMenu(event, grid, () => grid.lines[kind].items(index), { below: kind === 'column' });

function Cell({ grid, owner }) {
  const { table, matches } = grid.model.value;
  const active = grid.active.value;
  const { r, c, rs, cs } = owner;
  const position = { r, c };
  const cell = table.rows[r].cells[c];
  const Tag = cell?.tag ?? (r === HEADER ? 'th' : 'td');
  const style = table.kind === 'html' ? cell.style : { textAlign: table.aligns[c] || undefined };
  const editing = active?.r === r && active.c === c;
  const selected = grid.hasCell(position);

  const onMouseDown = (event) => {
    if (event.button !== 0 || event.target.closest('textarea')) return;
    event.preventDefault();
    grid.focusRoot();
    const modifiers = { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey };
    const isPlain = !modifiers.ctrl && !modifiers.shift;
    grid.pressed = isPlain && grid.isOnlyCell(position) ? `${r}:${c}` : null;
    if (!grid.pressed) grid.cells.clickCell(position, modifiers);
  };
  const onClick = (event) => {
    if (grid.pressed === `${r}:${c}` && !event.target.closest('a')) grid.edit(r, c);
    grid.pressed = null;
  };
  const onDblClick = (event) => {
    if (!event.target.closest('textarea, a')) grid.edit(r, c);
  };
  const menuItems = () => (r === HEADER ? grid.headerItems(position) : grid.cellItems(position));
  const onContextMenu = editing ? undefined : event => openGridMenu(event, grid, menuItems, { below: r === HEADER });
  const classes = ['md-table-cell', editing && 'editing', selected && 'selected-cell', selected && selectionEdges(owner, grid.hasCell)].filter(Boolean).join(' ');
  return html`
    <${Tag} class=${classes} data-column=${c} rowSpan=${rs} colSpan=${cs} style=${style} onMouseDown=${onMouseDown} onClick=${onClick} onDblClick=${onDblClick} onContextMenu=${onContextMenu}>
      ${editing ? html`<${CellEditor} key=${active.entry} text=${cell?.text ?? ''} cell=${active} grid=${grid} />` : html`<${CellContent} cell=${cell} matches=${matches} />`}
    </${Tag}>
  `;
}

const KINDS = {
  row: { selector: '.md-table-row-number', first: 1, start: 'top', end: 'bottom', position: 'clientY' },
  column: { selector: '.column-number', first: 0, start: 'left', end: 'right', position: 'clientX' },
};

function edgesOf(root, kind) {
  const { selector, first, start, end } = KINDS[kind];
  const rects = [...root.querySelectorAll(selector)].map(element => element.getBoundingClientRect());
  return first === 0 ? [rects[0][start], ...rects.map(rect => rect[end])] : rects.map(rect => rect[end]);
}

function lineAt(root, kind, edge) {
  const number = root.querySelector(KINDS[kind].selector).getBoundingClientRect();
  const isRow = kind === 'row';
  const x = isRow ? number.left + number.width / 2 : edge;
  const y = isRow ? edge : number.top + number.height / 2;
  return lineInside(root, { kind, x, y }, root.querySelector('table'), root.querySelector('.md-table-scroll'));
}

function findBoundary(root, kind, event, findEdge) {
  const edges = edgesOf(root, kind);
  const index = findEdge(event[KINDS[kind].position], edges);
  return index < 0 ? null : { kind, boundary: index + KINDS[kind].first, line: lineAt(root, kind, edges[index]) };
}

function nearBoundary(root, kind, event) {
  const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
  return findBoundary(root, kind, event, (position, edges) => boundaryAt(position, edges, scale));
}

function useLinePress(grid, kind, index) {
  const press = usePressSelection();
  return (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    grid.hover.value = null;
    grid.focusRoot();
    const line = grid.lines[kind];
    let indices = [];
    press(event, {
      isSelected: () => line.isSelected(index),
      click: modifiers => line.click(index, modifiers),
      onTap: (wasSelected) => {
        if (wasSelected) line.click(index);
      },
      onDragStart: () => {
        const selected = grid.selectedLines(kind);
        indices = selected.includes(index) ? selected : [index];
        document.body.classList.add('row-dragging');
      },
      onDragMove: (moveEvent) => { grid.drop.value = findBoundary(grid.root, kind, moveEvent, closestEdge); },
      onDrop: () => {
        if (grid.drop.value) grid.moveLines(kind, indices, grid.drop.value.boundary);
      },
      onEnd: () => {
        document.body.classList.remove('row-dragging');
        grid.drop.value = null;
      },
    });
  };
}

function ColumnNumber({ grid, index }) {
  const onPointerDown = useLinePress(grid, 'column', index);
  const selected = grid.lines.column.isSelected(index);
  return html`<th class=${selected ? 'column-number selected' : 'column-number'} onMouseDown=${event => event.preventDefault()} onPointerDown=${onPointerDown} onContextMenu=${event => openLineMenu(event, grid, 'column', index)}>${index + 1}</th>`;
}

function RowNumber({ grid, index }) {
  const onPointerDown = useLinePress(grid, 'row', index);
  const onContextMenu = event => openLineMenu(event, grid, 'row', index);
  if (index === HEADER) return html`<th class="md-table-row-number row-num-header" onMouseDown=${event => event.preventDefault()} onContextMenu=${onContextMenu}></th>`;
  return html`<td class="md-table-row-number row-num-cell" onMouseDown=${event => event.preventDefault()} onPointerDown=${onPointerDown} onContextMenu=${onContextMenu}><span class="row-num">${index}</span></td>`;
}

function CornerCell({ grid }) {
  const onMouseDown = (event) => {
    event.preventDefault();
    if (event.button !== 0) return;
    grid.hover.value = null;
    grid.focusRoot();
    grid.selectAll();
  };
  const onContextMenu = (event) => {
    event.preventDefault();
    hideTooltip();
    grid.focusRoot();
    grid.selectAll();
    openContextMenu({ x: event.clientX, y: event.clientY, items: grid.selectionItems() });
  };
  return html`<th class="row-num-header table-corner" onMouseDown=${onMouseDown} onContextMenu=${onContextMenu}></th>`;
}

function Lines({ grid }) {
  if (grid.drop.value) return html`<${DropLine} line=${grid.drop.value.line} />`;
  const target = grid.hover.value;
  if (!target || target.model !== grid.model.value) return null;
  const { kind, boundary, line } = target;
  const insert = () => {
    grid.hover.value = null;
    grid.insertLine(kind, boundary);
  };
  return html`<${InsertLine} key=${kind} line=${line} label=${t(`${kind}.insert`)} onInsert=${insert} />`;
}

function Row({ grid, r }) {
  const { columns } = grid.model.value.table;
  const owners = Array.from({ length: columns }, (_, c) => ({ c, owner: grid.ownerOf({ r, c }) })).filter(({ c, owner }) => owner.r === r && owner.c === c);
  return html`
    <tr class="md-table-row">
      <${RowNumber} grid=${grid} index=${r} />
      ${owners.map(({ c, owner }) => html`<${Cell} key=${c} grid=${grid} owner=${owner} />`)}
    </tr>
  `;
}

function useGridEvents(grid) {
  useEffect(() => {
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    CLIPBOARD_EVENTS.forEach(name => document.addEventListener(name, grid.onClipboard, options));
    document.addEventListener('pointerdown', (event) => {
      if (!grid.root?.contains(event.target) && !event.target.closest?.(KEEPS_SELECTION)) grid.cells.clear();
    }, options);
    const stopPublishing = effect(() => publishSelection(grid, grid.selectedSource()));
    return () => {
      events.abort();
      stopPublishing();
      publishSelection(grid, null);
    };
  }, []);
}

function TableGrid({ grid }) {
  const rootRef = useRef(null);
  const { table } = grid.model.value;
  useGridEvents(grid);
  useLayoutEffect(() => { grid.root = rootRef.current; }, []);
  useEffect(() => grid.actions.measure());

  const onPointerMove = (event) => {
    if (event.target.closest('.insert-line-button')) return;
    const kind = Object.keys(KINDS).find(name => event.target.closest(KINDS[name].selector));
    const found = kind && event.buttons === 0 && !grid.active.peek() && !contextMenuState.peek() ? nearBoundary(event.currentTarget, kind, event) : null;
    const previous = grid.hover.peek();
    if (found?.kind === previous?.kind && found?.boundary === previous?.boundary && previous?.model === grid.model.peek()) return;
    grid.hover.value = found && { ...found, model: grid.model.peek() };
  };
  const onKeyDown = (event) => {
    if (event.target !== event.currentTarget || event.isComposing || event.defaultPrevented) return;
    const command = grid.commandOf(event);
    if (!command) return;
    event.preventDefault();
    event.stopPropagation();
    grid.hover.value = null;
    command();
  };
  const hideLine = () => { grid.hover.value = null; };
  const isHtml = table.kind === 'html';
  const headed = !table.rows[HEADER].cells.some((_, c) => grid.ownerOf({ r: HEADER, c }).rs > 1);
  const rows = table.rows.map((_, r) => html`<${Row} key=${r} grid=${grid} r=${r} />`);
  const showsStyles = isHtml && grid.cells.selected.value.size > 0 && !grid.active.value;
  return html`
    <div class=${isHtml ? 'md-table html-table' : 'md-table'} ref=${rootRef} tabIndex="-1" onKeyDown=${onKeyDown} onPointerMove=${onPointerMove} onPointerLeave=${hideLine}>
      <div class="md-table-scroll" onScroll=${hideLine}>
        <table>
          <thead>
            <tr class="column-number-row">
              <${CornerCell} grid=${grid} />
              ${Array.from({ length: table.columns }, (_, c) => html`<${ColumnNumber} key=${c} grid=${grid} index=${c} />`)}
            </tr>
            ${headed && rows[HEADER]}
          </thead>
          <tbody>${headed ? rows.slice(1) : rows}</tbody>
        </table>
      </div>
      <${Lines} grid=${grid} />
      ${showsStyles && html`<${CellStylePanel} grid=${grid} headed=${headed} />`}
    </div>
  `;
}

export function mountTableGrid(element, model, actions) {
  const grid = createGridState(model, actions);
  const unmount = mount(TableGrid, element, { grid });
  return { edit: grid.edit, isEditing: grid.isEditing, update: grid.update, destroy: unmount };
}
