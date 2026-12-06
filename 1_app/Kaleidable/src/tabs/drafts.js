import { pathKey } from '@global/workspace/path-rule.js';

const DRAFT_PREFIX = 'kaleidable_draft:';

const draftKey = path => DRAFT_PREFIX + pathKey(path);

function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function moveStored(from, to) {
  if (from === to) return;
  const stored = localStorage.getItem(from);
  if (stored === null) return;
  localStorage.setItem(to, stored);
  localStorage.removeItem(from);
}

function readDraft(path, isData) {
  const draft = readStored(draftKey(path));
  return isData(draft?.data) ? draft : null;
}

function writeDraft(path, mtime, data) {
  return writeStored(draftKey(path), { mtime, data });
}

function removeDraft(path) {
  localStorage.removeItem(draftKey(path));
}

function moveDraft(from, to) {
  moveStored(draftKey(from), draftKey(to));
}

export const fileDraft = {
  read: readDraft,
  write: writeDraft,
  remove: removeDraft,
  move: moveDraft,
};
