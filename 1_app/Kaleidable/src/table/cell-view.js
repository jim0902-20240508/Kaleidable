import { computed } from '@preact/signals';
import { html } from '@global/ui/preact.js';
import { CardList } from '@global/controls/card.js';
import { HIERARCHY_LEVELS } from '@global/ui/hierarchy.js';
import { pathsCaseSensitive } from '@global/workspace/path-rule.js';
import { cellFormat, compileFormats, tagFormats } from '../cell-format/cell-formats.js';
import { formatRules } from '../cell-format/formats.js';
import { tagLevelClass } from '../cell-format/tag-levels.js';
import { cellTags } from '../cell-format/tag-order.js';
import { table, view, viewFile } from '../document/table.js';
import { toggleCheckbox } from '../edit/cell.js';
import { openFilePath } from '../environment/path-link.js';
import { renderCell } from '../markdown/render.js';
import { selectedCells } from '../range/select.js';
import { SAFE_LINK, isValidValue } from '../schema/check.js';
import { formatDisplay } from '../schema/display.js';
import { joinCategory, splitCategory } from '../schema/parse.js';
import { highlightMatcher, inSearchScope } from '../search/highlight.js';
import { activeMatcher } from '../search/search.js';
import { isChecked, isTagType } from './columns.js';

export const compiledFormats = computed(() => compileFormats(formatRules.value, { path: viewFile.value, columns: table.value.columns, ignoreCase: !pathsCaseSensitive() }));
export const rowCellFormat = (row, columnIndex) => cellFormat(compiledFormats.value, row, columnIndex);
export const levelClass = depth => `level-${Math.min(HIERARCHY_LEVELS, Math.max(1, depth))}`;
export const isMarkdownType = type => type === 'text' || type === 'longtext';
export const isRepeatedCategory = (column, row, prevRow, columnIndex) => column.type === 'category' && Boolean(prevRow) && (prevRow.cells[columnIndex] ?? '') === (row.cells[columnIndex] ?? '');

function textParts(text, active) {
  const matcher = active ? activeMatcher(highlightMatcher.value) : null;
  return matcher ? matcher.segments(text) : [{ text, match: false }];
}

const markParts = parts => parts.map(part => (part.match ? html`<mark class="search-match">${part.text}</mark>` : part.text));

const highlighted = (text, active) => markParts(textParts(text, active));

const hasMatch = (text, active) => active && Boolean(activeMatcher(highlightMatcher.value)?.segments(text).some(part => part.match));

function sliceParts(parts, start, end) {
  let position = 0;
  return parts.flatMap((part) => {
    const text = part.text.slice(Math.max(0, start - position), Math.max(0, end - position));
    position += part.text.length;
    return text ? [{ ...part, text }] : [];
  });
}

function categoryValue(value, highlight) {
  const segments = splitCategory(value);
  if (segments.length === 0) return null;
  const parts = textParts(joinCategory(segments), highlight);
  let position = 0;
  const colored = (text, className) => {
    const start = position;
    position += text.length;
    return html`<span class=${className}>${markParts(sliceParts(parts, start, position))}</span>`;
  };
  return html`
    <span class="category-value">${segments.flatMap((segment, index) => [
      index > 0 && colored('/', 'category-separator'),
      colored(joinCategory([segment]), levelClass(index + 1)),
    ])}</span>
  `;
}

export function cellDisplay(row, columnIndex, prevRow = null) {
  const column = table.value.columns[columnIndex];
  const value = row.cells[columnIndex] ?? '';
  if (column.type === 'checkbox') {
    const matched = hasMatch(value, inSearchScope(row.id, columnIndex));
    return html`<input type="checkbox" class=${`cell-checkbox${matched ? ' search-match' : ''}`} checked=${isChecked(value)} onClick=${(event) => { event.stopPropagation(); toggleCheckbox(row, columnIndex, selectedCells()); }} onDblClick=${event => event.stopPropagation()} />`;
  }
  if (value === '') return null;
  const highlight = inSearchScope(row.id, columnIndex);
  if (column.type === 'url') return SAFE_LINK.test(value) ? html`<a data-url=${value} target="_blank" rel="noopener">${highlighted(value, highlight)}</a>` : highlighted(value, highlight);
  if (column.type === 'path') return html`<a role="link" onClick=${() => openFilePath(value)}>${highlighted(value, highlight)}</a>`;
  if (column.type === 'category') {
    if (isRepeatedCategory(column, row, prevRow, columnIndex)) return null;
    return categoryValue(value, highlight);
  }
  if (isTagType(column.type)) return html`<${CardList} items=${cellTags(value, columnIndex)} itemClass=${tag => [tagLevelClass(columnIndex, tag), ...tagFormats.classes(tagFormats.match(compiledFormats.value, row, columnIndex, tag))].join(' ')} renderItem=${tag => highlighted(tag, highlight)} />`;
  const markup = isMarkdownType(column.type) && !hasMatch(value, highlight) ? renderCell(value) : null;
  if (markup) return html`<span key="markdown" class="cell-text cell-markdown" dangerouslySetInnerHTML=${{ __html: markup }}></span>`;
  const shown = isValidValue(column.type, value) ? formatDisplay(column.type, value, view.value.display[columnIndex]) : value;
  return html`<span key="text" class="cell-text">${highlighted(shown, highlight)}</span>`;
}
