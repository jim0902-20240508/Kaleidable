import { t } from '@global/config/locales.js';
import { api } from '../environment/api.js';
import { showCopyToast } from '../environment/dom.js';

const REMOTE_IMAGE = /^(https?:|data:image\/)/i;
const images = new Map();
let openDocument = null;

export function registerDocumentOpener(open) {
  openDocument = open;
}

export function loadImage(documentPath, target) {
  if (REMOTE_IMAGE.test(target)) return Promise.resolve(target);
  const key = `${documentPath}\n${target}`;
  if (!images.has(key)) {
    const request = api.markdownImage(documentPath, target).then(({ url }) => url);
    request.catch(() => images.delete(key));
    images.set(key, request);
  }
  return images.get(key);
}

async function openLinked(documentPath, target, heading) {
  try {
    const { path } = await api.markdownLink(documentPath, target);
    const session = await openDocument?.(path);
    if (heading) session?.revealHeading(heading);
  } catch (error) {
    showCopyToast(t('markdown.link_failed', { error: error.message }));
  }
}

export function markdownResources(getPath) {
  return {
    loadImage: target => loadImage(getPath(), target),
    openLinked: (target, heading) => openLinked(getPath(), target, heading),
  };
}
