import { MISSING_FOLDER } from '../workspace/state.js';
import { setPathRule } from '../workspace/path-rule.js';

const PATH_RULE_TIMEOUT_MS = 3000;

async function postWorkspace(route, body, options = {}) {
  const response = await fetch(`/api/workspace/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.detail || `HTTP ${response.status}`);
  return data;
}

export const workspaceApi = {
  list: async (path) => {
    const data = await postWorkspace('list', { path });
    return data.missing ? MISSING_FOLDER : data.entries;
  },
  count: async (path) => (await postWorkspace('count', { path })).counts,
  stamps: async (paths) => (await postWorkspace('stamps', { paths })).stamps,
  open: async (path) => {
    await postWorkspace('open', { path });
  },
  track: async (paths) => {
    const data = await postWorkspace('stamps', { paths, identities: true });
    return { stamps: data.stamps, identities: data.identities || {} };
  },
  locate: async (identity, roots) => (await postWorkspace('locate', { identity, roots })).path,
  create: async (dir, name, content = '') => (await postWorkspace('create', { dir, name, content })).results,
  clipboardRead: async () => {
    const data = await postWorkspace('clipboard-read', {});
    return { supported: Boolean(data.supported), mode: data.mode || '', paths: data.paths || [] };
  },
  clipboardWrite: async (paths, mode) => Boolean((await postWorkspace('clipboard-write', { paths, mode })).written),
  rename: async (path, name) => (await postWorkspace('rename', { path, name })).results,
  copy: async (paths, dest) => (await postWorkspace('copy', { paths, dest })).results,
  move: async (paths, dest) => (await postWorkspace('move', { paths, dest })).results,
  duplicate: async (paths) => (await postWorkspace('duplicate', { paths })).results,
  delete: async (paths) => (await postWorkspace('delete', { paths })).results,
  pathRule: async (samplePath = '') => {
    const data = await postWorkspace('platform', { path: samplePath }, { signal: AbortSignal.timeout(PATH_RULE_TIMEOUT_MS) });
    return { caseSensitive: Boolean(data.caseSensitive), backslashSeparator: Boolean(data.backslashSeparator) };
  }
};

export async function applyServerPathRule(samplePath = '') {
  try {
    setPathRule({ ...(await workspaceApi.pathRule(samplePath)), confirmed: true });
  } catch (error) {
    console.warn('path rule unavailable, using default', error);
  }
}
