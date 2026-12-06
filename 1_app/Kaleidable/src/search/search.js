const FIRST_PRIVATE_CHARACTER = 0xE000;

export const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildPattern(text, regex) {
  const source = regex ? text : escapeRegExp(text);
  if (!source) return null;
  try {
    return new RegExp(source, 'gi');
  } catch {
    return undefined;
  }
}

export function unusedCharacter(text) {
  let code = FIRST_PRIVATE_CHARACTER;
  while (text.includes(String.fromCharCode(code))) code += 1;
  return String.fromCharCode(code);
}

export function createMatcher(text, { regex = false } = {}) {
  const pattern = buildPattern(String(text ?? ''), regex);
  if (pattern === null) return null;
  if (pattern === undefined) return { invalid: true };
  const fresh = () => new RegExp(pattern.source, pattern.flags);
  return {
    invalid: false,
    test: value => fresh().test(String(value ?? '')),
    segments(value) { // 把文字切成 { text, match } 片段，供高亮顯示；長度為 0 的符合略過
      const source = String(value ?? '');
      const parts = [];
      let last = 0;
      for (const found of source.matchAll(fresh())) {
        if (found[0] === '') continue;
        if (found.index > last) parts.push({ text: source.slice(last, found.index), match: false });
        parts.push({ text: found[0], match: true });
        last = found.index + found[0].length;
      }
      if (last < source.length) parts.push({ text: source.slice(last), match: false });
      return parts;
    },
    matches(value) { // 所有符合處的 { from, to }；長度為 0 的符合略過
      return [...String(value ?? '').matchAll(fresh())].filter(found => found[0] !== '').map(found => ({ from: found.index, to: found.index + found[0].length }));
    },
    replacementChanges(value, replacement) { // 每個符合處的 { from, to, insert }；Regex 時 replacement 可用 $1 等群組
      const source = String(value ?? '');
      const separator = unusedCharacter(source + replacement);
      const marked = `${separator}${replacement}${separator}`;
      const inserts = source.replace(fresh(), regex ? marked : () => marked).split(separator).filter((_, index) => index % 2 === 1);
      return [...source.matchAll(fresh())].map((found, index) => ({ from: found.index, to: found.index + found[0].length, insert: inserts[index] }));
    },
    replace(value, replacement) { // 取代所有符合處，回傳 { value, count }；Regex 時 replacement 可用 $1 等群組
      const source = String(value ?? '');
      const count = [...source.matchAll(fresh())].length;
      if (count === 0) return { value: source, count };
      return { value: regex ? source.replace(fresh(), replacement) : source.replace(fresh(), () => replacement), count };
    },
  };
}

export const activeMatcher = matcher => (matcher && !matcher.invalid ? matcher : null);

export const hitPosition = (keys, current) => ({ current: keys.indexOf(current) + 1, total: keys.length });

export function stepIndex(at, total, backward) {
  if (at < 0) return backward ? total - 1 : 0;
  return (at + (backward ? -1 : 1) + total) % total;
}

export function replaceInCells(targets, matcher, replacement, convert = (column, value) => value) {
  const cellsByRow = new Map();
  let count = 0;
  targets.forEach(({ row, column }) => {
    const current = cellsByRow.get(row.id) ?? row.cells;
    const result = matcher.replace(current[column], replacement);
    if (result.count === 0) return;
    const cells = cellsByRow.has(row.id) ? current : [...current];
    cells[column] = convert(column, result.value);
    cellsByRow.set(row.id, cells);
    count += result.count;
  });
  return { cellsByRow, count };
}
