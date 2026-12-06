import { signal } from '@preact/signals';
import { html } from '../ui/preact.js';
export { default as toastCss } from './toast.css';

const DEFAULT_DURATION = 1600;

const toast = signal({ message: '', visible: false });
let hideTimer = null;

export function showToast(message, duration = DEFAULT_DURATION) {
  toast.value = { message, visible: true };
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    toast.value = { ...toast.value, visible: false };
  }, duration);
}

export function Toast() {
  const { message, visible } = toast.value;
  return html`<div class=${`global-toast${visible ? ' show' : ''}`} role="status">${message}</div>`;
}

function copyWithTextarea(text, container) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.cssText = 'position:fixed;left:-9999px;top:-9999px';
  container.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  return copied;
}

export async function copyText(text, container) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      return copyWithTextarea(text, container || document.body);
    } catch {
      return false;
    }
  }
}
