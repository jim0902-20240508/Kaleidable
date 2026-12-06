import { computed } from '@preact/signals';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { moveIndices } from '@global/list/sortable-list.js';
import { pathsCaseSensitive } from '@global/workspace/path-rule.js';
import { table, viewFile } from '../document/table.js';
import { fileTags, orderTags } from '../edit/cell-suggest.js';
import { createRepeatConfirm, showCopyToast } from '../environment/dom.js';
import { fileTitle, tableSettings } from '../filter/settings.js';
import { saveTagOrder, tableRules, tablesFile } from '../filter/tables.js';
import { joinMulti, splitMulti } from '../table/columns.js';

const caseOptions = () => ({ ignoreCase: !pathsCaseSensitive() });
const orders = computed(() => tableSettings.tagOrders(tableRules.value, viewFile.value, table.value.columns, caseOptions()));
const confirmedReset = createRepeatConfirm();

export const tagOrderOf = index => orders.value[index] ?? [];

export function cellTags(value, index) {
  const tags = splitMulti(value);
  const order = tagOrderOf(index);
  return order.length > 0 ? orderTags(tags, order) : tags;
}

export const editorText = (type, index, value) => (type === 'multiselect' && tagOrderOf(index).length > 0 ? joinMulti(cellTags(value, index)) : value);

const saveOrder = (index, tags) => saveTagOrder(fileTitle(viewFile.peek()), table.peek().columns[index].name, tags, caseOptions());

export function moveTags(index, moved, target, before) {
  if (!tablesFile.value) {
    showCopyToast(t('cell.order_no_file'));
    return;
  }
  const { columns, rows } = table.peek();
  const tags = orderTags([...fileTags(columns[index], rows, index), ...moved, target], tagOrderOf(index));
  const next = moveIndices(tags, new Set(moved.map(tag => tags.indexOf(tag))), tags.indexOf(target), before).items;
  if (next !== tags) saveOrder(index, next);
}

function resetTagOrder(index) {
  saveOrder(index, null);
  if (tagOrderOf(index).length > 0) saveOrder(index, []);
}

export function TagOrderHeader({ columnIndex, onReset }) {
  const custom = tagOrderOf(columnIndex).length > 0;
  const reset = () => {
    if (!confirmedReset(`${viewFile.peek()}:${columnIndex}`)) {
      showCopyToast(t('cell.order_reset_confirm'));
      return;
    }
    resetTagOrder(columnIndex);
    onReset();
  };
  return html`
    <span>${t(custom ? 'cell.order_custom' : 'cell.order_auto')}</span>
    ${custom && tablesFile.value && html`<button type="button" class="suggest-header-button" onClick=${reset}>${t('cell.order_reset')}</button>`}
  `;
}
