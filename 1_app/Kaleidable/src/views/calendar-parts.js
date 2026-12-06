import { html } from '@global/ui/preact.js';
import { useTooltip } from '@global/overlay/tooltip.js';
import { table, updateCells } from '../document/table.js';
import { dragRow, dropTarget, openRow, rowFields, rowTitle } from './board-data.js';
import { formatClock, isoWeekday, movedValue } from './calendar-dates.js';

export const weekdayName = (date, settings) => settings.weekdayNames[isoWeekday(date) - 1];

function moveEntry(rowId, columnIndex, day, hour) {
  const value = table.peek().rows.find(row => row.id === rowId)?.cells[columnIndex];
  const next = movedValue(value, day, hour);
  if (next !== null) updateCells([{ rowId, column: columnIndex, value: next }]);
}

export const slotTarget = (board, day, hour) => dropTarget(id => moveEntry(id, board.columnIndex, day, hour));

function ClippedText({ className, text }) {
  const ref = useTooltip(text, { onlyTruncated: true });
  return html`<span class=${className} ref=${ref}>${text}</span>`;
}

export function CalendarEntry({ item, board }) {
  const { row, entry } = item;
  const time = entry.hour === null ? '' : formatClock(board.settings.time, entry);
  const title = rowTitle(row);
  return html`
    <button type="button" class="calendar-entry" draggable="true" onDragStart=${dragRow(row)} onClick=${() => openRow(row, board.columnIndex, board.rows)}>
      <span class="calendar-entry-head">
        ${time && html`<span class="calendar-time">${time}</span>`}
        <${ClippedText} key=${title} className="calendar-clipped" text=${title} />
      </span>
      ${rowFields(row, [board.columnIndex, board.titleIndex]).map(field => html`
        <span key=${field.index} class="calendar-field">
          <span class="calendar-field-name">${field.name}</span>
          <${ClippedText} className="calendar-clipped" text=${field.value} />
        </span>
      `)}
    </button>
  `;
}
