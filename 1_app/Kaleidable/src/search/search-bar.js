import { signal } from '@preact/signals';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { hotkeyText } from '@global/config/hotkeys.js';
import { commitRows, searchMatcher, searchRegex, searchText, table } from '../document/table.js';
import { showCopyToast } from '../environment/dom.js';
import { cellValue } from '../table/columns.js';
import { activeMatcher, replaceInCells } from './search.js';
import { SearchFields } from './search-fields.js';
import { currentHit, inSearchScope, rowScope, searchScope } from './highlight.js';
import { flushSourceEdits } from '../source/source-view.js';

export const searchOpen = signal(false);
const replaceText = signal('');

function closeSearch() {
  currentHit.value = null;
  searchText.value = '';
  searchOpen.value = false;
}

export function toggleSearch() {
  if (searchOpen.value) closeSearch();
  else searchOpen.value = true;
}

const SEARCH_INPUT = '.document-search input';

export function openSearch(scope) {
  searchOpen.value = true;
  requestAnimationFrame(() => scope?.querySelector(SEARCH_INPUT)?.select());
}

function targetCells() {
  const columns = table.value.columns;
  return table.value.rows
    .flatMap(row => columns.map((_, column) => ({ row, column })))
    .filter(({ row, column }) => inSearchScope(row.id, column));
}

function replacedMessage() {
  if (rowScope.value) return 'row_detail.replaced';
  return searchScope.value ? 'table.replaced_selection' : 'table.replaced_all';
}

function replaceAll(flush) {
  const matcher = activeMatcher(searchMatcher.value);
  if (!matcher || !flush()) return;
  const convert = (column, value) => cellValue.convertStored(table.value.columns[column].type, value);
  const { cellsByRow, count } = replaceInCells(targetCells(), matcher, replaceText.value, convert);
  if (count === 0) {
    showCopyToast(t('table.replace_none'));
    return;
  }
  commitRows(table.value.rows.map(row => (cellsByRow.has(row.id) ? { ...row, cells: cellsByRow.get(row.id) } : row)));
  showCopyToast(t(replacedMessage(), { count, keys: hotkeyText('edit.undo') }));
}

export function SearchBar({ onFind, onSelect, position, flush = flushSourceEdits, autoFocus = true }) {
  return html`
    <${SearchFields}
      text=${searchText.value}
      regex=${searchRegex.value}
      replacement=${replaceText.value}
      matcher=${searchMatcher.value}
      placeholder=${t('table.search_placeholder')}
      onText=${(text) => { currentHit.value = null; searchText.value = text; }}
      onRegex=${(regex) => { currentHit.value = null; searchRegex.value = regex; }}
      position=${position}
      onFind=${onFind}
      onSelect=${onSelect}
      onReplacement=${(text) => { replaceText.value = text; }}
      onReplaceAll=${() => replaceAll(flush)}
      autoFocus=${autoFocus}
      onClose=${closeSearch}
    />
  `;
}
