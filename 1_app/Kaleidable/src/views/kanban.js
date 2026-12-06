import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { pathsCaseSensitive } from '@global/workspace/path-rule.js';
import { table, updateCells } from '../document/table.js';
import { tableSettings } from '../filter/settings.js';
import { tableRules } from '../filter/tables.js';
import { checkboxValue, isChecked } from '../table/columns.js';
import { activePath } from '../tabs/active.js';
import { boardColumn, dragRow, dropTarget, openRow, rowTitle, shownRows } from './board-data.js';

const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });

const groupValue = (column, row, index) => (column.type === 'checkbox' ? checkboxValue(isChecked(row.cells[index])) : String(row.cells[index] ?? '').trim());

function groupsOf(column, index, rows) {
  if (column.type === 'checkbox') {
    return [{ value: checkboxValue(false), label: t('views.unchecked') }, { value: checkboxValue(true), label: t('views.checked') }];
  }
  const ordered = tableSettings.tagOrders(tableRules.value, activePath.value, table.value.columns, { ignoreCase: !pathsCaseSensitive() })[index] ?? [];
  const used = rows.map(row => groupValue(column, row, index)).filter(Boolean).sort(collator.compare);
  const values = [...new Set([...ordered, ...(column.options ?? []), ...used])];
  return [{ value: '', label: t('views.empty_group') }, ...values.map(value => ({ value, label: value }))];
}

export function KanbanView() {
  const chosen = boardColumn('kanban');
  if (!chosen) return html`<div class="board-empty">${t('views.need_group')}</div>`;
  const { column, index } = chosen;
  const rows = shownRows();
  const move = value => rowId => updateCells([{ rowId, column: index, value }]);
  return html`
    <div class="kanban-view">
      ${groupsOf(column, index, rows).map((group) => {
        const members = rows.filter(row => groupValue(column, row, index) === group.value);
        return html`
          <section key=${group.value} class="kanban-group" ...${dropTarget(move(group.value))}>
            <header class="kanban-title"><span>${group.label}</span><span class="kanban-count">${members.length}</span></header>
            <div class="kanban-cards">
              ${members.map(row => html`<button type="button" key=${row.id} class="board-card" draggable="true" onDragStart=${dragRow(row)} onClick=${() => openRow(row, index, rows)}>${rowTitle(row)}</button>`)}
            </div>
          </section>
        `;
      })}
    </div>
  `;
}
