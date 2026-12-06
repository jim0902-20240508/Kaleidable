import { depthTrails } from '@global/list/sticky.js';

export const groupTrails = entries => depthTrails(entries, ({ kind, item }, index) => (kind === 'group'
  ? { key: item.key, depth: item.depth, label: item.label, count: item.count, collapsed: item.collapsed, target: index }
  : null));

export function categoryTrails(entries, segmentsOf) {
  let open = [];
  return entries.map((entry, index) => {
    if (entry.kind !== 'row') {
      open = [];
      return open;
    }
    const segments = segmentsOf(entry.item.row);
    let shared = 0;
    while (shared < open.length && segments[shared] === open[shared].label) shared += 1;
    const above = open.slice(0, shared);
    open = [...above, ...segments.slice(shared).map((label, offset) => ({ key: `${shared + offset}:${label}`, depth: shared + offset, label, target: index }))];
    return above;
  });
}

export function firstRowNumber(entries, index) {
  const head = entries[index];
  if (head?.kind === 'row') return head.r + 1;
  for (let position = index + 1; head && position < entries.length; position += 1) {
    const { kind, item, r } = entries[position];
    if (kind === 'row') return r + 1;
    if (item.depth <= head.item.depth) break;
  }
  return '';
}
