const COLUMN_TYPES = ['text', 'longtext', 'select', 'multiselect', 'number', 'checkbox', 'date', 'duration', 'url', 'path', 'category'];
const DEFAULT_TYPE = 'text';
const OPTION_SEPARATOR = '|';
const ANNOTATION = /^([a-z]+)(?:\[([^\]]*)\])?(?:\(([\s\S]*)\))?$/;

export function parseHeaderCell(cell) {
  const text = String(cell ?? '').trim();
  for (let position = 1; position < text.length; position++) {
    if (text[position] !== ':') continue;
    const match = ANNOTATION.exec(text.slice(position + 1));
    if (!match || !COLUMN_TYPES.includes(match[1])) continue;
    const [, type, options, description] = match;
    return {
      name: text.slice(0, position).trim(),
      type,
      options: options ? options.split(OPTION_SEPARATOR).map(option => option.trim()).filter(Boolean) : [],
      description: (description || '').trim(),
    };
  }
  return { name: text, type: DEFAULT_TYPE, options: [], description: '' };
}

export function formatHeaderCell(column) {
  const type = column.type || DEFAULT_TYPE;
  const options = column.options || [];
  const description = column.description || '';
  const nameIsPlain = parseHeaderCell(column.name).name === column.name;
  if (type === DEFAULT_TYPE && options.length === 0 && !description && nameIsPlain) return column.name;
  const optionText = options.length > 0 ? `[${options.join(OPTION_SEPARATOR)}]` : '';
  const descriptionText = description ? `(${description})` : '';
  return `${column.name}:${type}${optionText}${descriptionText}`;
}

export { joinCategory, splitCategory } from '@global/config/category.js';

export function sameSegments(a, b) {
  return a.length === b.length && a.every((segment, index) => segment === b[index]);
}
