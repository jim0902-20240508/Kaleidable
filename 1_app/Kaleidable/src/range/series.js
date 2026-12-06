import { cellValue } from '../table/columns.js';
import { dateValue } from '../schema/values.js';

const DAY = 86400000;
const HOUR = 3600000;
const NUMBER_PRECISION = 1e10;

const formatNumber = number => String(Math.round(number * NUMBER_PRECISION) / NUMBER_PRECISION);

function arithmetic(type, sources) {
  if (!cellValue.isNumeric(type) || sources.length === 0) return null;
  const numbers = sources.map(value => cellValue.toNumber(type, value));
  if (!numbers.every(Number.isFinite)) return null;
  const kinds = type === 'date' ? sources.map(dateValue.kind) : [];
  if (kinds.some(item => !item)) return null;
  const kind = kinds.every(item => item === 'time') ? 'time' : kinds.includes('datetime') ? 'datetime' : 'date';
  const single = type !== 'date' ? 1 : kind === 'time' ? HOUR : DAY;
  const step = numbers.length > 1 ? (numbers[numbers.length - 1] - numbers[0]) / (numbers.length - 1) : single;
  const format = type === 'date' ? time => dateValue.format(time, kind) : formatNumber;
  return index => format(numbers[numbers.length - 1] + step * (index + 1));
}

export function seriesValues(type, sources, count) {
  const next = arithmetic(type, sources) || (index => sources[index % sources.length] ?? '');
  return Array.from({ length: count }, (_, index) => next(index));
}
