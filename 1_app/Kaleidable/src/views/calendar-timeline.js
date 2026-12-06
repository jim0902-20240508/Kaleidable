import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { HOURS_PER_DAY, dayKey, formatClock, formatDay, twoDigits } from './calendar-dates.js';
import { CalendarEntry, slotTarget, weekdayName } from './calendar-parts.js';

const HOURS = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour);

const hourLabel = (hour, settings) => formatClock(settings.time, { hour, minute: twoDigits(0) });

export function Timeline({ dates, board, today, onDay }) {
  const slot = (date, hour) => {
    const day = dayKey(date);
    const items = (board.days.get(day) ?? []).filter(item => item.entry.hour === hour);
    return html`
      <div key=${`${day}:${hour}`} class=${`calendar-slot${day === today ? ' today' : ''}`} ...${slotTarget(board, day, hour)}>
        ${items.map(item => html`<${CalendarEntry} key=${item.row.id} item=${item} board=${board} />`)}
      </div>
    `;
  };
  return html`
    <div class="calendar-timeline" style=${{ '--calendar-columns': dates.length }}>
      <div key="corner" class="calendar-weekday"></div>
      ${dates.map(date => html`
        <button type="button" key=${dayKey(date)} class="calendar-weekday calendar-link" onClick=${() => onDay(date)}>
          <span>${weekdayName(date, board.settings)}</span><span>${formatDay(board.settings.dayTitle, date)}</span>
        </button>
      `)}
      <div key="all-day" class="calendar-hour">${t('views.all_day')}</div>
      ${dates.map(date => slot(date, null))}
      ${HOURS.flatMap(hour => [
        html`<div key=${`hour:${hour}`} class="calendar-hour">${hourLabel(hour, board.settings)}</div>`,
        ...dates.map(date => slot(date, hour)),
      ])}
    </div>
  `;
}
