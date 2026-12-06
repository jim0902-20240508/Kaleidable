const MAX_COMPARED_PAIRS = 1000000;

const sameCells = (a, b) => a.length === b.length && a.every((cell, index) => cell === b[index]);

function similarity(a, b) {
  if (sameCells(a, b)) return a.length * 2 + 1;
  return a.reduce((count, cell, index) => count + (cell !== '' && cell === b[index] ? 1 : 0), 0);
}

function similarPairs(before, after) {
  const scores = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      scores[i][j] = Math.max(similarity(before[i], after[j]) + scores[i + 1][j + 1], scores[i + 1][j], scores[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    const score = similarity(before[i], after[j]);
    if (score > 0 && scores[i][j] === score + scores[i + 1][j + 1]) pairs.push([i++, j++]);
    else if (scores[i][j] === scores[i + 1][j]) i++;
    else j++;
  }
  return pairs;
}

export function matchRows(before, after) {
  const matched = Array(after.length).fill(-1);
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && sameCells(before[head], after[head])) head++;
  let tail = 0;
  while (tail < shorter - head && sameCells(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++;
  for (let index = 0; index < head; index++) matched[index] = index;
  for (let index = 1; index <= tail; index++) matched[after.length - index] = before.length - index;

  const changedBefore = before.slice(head, before.length - tail);
  const changedAfter = after.slice(head, after.length - tail);
  const comparable = changedBefore.length * changedAfter.length <= MAX_COMPARED_PAIRS;
  const anchors = comparable ? similarPairs(changedBefore, changedAfter) : [];
  let i = 0;
  let j = 0;
  [...anchors, [changedBefore.length, changedAfter.length]].forEach(([nextBefore, nextAfter]) => {
    while (i < nextBefore && j < nextAfter) matched[head + j++] = head + i++;
    if (nextAfter < changedAfter.length) matched[head + nextAfter] = head + nextBefore;
    i = nextBefore + 1;
    j = nextAfter + 1;
  });
  return matched;
}

export function mergeRows(rows, shown, records, newId, convert = (column, value) => value) {
  const matched = matchRows(shown.map(row => row.cells), records);
  const unchanged = new Set();
  const updated = records.map((cells, index) => {
    const source = shown[matched[index]];
    if (!source) return { id: newId(), cells: cells.map((value, column) => convert(column, value)) };
    if (sameCells(source.cells, cells)) {
      unchanged.add(source.id);
      return source;
    }
    return { ...source, cells: cells.map((value, column) => (value === source.cells[column] ? value : convert(column, value))) };
  });
  const shownIds = new Set(shown.map(row => row.id));
  const replacements = new Map();
  const before = new Map();
  const after = new Map();
  let previous = null;
  let leading = [];
  updated.forEach((row) => {
    if (shownIds.has(row.id)) {
      replacements.set(row.id, row);
      if (leading.length > 0) before.set(row.id, leading);
      leading = [];
      previous = row.id;
    } else if (previous === null) {
      leading.push(row);
    } else {
      after.set(previous, [...(after.get(previous) || []), row]);
    }
  });
  const merged = rows.flatMap((row) => {
    const replacement = replacements.get(row.id);
    if (!replacement) return shownIds.has(row.id) ? [] : [row];
    const current = unchanged.has(row.id) ? row : replacement;
    return [...(before.get(row.id) || []), current, ...(after.get(row.id) || [])];
  });
  const firstShown = rows.findIndex(row => shownIds.has(row.id));
  if (firstShown < 0) merged.push(...leading);
  else merged.splice(firstShown, 0, ...leading);
  const byId = new Map(merged.map(row => [row.id, row]));
  const same = merged.length === rows.length && merged.every((row, index) => row === rows[index]);
  return { rows: same ? rows : merged, shown: updated.filter(row => byId.has(row.id)).map(row => byId.get(row.id)) };
}

export function fitRecords(records, width, { keepBlank = false } = {}) {
  return records
    .filter(cells => keepBlank || width === 1 || cells.length > 1 || cells[0] !== '')
    .map(cells => Array.from({ length: Math.max(width, cells.length) }, (_, index) => cells[index] ?? ''));
}

export const canApplyColumns = ({ columnCount, headerCount, records, allShown }) =>
  allShown || (headerCount === columnCount && records.every(cells => cells.length <= columnCount));
