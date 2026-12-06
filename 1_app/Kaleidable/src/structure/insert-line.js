import { html } from '@global/ui/preact.js';
import { Icon } from '@global/ui/icons.js';
import { hideTooltip, useTooltip } from '@global/overlay/tooltip.js';
import { nearestBoundary } from './boundary.js';

const TOLERANCE = 6;

export const boundaryAt = (position, edges, scale = 1) => nearestBoundary(position, edges, TOLERANCE * scale);

export const closestEdge = (position, edges) => nearestBoundary(position, edges, Infinity);

export function lineInside(root, { kind, x, y }, table, view) {
  const rootRect = root.getBoundingClientRect();
  const scale = rootRect.width / root.offsetWidth || 1;
  const tableRect = table.getBoundingClientRect();
  const viewRect = view.getBoundingClientRect();
  const end = kind === 'row' ? Math.min(tableRect.right, viewRect.right) - x : Math.min(tableRect.bottom, viewRect.bottom) - y;
  return { kind, left: (x - rootRect.left) / scale, top: (y - rootRect.top) / scale, length: end / scale };
}

const lineStyle = ({ left, top, length }) => ({ left: `${left}px`, top: `${top}px`, '--insert-line-length': `${length}px` });

export const DropLine = ({ line }) => html`<div class=${`insert-line insert-line-${line.kind}`} style=${lineStyle(line)}></div>`;

export function InsertLine({ line, label, onInsert }) {
  const buttonRef = useTooltip(label);
  const insert = (event) => {
    event.stopPropagation();
    hideTooltip();
    onInsert();
  };
  const keepFocus = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return html`
    <div class=${`insert-line insert-line-${line.kind}`} style=${lineStyle(line)}>
      <button type="button" class="insert-line-button" tabIndex="-1" ref=${buttonRef} aria-label=${label} onPointerDown=${keepFocus} onMouseDown=${keepFocus} onClick=${insert} onDblClick=${keepFocus}>
        <${Icon} name="plus" />
      </button>
    </div>
  `;
}
