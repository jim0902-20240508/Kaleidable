export function depthTrails(items, nodeOf) {
  let open = [];
  return items.map((item, index) => {
    const node = nodeOf(item, index);
    if (!node) return open;
    const parents = open.filter(parent => parent.depth < node.depth);
    open = [...parents, node];
    return parents;
  });
}

export function stickyAncestors({ limit, indexBelow, ancestorsOf }) {
  const below = (rows) => {
    const index = indexBelow(rows);
    return index === null ? [] : ancestorsOf(index);
  };
  let count = 0;
  while (count < limit && below(count).length > count) count += 1;
  return count > 0 ? below(count).slice(0, count) : [];
}

export function entryAt(offsets, height) {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offsets[middle + 1] <= height) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low);
}

export function stickyPages(count, size, ancestorsOf) {
  const step = Math.max(1, size);
  const pages = [];
  let start = 0;
  do {
    const pinned = ancestorsOf(start).slice(0, step - 1);
    const end = Math.min(count, start + step - pinned.length);
    pages.push(pinned.length > 0 ? { start, end, pinned } : { start, end });
    start = end;
  } while (start < count);
  return pages;
}

export const pageAtIndex = (pages, index) => Math.max(0, pages.findLastIndex(page => page.start <= index));
