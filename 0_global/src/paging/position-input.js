import { html } from '../ui/preact.js';
import { t } from '../config/locales.js';
import { clampPage } from './pages.js';

export function PositionInput({ current, total, label, onSelect }) {
  const shown = () => String(current);
  const commit = (event) => {
    const input = event.currentTarget;
    const number = Number(input.value);
    if (total < 1 || input.value.trim() === '' || !Number.isInteger(number)) {
      input.value = shown();
      return;
    }
    const index = clampPage(number - 1, total);
    input.value = String(index + 1);
    onSelect(index);
  };
  const onKeyDown = (event) => {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') {
      commit(event);
      return;
    }
    event.currentTarget.value = shown();
    event.currentTarget.blur();
  };
  const onChange = (event) => {
    if (event.currentTarget.value !== shown()) commit(event);
  };
  return html`
    <span class="global-position">
      <input type="text" inputmode="numeric" class="global-position-input" value=${current} aria-label=${label} onChange=${onChange} onKeyDown=${onKeyDown} />
      <span class="global-position-total">${t('position.total', { total })}</span>
    </span>
  `;
}
