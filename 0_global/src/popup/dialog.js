import { signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { html, mount } from '../ui/preact.js';
import dialogCss from './dialog.css';
export { dialogCss };

const request = signal(null);
let hostMounted = false;

export function Dialog({ title, className = '', placement = 'center', role = 'dialog', focusSelector = '', onCancel, onKeyDown, actions, children }) {
  const boxRef = useRef(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    ((focusSelector && box?.querySelector(focusSelector)) || box)?.focus();
  }, []);
  const keyDown = (event) => {
    event.stopPropagation();
    onKeyDown?.(event);
    if (event.defaultPrevented || event.isComposing || event.key !== 'Escape' || !onCancel) return;
    event.preventDefault();
    onCancel();
  };
  return html`
    <div class=${`global-dialog-layer ${placement}`} onKeyDown=${keyDown}>
      <section ref=${boxRef} class=${`global-dialog ${className}`.trim()} role=${role} aria-modal="true" aria-label=${title} tabIndex="-1">
        <header class="global-dialog-title">${title}</header>
        ${children}
        ${actions && html`<footer class="global-dialog-actions">${actions}</footer>`}
      </section>
    </div>
  `;
}

function DialogHost() {
  const current = request.value;
  if (!current) return null;
  const answer = (id) => {
    request.value = null;
    current.resolve(id);
  };
  return html`
    <${Dialog}
      key=${current.id}
      title=${current.title}
      role="alertdialog"
      focusSelector=${current.focusId ? `[data-choice="${current.focusId}"]` : ''}
      onCancel=${current.cancelId === undefined ? undefined : () => answer(current.cancelId)}
      actions=${current.choices.map(choice => html`<button type="button" class="global-dialog-button" data-choice=${choice.id} onClick=${() => answer(choice.id)}>${choice.label}</button>`)}
    >
      ${current.message && html`<div class="global-dialog-message">${current.message}</div>`}
    </${Dialog}>
  `;
}

function DialogLayer() {
  return html`<style>${dialogCss}</style><${DialogHost} />`;
}

let requestCount = 0;

export function askChoice({ title, message = '', choices, cancelId, focusId }) {
  if (!hostMounted) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mount(DialogLayer, host);
    hostMounted = true;
  }
  requestCount += 1;
  const id = requestCount;
  return new Promise((resolve) => {
    request.value = { id, title, message, choices, cancelId, focusId, resolve };
  });
}
