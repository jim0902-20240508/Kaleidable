import { computed, signal } from '@preact/signals';
import { createSelection, listRange } from '../list/selection.js';
import { copyText, showToast } from '../overlay/toast.js';
import { t } from '../config/locales.js';
import { extractHeadings } from './headings.js';
import { copySections, cutSections, deleteSections, duplicateSections, moveSections, numberHeadings, pasteSections, renameHeading, unnumberHeadings } from './rewrite.js';

const ERROR_TEXT = {
  comment_heading: 'tree.comment_heading_locked',
  into_self: 'tree.section_into_self',
  invalid_name: 'tree.heading_name_invalid',
  missing_heading: 'tree.edit_conflict'
};

export const isMovableHeading = (heading) => Boolean(heading) && heading.sourceType !== 'comment' && heading.wholeLine !== false;

export function flattenVisible(nodes, isCollapsed) {
  const rows = [];
  const walk = (node) => {
    rows.push(node);
    if (!isCollapsed(node)) node.children.forEach(walk);
  };
  nodes.forEach(walk);
  return rows;
}

export function matchSourceHeading(heading, sourceHeadings) {
  if (!heading) return -1;
  const sameLine = (item) => item.line === heading.line && item.level === heading.level;
  const exact = sourceHeadings.findIndex(item => sameLine(item) && (heading.column === undefined || item.column === heading.column));
  return exact !== -1 ? exact : sourceHeadings.findIndex(sameLine);
}

