import { computed, signal } from '@preact/signals';
import { api } from '../environment/api.js';

const SAVE_DELAY_MS = 400;
const CHOICE_STORAGE_PREFIX = 'kaleidable_rule_file:';

function readChoice(kind) {
  try {
    return localStorage.getItem(CHOICE_STORAGE_PREFIX + kind) || '';
  } catch {
    return '';
  }
}

function storeChoice(kind, path) {
  try {
    localStorage.setItem(CHOICE_STORAGE_PREFIX + kind, path);
  } catch {}
}

export function createRuleFile({ kind, fields, formatRow }) {
  const rules = signal([]);
  const file = signal('');
  const files = signal([]);
  const saveError = signal('');
  const editable = computed(() => (file.value ? rules.value.filter(rule => rule.source === file.value) : []));
  const others = computed(() => rules.value.filter(rule => !file.value || rule.source !== file.value));
  const pending = new Map();

  async function save(source) {
    try {
      const rows = rules.value.filter(rule => rule.source === source).map(formatRow);
      await api.save(source, { columns: fields.map(field => (typeof field === 'string' ? { name: field, type: 'text' } : field)), rows }, { allowEmpty: true });
      saveError.value = '';
      return true;
    } catch (error) {
      saveError.value = error?.message || String(error);
      return false;
    }
  }

  function init(nextRules, nextFile, nextFiles = []) {
    rules.value = nextRules || [];
    files.value = nextFiles.length > 0 ? nextFiles : (nextFile ? [nextFile] : []);
    const stored = readChoice(kind);
    file.value = files.value.includes(stored) ? stored : (nextFile || '');
  }

  function chooseFile(path) {
    if (!files.value.includes(path)) return;
    file.value = path;
    storeChoice(kind, path);
  }

  function setEditable(nextEditable) {
    if (!file.value) return Promise.resolve(false);
    const source = file.value;
    rules.value = [...nextEditable.map(rule => ({ ...rule, source })), ...others.value];
    const current = pending.get(source) || {};
    clearTimeout(current.timer);
    if (!current.promise) current.promise = new Promise((resolve) => { current.resolve = resolve; });
    current.timer = setTimeout(async () => {
      pending.delete(source);
      current.resolve(await save(source));
    }, SAVE_DELAY_MS);
    pending.set(source, current);
    return current.promise;
  }

  return { rules, file, files, saveError, editable, others, init, chooseFile, setEditable };
}
