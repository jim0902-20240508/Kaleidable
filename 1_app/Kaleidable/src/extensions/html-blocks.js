import { findTags, isSafeTag, parseTag, updateOpenTags } from '../markdown/html-tags.js';

const MAX_GROUP_NODES = 200;

export const tagOf = (state, node) => parseTag(state.sliceDoc(node.from, node.to));

function tagsIn(state, node) {
  if (node.name === 'HTMLBlock') return findTags(state.sliceDoc(node.from, node.to));
  const found = [];
  node.cursor().iterate((child) => {
    const tag = child.name === 'HTMLTag' && child.from >= node.from && child.to <= node.to ? tagOf(state, child) : null;
    if (tag) found.push(tag);
  });
  return found;
}

export function htmlBlockEnd(state, start) {
  const startTags = tagsIn(state, start);
  if (!startTags.some(isSafeTag)) return null;
  let open = updateOpenTags([], startTags);
  let node = start;
  for (let count = 0; open?.length > 0 && count < MAX_GROUP_NODES; count++) {
    node = node.nextSibling;
    if (!node) return null;
    open = updateOpenTags(open, tagsIn(state, node));
  }
  return open?.length === 0 ? node : null;
}
