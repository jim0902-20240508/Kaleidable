import { applyLineEdits } from '@global/headings/rewrite.js';
import { joinCategory, sameSegments, splitCategory } from '../schema/parse.js';
import { isOnlyValue } from '../table/rows.js';

export const OUTLINE_FILE_NAME = 'outline.md';
const MAX_LEVEL = 9;
const HEADING_RE = /^(#{1,9})\s+(.*)$/;
const ROW_RE = /^⟦row:([^:⟧]+):([^:⟧]+)(:keep)?⟧$/;

const headingText = segment => segment.replace(/\s*[\r\n]+\s*/g, ' ');
const rowLine = (token, id, keep) => `⟦row:${token}:${id}${keep ? ':keep' : ''}⟧`;

export function findOutlineColumn(columns) {
  const index = columns.findIndex(column => column.type === 'category');
  return index === -1 ? null : index;
}

export function buildOutlineSource(rows, columnIndex, token) {
  const lines = [];
  const rowByLine = {};
  const lineByRow = {};
  const headingLines = [];
  let waiting = [];
  let current = [];

  const emitHeadings = (segments, from) => {
    for (let depth = from; depth < Math.min(segments.length, MAX_LEVEL); depth++) {
      lines.push(`${'#'.repeat(depth + 1)} ${headingText(segments[depth])}`);
      waiting.push(lines.length);
      headingLines[depth] = lines.length;
    }
    current = segments.slice(0, MAX_LEVEL);
  };

  rows.forEach((row, index) => {
    const segments = splitCategory(row.cells[columnIndex]);
    const sectionOnly = segments.length > 0 && isOnlyValue(row, columnIndex);
    const visible = segments.slice(0, MAX_LEVEL);
    if (segments.length > 0 && !sameSegments(visible, current)) {
      let shared = 0;
      while (shared < Math.min(visible.length, current.length) && visible[shared] === current[shared]) shared++;
      if (shared === visible.length) shared = visible.length - 1;
      emitHeadings(visible, shared);
    }
    if (visible.length > 0) lineByRow[row.id] = headingLines[visible.length - 1];
    waiting.forEach(line => { rowByLine[line] = { id: row.id, number: index + 1 }; });
    waiting = [];
    if (sectionOnly) return;
    lines.push(rowLine(token, row.id, segments.length === 0 || segments.length > MAX_LEVEL));
  });
  return { text: lines.join('\n'), rowByLine, lineByRow };
}

export const editTextLines = (text, edits) => applyLineEdits(text === '' ? [] : text.split('\n'), edits).join('\n');

export function rebuildRows(text, rows, columnIndex, token, newId) {
  const byId = new Map(rows.map(row => [String(row.id), row]));
  const used = new Set();
  const result = [];
  let stack = [];
  let pendingSection = null;
  let pendingLevel = 0;

  const currentPath = () => stack.filter(Boolean);
  const flushPending = (nextLevel = 0) => {
    if (!pendingSection) return;
    if (nextLevel > pendingLevel) {
      pendingSection = null;
      return;
    }
    const cells = (rows[0]?.cells || []).map(() => '');
    cells[columnIndex] = joinCategory(pendingSection);
    result.push({ id: newId(), cells });
    pendingSection = null;
  };

  (text === '' ? [] : text.split('\n')).forEach(line => {
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      flushPending(level);
      stack = stack.slice(0, level - 1);
      while (stack.length < level - 1) stack.push('');
      stack.push(heading[2].trim());
      pendingSection = currentPath();
      pendingLevel = level;
      return;
    }
    const placeholder = ROW_RE.exec(line.trim());
    if (!placeholder || placeholder[1] !== String(token)) return;
    const source = byId.get(placeholder[2]);
    if (!source) return;
    const cells = [...source.cells];
    if (!placeholder[3]) cells[columnIndex] = joinCategory(currentPath());
    const id = used.has(source.id) ? newId() : source.id;
    used.add(source.id);
    result.push({ id, cells });
    pendingSection = null;
  });
  flushPending();
  return result;
}
