import { t } from '@global/config/locales.js';
import { api } from '../environment/api.js';
import { showCopyToast } from '../environment/dom.js';

const DEFAULT_SETTINGS = { onPaste: true, onDrop: true, keepSelection: false, maxLength: 0, blacklist: [] };

const linkSettings = () => window.APP_STATE?.linkTitle ?? DEFAULT_SETTINGS;

export const linkTitleService = {
  settings: linkSettings,
  fetchTitle: async url => (await api.linkTitle(url)).title,
  pendingLabel: () => t('link.fetching'),
  emptyTitle: () => t('link.no_title'),
  failed: error => showCopyToast(t('link.failed', { error })),
  closed: () => showCopyToast(t('link.closed')),
};

async function withClipboard(task) {
  try {
    task(await navigator.clipboard.readText());
  } catch (error) {
    showCopyToast(t('clipboard.access_failed', { error: error.message }));
  }
}

const insertText = (editor, text) => editor.replaceSelection(text.replace(/\r\n?/g, '\n'));

const pasteTitled = editor => withClipboard((text) => {
  if (!editor.pasteLink(text)) insertText(editor, text);
});

export const pasteFromMenu = editor => withClipboard((text) => {
  if (!linkSettings().onPaste || !editor.pasteLink(text)) insertText(editor, text);
});

export const LINK_ACTIONS = {
  'link.paste_title': { name: 'pasteTitle', run: pasteTitled },
  'link.paste_plain': { name: 'pastePlain', run: editor => withClipboard(text => insertText(editor, text)) },
  'link.enhance': {
    name: 'enhanceLink',
    run(editor) {
      if (navigator.onLine === false) showCopyToast(t('link.offline'));
      else if (!editor.enhanceLink()) showCopyToast(t('link.no_url'));
    },
  },
};
