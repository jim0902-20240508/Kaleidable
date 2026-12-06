import { parseCsv } from '@global/config/csv.js';

const DISABLED_VALUES = ['0', 'false'];

const headerName = cell => cell.trim().replace(/:.*$/s, '');

export function enabledRecords(text, required, label) {
  const [header = [], ...rows] = parseCsv(text);
  const columns = header.map(headerName);
  const missing = required.filter(name => !columns.includes(name));
  if (missing.length > 0) throw new Error(`${label}: missing column ${missing.join(', ')}`);
  return rows.flatMap((cells, index) => {
    const record = Object.fromEntries(columns.map((name, position) => [name, (cells[position] || '').trim()]));
    if (DISABLED_VALUES.includes((record.enabled ?? '').toLowerCase())) return [];
    return [{ record, where: `${label} line ${index + 2}` }];
  });
}
