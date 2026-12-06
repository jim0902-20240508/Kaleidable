import { useRef, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { LabeledButton } from '@global/ui/icons.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { Popover } from '@global/popup/popover.js';
import { FormatPanel } from '../cell-format/format-panel.js';
import { view } from '../document/table.js';
import { TOOLBAR_TOOLTIP } from '../search/toolbar.js';
import { activeFilters, activeRules } from '../table/rows.js';
import { FieldsPanel, GroupPanel } from './fields-panel.js';
import { RulesPanel } from './panel.js';

const RULES = 'rules';
const FORMATS = 'formats';
const FIELDS = 'fields';
const GROUP = 'group';
const PANELS = { [RULES]: RulesPanel, [FORMATS]: FormatPanel, [FIELDS]: FieldsPanel, [GROUP]: GroupPanel };

export function SettingsMenu({ onClose }) {
  const anchorRef = useRef(null);
  const [panel, setPanel] = useState(null);
  const ruling = activeFilters(view.value.filters).length > 0 || activeRules(view.value.sorts).length > 0;
  const openMenu = (event) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    openContextMenu({
      x: left,
      y: bottom,
      items: [
        { icon: 'funnel', text: t('table.rules'), onSelect: () => setPanel(RULES) },
        { icon: 'pencil', text: t('table.formats'), onSelect: () => setPanel(FORMATS) },
        { icon: 'list', text: t('table.fields'), onSelect: () => setPanel(FIELDS) },
        { icon: 'folderTree', text: t('table.group'), onSelect: () => setPanel(GROUP) },
      ],
    });
  };
  const close = () => {
    setPanel(null);
    onClose?.();
  };
  return html`
    <span key="anchor" class="rules-anchor" ref=${anchorRef}>
      <${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="settings" text=${t('document.settings')} active=${Boolean(panel) || ruling} onClick=${openMenu} />
    </span>
    <${Popover} key="panel" open=${Boolean(panel)} anchorRef=${anchorRef} onClose=${close} className=${`rules-popover${panel === FORMATS ? ' format-popover' : ''}`}>
      ${panel && html`<${PANELS[panel]} />`}
    </${Popover}>
  `;
}
