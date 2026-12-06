import { useEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { t } from '../config/locales.js';
import { Icon } from '../ui/icons.js';
export { default as searchInputCss } from './search-input.css';

export function SearchInput({ value, onInput, placeholder = '', onEscape, inputRef, autoFocus = false, className = '' }) {
  const ownRef = useRef(null);
  const fieldRef = inputRef || ownRef;
  useEffect(() => {
    if (autoFocus) fieldRef.current?.focus();
  }, []);
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (value) onInput('');
    else onEscape?.();
  };
  return html`
    <div class=${`search-input ${className}`.trim()}>
      <span class="search-input-icon"><${Icon} name="search" /></span>
      <input
        class="search-input-field"
        type="text"
        ref=${fieldRef}
        value=${value}
        placeholder=${placeholder}
        autocomplete="off"
        onInput=${event => onInput(event.currentTarget.value)}
        onKeyDown=${onKeyDown}
      />
      ${value && html`
        <button type="button" class="search-input-clear" aria-label=${t('search.clear')} onClick=${() => onInput('')}>
          <${Icon} name="x" />
        </button>
      `}
    </div>
  `;
}
