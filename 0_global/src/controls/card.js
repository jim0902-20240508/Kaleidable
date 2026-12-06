import { html } from '../ui/preact.js';
import { Icon } from '../ui/icons.js';
export { default as cardCss } from './card.css';

export function Card({ as = 'span', active = false, placeholder = false, invalid = false, compact = false, icon, checked, className = '', children, ...rest }) {
  const classes = [
    'global-card',
    as === 'button' && 'is-interactive',
    active && 'active',
    placeholder && 'is-placeholder',
    invalid && 'is-invalid',
    compact && 'is-compact',
    className,
  ].filter(Boolean).join(' ');
  const type = as === 'button' ? 'button' : undefined;
  return html`
    <${as} type=${type} ...${rest} class=${classes}>
      ${icon && html`<span class="global-card-icon">${icon}</span>`}
      <span class="global-card-name">${children}</span>
      ${checked !== undefined && html`<span class=${`global-card-check${checked ? ' is-on' : ''}`} aria-hidden="true"><${Icon} name="check" /></span>`}
    </${as}>
  `;
}

export function CardList({ items, className = '', itemClass, renderItem = item => item }) {
  return html`<span class=${`global-card-list ${className}`.trim()}>${items.map(item => html`<${Card} key=${item} compact className=${itemClass?.(item) || ''}>${renderItem(item)}</${Card}>`)}</span>`;
}
