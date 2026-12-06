import { t } from '@global/config/locales.js';

async function request(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    const detail = err.detail || err;
    const msg = typeof detail === 'string' ? detail : JSON.stringify(detail);
    throw Object.assign(new Error(msg || t('api.request_failed')), { status: res.status });
  }
  return res.json();
}

function post(url, body, options = {}) {
  return request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...options
  });
}

export const api = {
  getModules() { return request('/api/modules'); },
  load(path) { return post('/api/load', { path }); },
  save(filepath, { columns, rows }, { allowEmpty = false, expectedMtime = null } = {}) { return post('/api/save', { filepath, columns, rows, allow_empty: allowEmpty, expected_mtime: expectedMtime }); },
  loadText(path) { return post('/api/load-text', { path }); },
  saveText(filepath, text, expectedMtime) { return post('/api/save-text', { filepath, text, expected_mtime: expectedMtime }); },
  openPrivate(urls) { return post('/api/open-private', { urls }); },
  linkTitle(url) { return post('/api/link-title', { url }); },
  readText(path) { return post('/api/read-text', { path }); },
  markdownImage(document, target) { return post('/api/markdown-image', { document, target }); },
  markdownLink(document, target) { return post('/api/markdown-link', { document, target }); },
  convertList() { return request('/api/convert/list'); },
  convertDetect(payload) { return post('/api/convert/detect', payload); },
  convert(payload) { return post('/api/convert', payload); },
  openView(payload) { return post('/api/view/open', payload); },
  mergeView(payload) { return post('/api/view/merge', payload); },
  convertDocument(payload) { return post('/api/convert/document', payload); },
};
