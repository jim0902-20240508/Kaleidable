import { cellValue } from '../../table/columns.js';

const isNumber = value => value.trim() === '' || Number.isFinite(cellValue.toNumber('number', value));

export function sortedRowsBy(columns, direction) {
  const sign = direction === 'desc' ? -1 : 1;
  const keys = columns.map(values => ({ values, type: values.every(isNumber) ? 'number' : 'text' }));
  const count = columns[0]?.length ?? 0;
  const compare = (a, b) => keys.reduce((result, { values, type }) => result || cellValue.compare(type, values[a], values[b]), 0);
  const order = Array.from({ length: count }, (_, index) => index).sort((a, b) => sign * compare(a, b) || a - b);
  return [0, ...order.map(index => index + 1)];
}

export const sortedRows = (values, direction) => sortedRowsBy([values], direction);
