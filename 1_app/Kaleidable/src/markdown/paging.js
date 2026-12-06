const EDGE = 0.5;

function segmentBottom({ top, limit, lineHeight }) {
  const size = limit - top;
  const lines = lineHeight > 0 ? Math.floor((size + EDGE) / lineHeight) : 0;
  return lines > 0 ? top + lines * lineHeight : limit;
}

function pageBottom({ top, limit, contentHeight, lineHeight, blockAt, cutsOf }) {
  if (limit >= contentHeight - EDGE) return contentHeight;
  const block = blockAt(limit);
  if (block.bottom <= limit + EDGE) return block.bottom;
  const cut = cutsOf(block).findLast(position => position > top + EDGE && position <= limit + EDGE);
  if (cut !== undefined) return cut;
  return block.top > top + EDGE ? block.top : segmentBottom({ top, limit, lineHeight });
}

export function splitPages({ contentHeight, viewHeight, lineHeight, blockAt, cutsOf = () => [], reservedAt = () => 0 }) {
  const size = Math.max(viewHeight, lineHeight, 1);
  const pages = [];
  for (let top = 0; top < contentHeight - EDGE;) {
    const reserved = Math.max(0, Math.min(reservedAt(top), size - Math.max(lineHeight, 1)));
    const room = size - reserved;
    const bottom = pageBottom({ top, limit: top + room, contentHeight, lineHeight, blockAt, cutsOf });
    const safeBottom = bottom > top + EDGE ? bottom : top + room;
    pages.push(reserved > 0 ? { top, bottom: safeBottom, reserved } : { top, bottom: safeBottom });
    top = safeBottom;
  }
  return pages.length > 0 ? pages : [{ top: 0, bottom: Math.max(0, contentHeight) }];
}

export function pageAt(pages, height) {
  let low = 0;
  let high = pages.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (pages[middle].top <= height + EDGE) low = middle;
    else high = middle - 1;
  }
  return low;
}
