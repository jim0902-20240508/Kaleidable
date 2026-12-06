import { computed, signal } from '@preact/signals';
import { searchMatcher } from '../document/table.js';
import { cellKey, selected } from '../range/select.js';

export const currentHit = signal(null);
export const batchPreview = signal(null);
export const highlightMatcher = computed(() => (batchPreview.value ? batchPreview.value.matcher : searchMatcher.value));

export const rowScope = signal(null);

export const searchScope = computed(() => rowScope.value ?? (selected.value.size > 0 ? selected.value : null));

export function inSearchScope(rowId, column) {
  const keys = batchPreview.value ? batchPreview.value.keys : searchScope.value;
  return !keys || keys.has(cellKey(rowId, column));
}
