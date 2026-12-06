import { enabledRecords } from '../config/rule-records.js';
import { DAYS_PER_WEEK } from './calendar-dates.js';

const PATTERNS = ['year', 'month', 'week', 'day', 'time'];
const COLUMNS = ['name', 'weekdays', ...PATTERNS, 'enabled'];

let formats = [];

export function parseCalendarFormats(text, label = 'calendar-formats.csv') {
  return enabledRecords(text, COLUMNS, label).map(({ record, where }) => {
    const empty = ['name', ...PATTERNS].find(column => !record[column]);
    if (empty) throw new Error(`${where}: empty ${empty}`);
    const weekdayNames = record.weekdays.split(';').map(item => item.trim()).filter(Boolean);
    if (weekdayNames.length !== DAYS_PER_WEEK) throw new Error(`${where}: weekdays needs ${DAYS_PER_WEEK} names`);
    return {
      name: record.name,
      weekdayNames,
      yearTitle: record.year,
      monthTitle: record.month,
      weekTitle: record.week,
      dayTitle: record.day,
      time: record.time,
    };
  });
}

export function initCalendarFormats(list) {
  formats = (list ?? []).filter((format, index) => list.findIndex(item => item.name === format.name) === index);
}

export const calendarFormats = () => formats;

export const calendarFormat = name => formats.find(format => format.name === name) ?? formats[0];
