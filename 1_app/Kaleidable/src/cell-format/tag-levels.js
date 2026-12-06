import { computed } from '@preact/signals';
import { HIERARCHY_LEVELS } from '@global/ui/hierarchy.js';
import { table } from '../document/table.js';
import { fileTags } from '../edit/cell-suggest.js';
import { tagOrderOf } from './tag-order.js';

const levelsByColumn = computed(() => {
  const { columns, rows } = table.value;
  const orders = columns.map((_, index) => tagOrderOf(index));
  const cache = new Map();
  return (index) => {
    if (!cache.has(index)) cache.set(index, new Map(fileTags(columns[index], rows, index, orders[index]).map((tag, order) => [tag, (order % HIERARCHY_LEVELS) + 1])));
    return cache.get(index);
  };
});

export function tagLevelClass(columnIndex, tag) {
  if (window.APP_STATE?.tagLevelColors === false) return '';
  const level = levelsByColumn.value(columnIndex).get(tag);
  return level ? `tag-level-${level}` : '';
}
