import { depthTrails, pageAtIndex, stickyPages } from '../list/sticky.js';

const PAGE_STORAGE_PREFIX = 'global_pager_page:';

export const pageCount = (total, size) => Math.max(1, Math.ceil(total / Math.max(1, size)));

export const clampPage = (page, count) => Math.min(Math.max(0, page), Math.max(0, count - 1));

export const pageOfIndex = (index, size) => Math.floor(Math.max(0, index) / Math.max(1, size));

function readStoredPage(key) {
  try {
    const page = Number(localStorage.getItem(PAGE_STORAGE_PREFIX + key));
    return Number.isInteger(page) && page > 0 ? page : 0;
  } catch {
    return 0;
  }
}

function storePage(key, page) {
  if (!key) return;
  try {
    if (page > 0) localStorage.setItem(PAGE_STORAGE_PREFIX + key, String(page));
    else localStorage.removeItem(PAGE_STORAGE_PREFIX + key);
  } catch {}
}

function splitTreePages(rows, size, levels = 0) {
  const trails = depthTrails(rows, ({ depth }, index) => ({ depth, index }));
  return stickyPages(rows.length, size, start => (trails[start] ?? []).filter(parent => parent.depth < levels).map(parent => parent.index));
}

function movePageMemory(from, to) {
  if (!from || !to || from === to) return;
  storePage(to, readStoredPage(from));
  storePage(from, 0);
}

export const pageMemory = {
  read: readStoredPage,
  store: storePage,
  move: movePageMemory,
};

export const treePages = {
  split: splitTreePages,
  find: pageAtIndex,
};
