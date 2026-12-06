import { html, mount } from '@global/ui/preact.js';
import { askChoice } from '@global/popup/dialog.js';
import { showToast, Toast, toastCss } from '@global/overlay/toast.js';

const TOAST_DURATION = 1800;
const REPEAT_CONFIRM_MS = 3000;

let toastMounted = false;

function ToastLayer() {
  return html`<style>${toastCss}</style><${Toast} />`;
}

let lastChoice = Promise.resolve();

export function askInTurn(options) {
  lastChoice = lastChoice.then(() => askChoice(options));
  return lastChoice;
}

export function createRepeatConfirm() {
  let pending = { key: '', time: 0 };
  return (key) => {
    const now = Date.now();
    const confirmed = pending.key === key && now - pending.time < REPEAT_CONFIRM_MS;
    pending = confirmed ? { key: '', time: 0 } : { key, time: now };
    return confirmed;
  };
}

export function showCopyToast(msg) {
  if (!toastMounted) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mount(ToastLayer, host);
    toastMounted = true;
  }
  showToast(msg, TOAST_DURATION);
}
