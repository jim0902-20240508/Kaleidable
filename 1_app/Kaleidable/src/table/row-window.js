const OVERSCAN_ROWS = 10;
const WINDOW_STEP = 5;
const INITIAL_WINDOW = { start: 0, end: 60 };

export function rowWindow({ count, offset, viewHeight, rowHeight }) {
  if (!(rowHeight > 0)) return clampWindow(INITIAL_WINDOW, count);
  const first = Math.floor(Math.max(0, offset) / rowHeight);
  const last = Math.ceil((Math.max(0, offset) + Math.max(0, viewHeight)) / rowHeight);
  return clampWindow({
    start: Math.floor((first - OVERSCAN_ROWS) / WINDOW_STEP) * WINDOW_STEP,
    end: Math.ceil((last + OVERSCAN_ROWS) / WINDOW_STEP) * WINDOW_STEP,
  }, count);
}

function indexAt(offsets, position) {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

function heightOffsets(heights) {
  const offsets = [0];
  heights.forEach(height => offsets.push(offsets[offsets.length - 1] + height));
  return offsets;
}

function offsetWindow({ offsets, offset, viewHeight }) {
  const top = Math.max(0, offset);
  return clampWindow({
    start: Math.floor((indexAt(offsets, top) - OVERSCAN_ROWS) / WINDOW_STEP) * WINDOW_STEP,
    end: Math.ceil((indexAt(offsets, top + Math.max(0, viewHeight)) + 1 + OVERSCAN_ROWS) / WINDOW_STEP) * WINDOW_STEP,
  }, offsets.length - 1);
}

export const variableRows = {
  offsets: heightOffsets,
  window: offsetWindow,
};

export function clampWindow({ start, end }, count) {
  const size = Math.max(0, end - start);
  const limitedEnd = Math.max(0, Math.min(end, count));
  const limitedStart = start >= count ? count - size : start;
  return { start: Math.max(0, limitedStart), end: limitedEnd };
}

export function windowSegments({ count, start, end, pinned = -1 }) {
  const ranges = end > start ? [{ start, end }] : [];
  if (pinned >= 0 && pinned < count && (pinned < start || pinned >= end)) ranges.push({ start: pinned, end: pinned + 1 });
  ranges.sort((a, b) => a.start - b.start);
  const segments = [];
  let position = 0;
  ranges.forEach((range, index) => {
    if (range.start > position) segments.push({ key: `gap-${index}`, gap: range.start - position });
    segments.push(range);
    position = range.end;
  });
  if (count > position) segments.push({ key: 'gap-end', gap: count - position });
  return segments;
}

export function nearestScroll({ top, bottom, viewTop, viewBottom }) {
  if (top < viewTop) return top - viewTop;
  return bottom > viewBottom ? Math.min(bottom - viewBottom, top - viewTop) : 0;
}

export const ROW_WINDOW = {
  overscan: OVERSCAN_ROWS,
  step: WINDOW_STEP,
  initial: INITIAL_WINDOW,
};
