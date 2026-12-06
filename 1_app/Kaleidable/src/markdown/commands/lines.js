const HEADING = /^(#{1,9})\s+(.*)$/;
const MAX_LEVEL = 9;
const CALLOUT = /^>\s*\[![^\]]+\]\s*(.*)$/;

export function shiftHeading(line, step) {
  const found = HEADING.exec(line);
  if (!found) return line;
  const level = Math.min(MAX_LEVEL, found[1].length + step);
  return level === 0 ? found[2] : `${'#'.repeat(level)} ${found[2]}`;
}

export function toggleCallout(lines, type) {
  const [first, ...rest] = lines;
  const found = CALLOUT.exec(first);
  if (found) return [found[1], ...rest.map(line => line.replace(/^>\s?/, ''))];
  return [`> [!${type}] ${first.replace(/^>\s?/, '')}`, ...rest.map(line => (line.startsWith('>') ? line : `> ${line}`))];
}

function createCollator(locale) {
  try {
    return new Intl.Collator(locale || undefined, { numeric: true });
  } catch {
    return new Intl.Collator(undefined, { numeric: true });
  }
}

export function sortLines(lines, locale) {
  return [...lines].sort(createCollator(locale).compare);
}
