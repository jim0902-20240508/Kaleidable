import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { LabeledButton } from '@global/ui/icons.js';
import { hotkeyText, matchesHotkey } from '@global/config/hotkeys.js';
import { SearchInput } from '@global/list/search-input.js';
import { PositionInput } from '@global/paging/position-input.js';
import { activeMatcher } from './search.js';
import { TOOLBAR_TOOLTIP } from './toolbar.js';

const ignoreComposingKeys = event => event.isComposing && event.stopPropagation();

export function findDirection(event, inSearchInput) {
  if (matchesHotkey(event, 'markdown.find_previous')) return true;
  if (matchesHotkey(event, 'markdown.find_next')) return false;
  return inSearchInput && event.key === 'Enter' && !event.ctrlKey && !event.metaKey ? event.shiftKey : null;
}

export function SearchFields({ text, regex, replacement, matcher, position, placeholder, inputRef, autoFocus = true, onText, onRegex, onFind, onSelect, onReplacement, onReplaceAll, onClose }) {
  const onReplaceKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') onReplaceAll();
    else if (event.key === 'Escape') onClose();
  };
  const onSearchKeyDown = (event) => {
    const backward = findDirection(event, Boolean(event.target.closest?.('.document-search')));
    if (backward === null) return;
    event.preventDefault();
    event.stopPropagation();
    onFind(backward);
  };
  const stepButton = (backward, icon, label, id) => html`<${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon=${icon} text=${t(label)} tooltip=${t('table.search_step_hint', { label: t(label), keys: hotkeyText(id) })} disabled=${!activeMatcher(matcher)} onClick=${() => onFind(backward)} />`;
  return html`
    <div class="document-search-bar" onKeyDownCapture=${ignoreComposingKeys} onKeyDown=${onSearchKeyDown}>
      <${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="regex" text=${t('table.search_regex')} active=${regex} onClick=${() => onRegex(!regex)} />
      <${SearchInput} className=${`document-search${matcher?.invalid ? ' invalid' : ''}`} value=${text} placeholder=${placeholder} inputRef=${inputRef} autoFocus=${autoFocus} onInput=${onText} onEscape=${onClose} />
      ${text !== '' && position && html`<${PositionInput} ...${position} label=${t('table.search_position')} onSelect=${onSelect} />`}
      ${stepButton(true, 'chevronUp', 'table.search_previous', 'markdown.find_previous')}
      ${stepButton(false, 'chevronDown', 'table.search_next', 'markdown.find_next')}
      <input class="text-input document-replace" value=${replacement} placeholder=${t('table.replace_placeholder')} spellcheck=${false} onInput=${event => onReplacement(event.currentTarget.value)} onKeyDown=${onReplaceKeyDown} />
      <${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="replaceAll" text=${t('table.replace_all')} disabled=${!activeMatcher(matcher)} onClick=${onReplaceAll} />
    </div>
  `;
}
