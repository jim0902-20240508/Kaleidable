import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { Dialog, dialogCss } from '@global/popup/dialog.js';
import { PathInput } from '@global/controls/path-input.js';
import { formatLabel } from './format-label.js';
import { exportFile, openExported, selectionHint } from './session.js';

const FOLDER_KEY = 'converter_folder';

const request = signal(null);
let hostMounted = false;
let requestCount = 0;

const closeExport = () => { request.value = null; };

function ExportDialog({ target, hint }) {
  const [folder, setFolder] = useState(() => localStorage.getItem(FOLDER_KEY) || '');
  const [state, setState] = useState({ busy: false, exists: false, failed: '', done: null });
  const editFolder = (path) => {
    setFolder(path);
    setState({ busy: false, exists: false, failed: '', done: null });
  };
  const run = async () => {
    if (state.busy) return;
    setState({ ...state, busy: true, failed: '' });
    localStorage.setItem(FOLDER_KEY, folder);
    try {
      const done = await exportFile(target, { folder, overwrite: state.exists });
      setState({ busy: false, exists: false, failed: '', done });
    } catch (error) {
      const exists = error.message === 'exists';
      setState({ busy: false, exists, failed: exists ? t('convert.exists') : t('convert.failed', { error: error.message }), done: null });
    }
  };
  const openResult = () => {
    closeExport();
    openExported(state.done.target);
  };
  const button = (label, onClick, disabled = false) => html`<button type="button" class="global-dialog-button" disabled=${disabled} onClick=${onClick}>${label}</button>`;
  const actions = state.done
    ? [state.done.target && button(t('convert.open_result'), openResult), button(t('convert.close'), closeExport)]
    : [button(state.busy ? t('convert.running') : t(state.exists ? 'convert.overwrite' : 'convert.run'), run, state.busy), button(t('convert.cancel'), closeExport)];
  return html`
    <${Dialog} title=${t('convert.export_title', { format: formatLabel(target.format, target.templateId) })} className="export-dialog" focusSelector="input" onCancel=${closeExport} actions=${actions}>
      ${!state.done && html`<div class="export-folder"><${PathInput} className="export-folder-input" value=${folder} placeholder=${t('convert.target')} onInput=${editFolder} onChange=${editFolder} /></div>`}
      ${hint && html`<div class="global-dialog-message">${hint}</div>`}
      ${state.failed && html`<div class="global-dialog-message export-failed">${state.failed}</div>`}
      ${state.done && html`<div class="global-dialog-message">${state.done.message}</div>`}
    </${Dialog}>
  `;
}

function ExportLayer() {
  const current = request.value;
  return html`
    <style>${dialogCss}</style>
    ${current && html`<${ExportDialog} key=${current.id} target=${current.target} hint=${current.hint} />`}
  `;
}

export function openExportDialog(target) {
  if (!hostMounted) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mount(ExportLayer, host);
    hostMounted = true;
  }
  requestCount += 1;
  request.value = { id: requestCount, target, hint: selectionHint() };
}
