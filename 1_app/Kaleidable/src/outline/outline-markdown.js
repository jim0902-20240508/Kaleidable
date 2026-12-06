function mergeTouching(edits, lineCount) {
  const merged = [];
  [...edits].sort((a, b) => a.start - b.start || a.end - b.end).forEach(({ start, end, lines }) => {
    const previous = merged[merged.length - 1];
    if (start < 0 || end < start || end > lineCount || (previous && start < previous.end)) throw new Error(`invalid line edit ${start}-${end}`);
    if (previous && start === previous.end) {
      previous.end = end;
      previous.lines.push(...lines);
    } else {
      merged.push({ start, end, lines: [...lines] });
    }
  });
  return merged;
}

function trimUnchanged(original, { start, end, lines }) {
  let from = start;
  let to = end;
  let first = 0;
  let last = lines.length;
  while (from < to && first < last && original[from] === lines[first]) {
    from++;
    first++;
  }
  while (from < to && first < last && original[to - 1] === lines[last - 1]) {
    to--;
    last--;
  }
  return { start: from, end: to, lines: lines.slice(first, last) };
}

export function lineEditChanges(text, edits) {
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  const original = body.split('\n');
  const starts = [];
  let offset = 0;
  original.forEach((line) => {
    starts.push(offset);
    offset += line.length + 1;
  });

  const toChange = ({ start, end, lines }) => {
    const insert = lines.join('\n');
    const reachesEnd = end === original.length;
    if (start === end) return reachesEnd ? { from: body.length, to: body.length, insert: `\n${insert}` } : { from: starts[start], to: starts[start], insert: `${insert}\n` };
    if (lines.length > 0) return { from: starts[start], to: starts[end - 1] + original[end - 1].length, insert };
    if (!reachesEnd) return { from: starts[start], to: starts[end], insert };
    return { from: Math.max(0, starts[start] - 1), to: body.length, insert };
  };

  return mergeTouching(edits, original.length)
    .map(edit => trimUnchanged(original, edit))
    .filter(({ start, end, lines }) => start < end || lines.length > 0)
    .map(toChange);
}
