import { showToast } from '../overlay/toast.js';
import { t } from '../config/locales.js';

const FAILURE_KEYS = {
  conflict: 'tree.edit_conflict',
  encoding: 'tree.edit_encoding'
};

export function editFailureMessage(detail) {
  const key = FAILURE_KEYS[detail];
  return key ? t(key) : t('tree.edit_failed', { error: detail || 'HTTP' });
}

export async function writeOutlineEdits(path, expected, edits, { notify = showToast, request = fetch } = {}) {
  let data;
  try {
    const response = await request('/api/outline/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, expected, edits })
    });
    data = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
  } catch (error) {
    data = { detail: error.message };
  }
  if (data.success) return true;
  notify(editFailureMessage(data.detail));
  return false;
}