export function createOutlineEditing(outline, { notify = showToast, writeClipboard = copyText } = {}) {
  const rows = computed(() => flattenVisible(outline.visibleTree.value, outline.isCollapsed));
  const orderedKeys = computed(() => rows.value.map(node => node.index));
  const selection = createSelection({ rangeBetween: (from, to) => listRange(orderedKeys.value)(from, to) });
  const clipboard = signal(null);
  const renaming = signal(null);
  const busy = signal(false);
  const drop = signal(null);

  const headingOf = (index) => outline.headings.value[index];
  const selectedKeys = computed(() => orderedKeys.value.filter(key => selection.selected.value.has(key)));
  const targetKey = computed(() => {
    const anchor = selection.anchor.value;
    return anchor !== null && selection.selected.value.has(anchor) ? anchor : selectedKeys.value[selectedKeys.value.length - 1] ?? null;
  });
  const can = computed(() => {
    const keys = selectedKeys.value;
    const movable = keys.length > 0 && keys.every(key => isMovableHeading(headingOf(key)));
    return {
      count: keys.length,
      rename: keys.length === 1,
      copy: movable,
      cut: movable,
      paste: Boolean(clipboard.value) && targetKey.value !== null && isMovableHeading(headingOf(targetKey.value)),
      duplicate: movable,
      delete: movable,
      drag: movable
    };
  });

  const reportError = (error) => notify(t(ERROR_TEXT[error] || 'tree.edit_failed', { error }));

  async function runEdit(io, build) {
    if (!io?.getSourceText || !io?.onApplyEdits) {
      notify(t('tree.write_unsupported'));
      return false;
    }
    if (busy.value) return false;
    busy.value = true;
    try {
      const source = await io.getSourceText();
      if (!source) return false;
      const sourceHeadings = extractHeadings(source.text, source.fileName);
      const toSource = (key) => matchSourceHeading(headingOf(key), sourceHeadings);
      const result = build(source, toSource);
      if (!result) return false;
      if (result.error) {
        reportError(result.error);
        return false;
      }
      if (result.edits.length === 0) {
        if (result.emptyMessage) notify(result.emptyMessage);
        return false;
      }
      const applied = await io.onApplyEdits(result.edits, source.text);
      if (applied) {
        result.onSuccess?.();
        selection.clear();
      }
      return applied;
    } catch (error) {
      notify(t('tree.edit_failed', { error: error.message }));
      return false;
    } finally {
      busy.value = false;
    }
  }

  const sourceKeys = (toSource, keys) => {
    const mapped = keys.map(toSource);
    return mapped.includes(-1) ? null : mapped;
  };

  const withKeys = (keys, toSource, build) => {
    const mapped = sourceKeys(toSource, keys);
    return mapped ? build(mapped) : { edits: [], error: 'missing_heading' };
  };

  return {
    selection,
    clipboard,
    renaming,
    busy,
    drop,
    rows,
    selectedKeys,
    can,
    isMovable: (key) => isMovableHeading(headingOf(key)),
    number: (io) => runEdit(io, ({ text, fileName }) => ({ ...numberHeadings(text, fileName), emptyMessage: t('tree.number_unchanged') })),
    unnumber: (io) => runEdit(io, ({ text, fileName }) => ({ ...unnumberHeadings(text, fileName), emptyMessage: t('tree.unnumber_unchanged') })),
    startRename() {
      if (can.value.rename) renaming.value = selectedKeys.value[0];
    },
    cancelRename() {
      renaming.value = null;
    },
    rename(io, key, name) {
      renaming.value = null;
      if (String(name ?? '').trim() === headingOf(key)?.text) return Promise.resolve(false);
      return runEdit(io, ({ text, fileName }, toSource) => withKeys([key], toSource, ([index]) => renameHeading(text, fileName, index, name)));
    },
    async copy(io) {
      if (!can.value.copy || !io?.getSourceText) return false;
      const source = await io.getSourceText();
      if (!source) return false;
      const sourceHeadings = extractHeadings(source.text, source.fileName);
      const mapped = sourceKeys((key) => matchSourceHeading(headingOf(key), sourceHeadings), selectedKeys.value);
      if (!mapped) {
        reportError('missing_heading');
        return false;
      }
      const copied = copySections(source.text, source.fileName, mapped);
      if (copied.error) {
        reportError(copied.error);
        return false;
      }
      clipboard.value = { lines: copied.lines };
      const written = await writeClipboard(copied.text);
      notify(written ? t('tree.sections_copied', { count: mapped.length }) : t('outline.copy_failed'));
      return written;
    },
    cut(io) {
      if (!can.value.cut) return Promise.resolve(false);
      return runEdit(io, ({ text, fileName }, toSource) => withKeys(selectedKeys.value, toSource, (indexes) => {
        const result = cutSections(text, fileName, indexes);
        return { ...result, onSuccess: () => (clipboard.value = { lines: result.lines }) };
      }));
    },
    paste(io) {
      if (!can.value.paste) return Promise.resolve(false);
      const lines = clipboard.value.lines;
      return runEdit(io, ({ text, fileName }, toSource) => withKeys([targetKey.value], toSource, ([index]) => pasteSections(text, fileName, lines, index)));
    },
    duplicate(io) {
      if (!can.value.duplicate) return Promise.resolve(false);
      return runEdit(io, ({ text, fileName }, toSource) => withKeys(selectedKeys.value, toSource, (indexes) => duplicateSections(text, fileName, indexes)));
    },
    delete(io) {
      if (!can.value.delete) return Promise.resolve(false);
      const count = selectedKeys.value.length;
      return runEdit(io, ({ text, fileName }, toSource) => withKeys(selectedKeys.value, toSource, (indexes) => ({
        ...deleteSections(text, fileName, indexes),
        onSuccess: () => notify(t('tree.sections_deleted', { count }))
      })));
    },
    move(io, target, position) {
      if (!can.value.drag) {
        notify(t('tree.drag_comment_locked'));
        return Promise.resolve(false);
      }
      return runEdit(io, ({ text, fileName }, toSource) => withKeys([...selectedKeys.value, target], toSource, (indexes) => {
        const targetIndex = indexes.pop();
        return moveSections(text, fileName, indexes, targetIndex, position);
      }));
    },
    selectAll() {
      selection.selectAll(orderedKeys.value);
    }
  };
}
