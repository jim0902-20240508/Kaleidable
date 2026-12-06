import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { table } from '../document/table.js';
import { SettingsMenu } from '../filter/settings-menu.js';
import { DocumentToolbar } from '../search/toolbar.js';
import { boardColumn, eligibleColumns } from './board-data.js';
import { CalendarView } from './calendar.js';
import { GalleryView } from './gallery.js';
import { KanbanView } from './kanban.js';
import { setViewColumn } from './state.js';
import { ViewTabs } from './tabs.js';

const BOARDS = {
  calendar: { Component: CalendarView, columnLabel: 'views.date_column' },
  gallery: { Component: GalleryView, columnLabel: 'views.title_column' },
  kanban: { Component: KanbanView, columnLabel: 'views.group_column' },
};

function columnItem(viewId) {
  const board = BOARDS[viewId];
  if (!board) return [];
  const current = boardColumn(viewId)?.index;
  return [{
    icon: 'table',
    text: t(board.columnLabel),
    submenu: eligibleColumns(viewId).map(({ column, index }) => ({ text: column.name, current: index === current, onSelect: () => setViewColumn(viewId, column.name) })),
  }];
}

export function ViewPage({ id }) {
  const board = BOARDS[id];
  table.value;
  return html`
    <div class="view-page">
      <${DocumentToolbar}
        start=${html`<${ViewTabs} />`}
        extraItems=${columnItem(id)}
      >
        <${SettingsMenu} />
      </${DocumentToolbar}>
      <${board.Component} key=${id} />
    </div>
  `;
}
