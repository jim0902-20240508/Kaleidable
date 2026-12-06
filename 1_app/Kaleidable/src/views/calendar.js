import { useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { LabeledButton } from '@global/ui/icons.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { activePath } from '../tabs/active.js';
import { boardColumn, shownRows } from './board-data.js';
import { CALENDAR_MODES, DAYS_PER_WEEK, MONTHS_PER_YEAR, dayKey, entriesByDay, formatDay, formatWeek, monthDays, shiftDate, weekDays } from './calendar-dates.js';
import { calendarFormat, calendarFormats } from './calendar-formats.js';
import { CalendarEntry, slotTarget, weekdayName } from './calendar-parts.js';
import { Timeline } from './calendar-timeline.js';
import { setCalendarFormat, viewsOf } from './state.js';

const STORAGE_PREFIX = 'kaleidable_calendar:';

const calendarSettings = () => window.APP_STATE.calendar;

function openFormatMenu(event, chosen) {
  event.preventDefault();
  const choices = calendarFormats().map(({ name }) => ({ text: name, current: name === chosen, onSelect: () => setCalendarFormat(name) }));
  openContextMenu({ x: event.clientX, y: event.clientY, items: [{ icon: 'calendar', text: t('views.calendar_format'), submenu: choices }] });
}

function savedMode() {
  const saved = localStorage.getItem(STORAGE_PREFIX + activePath.peek());
  return [saved, calendarSettings().mode].find(mode => CALENDAR_MODES.includes(mode)) ?? 'month';
}

const weekdayHeader = (dates, settings) => dates.slice(0, DAYS_PER_WEEK).map(date => html`<div key=${`weekday:${date.getDay()}`} class="calendar-weekday">${weekdayName(date, settings)}</div>`);

function MonthGrid({ shown, board, today }) {
  const dates = monthDays(shown, calendarSettings().weekStart);
  return html`
    <div class="calendar-grid">
      ${weekdayHeader(dates, board.settings)}
      ${dates.map((date) => {
        const day = dayKey(date);
        return html`
          <div key=${day} class=${`calendar-day${date.getMonth() === shown.getMonth() ? '' : ' outside'}${day === today ? ' today' : ''}`} ...${slotTarget(board, day)}>
            <div class="calendar-number">${date.getDate()}</div>
            ${(board.days.get(day) ?? []).map(item => html`<${CalendarEntry} key=${item.row.id} item=${item} board=${board} />`)}
          </div>
        `;
      })}
    </div>
  `;
}

function MiniMonth({ month, board, today, onDay, onMonth }) {
  const dates = monthDays(month, calendarSettings().weekStart);
  const cell = (date) => {
    const day = dayKey(date);
    if (date.getMonth() !== month.getMonth()) return html`<span key=${day}></span>`;
    const classes = `calendar-mini-day${board.days.has(day) ? ' busy' : ''}${day === today ? ' today' : ''}`;
    return html`<button type="button" key=${day} class=${classes} onClick=${() => onDay(date)}>${date.getDate()}</button>`;
  };
  return html`
    <section class="calendar-mini">
      <button type="button" class="calendar-mini-title calendar-link" onClick=${() => onMonth(month)}>${formatDay(board.settings.monthTitle, month)}</button>
      <div class="calendar-mini-grid">${weekdayHeader(dates, board.settings)}${dates.map(cell)}</div>
    </section>
  `;
}

function YearGrid({ shown, ...props }) {
  return html`
    <div class="calendar-year">
      ${Array.from({ length: MONTHS_PER_YEAR }, (_, index) => html`<${MiniMonth} key=${index} month=${new Date(shown.getFullYear(), index, 1)} ...${props} />`)}
    </div>
  `;
}

function titleOf(mode, shown, settings) {
  if (mode === 'week') return formatWeek(settings.weekTitle, shown, settings.weekStart);
  return formatDay(settings[`${mode}Title`], shown);
}

export function CalendarView() {
  const [shown, setShown] = useState(() => new Date());
  const [mode, setMode] = useState(savedMode);
  const chosen = boardColumn('calendar');
  if (!chosen) return html`<div class="board-empty">${t('views.need_date')}</div>`;
  const rows = shownRows();
  const settings = { ...calendarSettings(), ...calendarFormat(viewsOf(activePath.value).calendarFormat) };
  const board = { columnIndex: chosen.index, titleIndex: boardColumn('gallery')?.index, rows, days: entriesByDay(rows, chosen.index), settings };
  const today = dayKey(new Date());
  const choose = (next, date = shown) => {
    localStorage.setItem(STORAGE_PREFIX + activePath.peek(), next);
    setMode(next);
    setShown(date);
  };
  const openDay = date => choose('day', date);
  const step = (key, icon, direction) => html`<${LabeledButton} class="board-button" icon=${icon} text=${t(key)} onClick=${() => setShown(current => shiftDate(current, mode, direction))} />`;
  const body = () => {
    if (mode === 'year') return html`<${YearGrid} shown=${shown} board=${board} today=${today} onDay=${openDay} onMonth=${month => choose('month', month)} />`;
    if (mode === 'month') return html`<${MonthGrid} shown=${shown} board=${board} today=${today} />`;
    const dates = mode === 'week' ? weekDays(shown, calendarSettings().weekStart) : [shown];
    return html`<${Timeline} dates=${dates} board=${board} today=${today} onDay=${openDay} />`;
  };
  return html`
    <div class="calendar-view" onContextMenu=${event => openFormatMenu(event, settings.name)}>
      <div class="calendar-header">
        <span class="calendar-title">${titleOf(mode, shown, settings)}</span>
        <span class="calendar-modes">
          ${CALENDAR_MODES.map(name => html`<button type="button" key=${name} class=${`board-button${name === mode ? ' active' : ''}`} aria-pressed=${name === mode ? 'true' : 'false'} onClick=${() => choose(name)}>${t(`views.mode_${name}`)}</button>`)}
        </span>
        ${step('views.previous', 'arrowLeft', -1)}
        <button type="button" class="board-button" onClick=${() => setShown(new Date())}>${t('views.today')}</button>
        ${step('views.next', 'arrowRight', 1)}
      </div>
      ${body()}
    </div>
  `;
}
