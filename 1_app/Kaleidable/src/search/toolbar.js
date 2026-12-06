import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { Icon, LabeledButton } from '@global/ui/icons.js';
import { Pager } from '@global/paging/pager.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { REPLACE_COMMANDS, commandItems } from '../environment/commands.js';
import { moreItems } from '../environment/more-items.js';

export const TOOLBAR_TOOLTIP = { below: true };

export function ViewTab({ icon, text, note }) {
  return html`
    <div class="view-tabs" role="tablist">
      <button type="button" class="view-tab active" role="tab" aria-selected="true">
        <span class="view-tab-label"><${Icon} name=${icon} /><span>${text}</span></span>
      </button>
      ${note && html`<span class="view-note">${note}</span>`}
    </div>
  `;
}

export function DocumentToolbar({ start, pager, search, searchActive = false, onToggleSearch, sourceMode = false, onToggleSource, extraItems = [], convert = true, disabled = false, children }) {
  const openMore = (event) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    openContextMenu({
      x: left,
      y: bottom,
      items: [
        ...(onToggleSearch ? [{ icon: 'search', text: t('markdown.search'), command: 'markdown.search', onSelect: onToggleSearch }, ...commandItems(REPLACE_COMMANDS)] : []),
        onToggleSource && { icon: 'code', text: t('source.toggle'), command: 'view.toggle_source', current: sourceMode, onSelect: onToggleSource },
        ...extraItems,
        { separator: true },
        ...(convert ? moreItems() : []),
      ],
    });
  };
  return html`
    <div class="document-toolbar">
      ${start}
      <div class="document-actions">
        ${pager && html`<span key="pager" class="document-pager"><${Pager} ...${pager} /></span>`}
        ${search}
        <${LabeledButton} key="more" class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="ellipsis" text=${t('outline.more')} active=${searchActive || sourceMode} disabled=${disabled} onClick=${openMore} />
        ${children}
      </div>
    </div>
  `;
}
