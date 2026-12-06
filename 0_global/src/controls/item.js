import { signal } from '@preact/signals';
import { html } from '../ui/preact.js';
import { t } from '../config/locales.js';
import { Icon } from '../ui/icons.js';
export { default as itemCss } from './item.css';


const failedIcons = signal(new Set());

const markIconFailed = (url) => {
  failedIcons.value = new Set(failedIcons.value).add(url);
};

function ItemIcon({ url }) {
  const showImage = url && !failedIcons.value.has(url);
  return html`
    <div class="global-item-icon">
      ${showImage ? html`<img src=${url} alt="" loading="lazy" onError=${() => markIconFailed(url)} />` : html`<${Icon} name="file" />`}
    </div>
  `;
}

export function ListRow({ as = 'div', number, numberProps, selected = false, disabled = false, className = '', after, children, ...rest }) {
  const classes = ['list-row', className, selected && 'selected', disabled && 'disabled'].filter(Boolean).join(' ');
  return html`
    <${as} ...${rest} class=${classes}>
      <span ...${numberProps} class="list-row-number">${number}</span>
      <div class="list-row-content">${children}</div>
      ${after}
    </${as}>
  `;
}

export function Item({
  icon,
  title,
  subtitle,
  prefix,
  selected = false,
  showIcon = true,
  showSubtitle = true,
  closeOnHoverOnly = false,
  closeLabel = t('item.close'),
  onClose,
  ...rest
}) {
  const classes = ['global-item', selected && 'selected', closeOnHoverOnly && 'close-on-hover'].filter(Boolean).join(' ');
  const handleClose = (event) => {
    event.stopPropagation();
    onClose(event);
  };

  return html`
    <div ...${rest} class=${classes}>
      ${prefix}
      ${showIcon && html`<${ItemIcon} url=${icon} />`}
      <div class="global-item-text">
        <div class="global-item-title">${title || ''}</div>
        ${showSubtitle && html`<div class="global-item-subtitle">${subtitle || ''}</div>`}
      </div>
      ${onClose && html`<button type="button" class="global-item-close" title=${closeLabel} aria-label=${closeLabel} onClick=${handleClose}><${Icon} name="x" /></button>`}
    </div>
  `;
}
