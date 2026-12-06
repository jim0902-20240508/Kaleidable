import { batch, computed, signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { copyText, showToast } from '@global/overlay/toast.js';
import { joinCategory, splitCategory } from '@global/config/category.js';

const ACTIVE_KEY = 'kaleidable_outline_dry';
const CHINESE_RUN = /[一-鿿]+/g;
const ENGLISH_WORD = /[A-Za-z]{3,}/g;
const DEFAULT_CHILD_LIMIT = 5;

function comparableParts(text) {
  const pairs = (text.match(CHINESE_RUN) ?? []).flatMap(run => Array.from({ length: run.length - 1 }, (_, index) => run.slice(index, index + 2)));
  const words = (text.match(ENGLISH_WORD) ?? []).map(word => word.toLowerCase());
  return new Set([...pairs, ...words]);
}

function repeats(text, ancestors) {
  const parts = [...comparableParts(text)];
  return ancestors.some((ancestor) => {
    const known = comparableParts(ancestor);
    return parts.some(part => known.has(part));
  });
}

const LEGACY_SEPARATOR = ' › ';
const allowedPath = path => joinCategory(path.includes(LEGACY_SEPARATOR) ? path.split(LEGACY_SEPARATOR) : splitCategory(path));

const walk = (nodes, ancestors = []) => nodes.flatMap(node => [{ node, ancestors }, ...walk(node.children, [...ancestors, node])]);

export function findDryProblems(tree, { childLimit = DEFAULT_CHILD_LIMIT, allowed = [] } = {}) {
  const allowedPaths = new Set(allowed.map(allowedPath));
  return walk(tree).flatMap(({ node, ancestors }) => {
    const above = ancestors.map(item => item.heading.text);
    const titles = [...above, node.heading.text];
    const path = joinCategory(titles);
    if (allowedPaths.has(path)) return [];
    const base = { index: node.index, line: node.heading.line, path, count: node.direct, ancestors: ancestors.map(item => item.index) };
    return [
      repeats(node.heading.text, above) && { ...base, kind: 'repeat' },
      node.direct > childLimit && { ...base, kind: 'children' },
    ].filter(Boolean);
  });
}

const KIND_ICONS = { repeat: 'copyPlus', children: 'listOrdered' };
const withLine = (line, text) => (line ? `L${line} ${text}` : text);

function readActive() {
  try {
    return localStorage.getItem(ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

function storeActive(active) {
  try {
    localStorage.setItem(ACTIVE_KEY, active ? '1' : '0');
  } catch {}
}

const dryOptions = () => window.APP_STATE?.dry ?? {};

export function createDryCheck(outline, onNavigate) {
  const active = signal(readActive());
  const problems = computed(() => (active.value ? findDryProblems(outline.tree.value, dryOptions()) : []));
  const wet = computed(() => new Set(problems.value.map(problem => problem.index)));

  function setActive(next) {
    active.value = next;
    storeActive(next);
  }

  function jump({ index, ancestors }) {
    const heading = outline.headings.peek()[index];
    if (!heading) return;
    batch(() => {
      outline.searchText.value = '';
      outline.expandOverrides.value = new Map([...outline.expandOverrides.peek(), ...ancestors.map(ancestor => [ancestor, true])]);
      outline.activeIndex.value = index;
      outline.revealRequest.value += 1;
    });
    onNavigate(heading);
  }

  async function copyReport(found) {
    const report = found.map(({ text }) => text).join('\n');
    showToast(t(await copyText(report) ? 'dry.copied' : 'outline.copy_failed', { count: found.length }));
  }

  function openMenu({ x, y }) {
    setActive(true);
    const options = dryOptions();
    const limit = options.childLimit ?? DEFAULT_CHILD_LIMIT;
    const found = problems.value.map(problem => ({ problem, text: withLine(problem.line, t(`dry.${problem.kind}`, { path: problem.path, count: problem.count, limit })) }));
    const lines = found.map(({ problem, text }) => ({ icon: KIND_ICONS[problem.kind], text, onSelect: () => jump(problem) }));
    openContextMenu({
      x,
      y,
      items: [
        { icon: 'x', text: t('dry.turn_off'), onSelect: () => setActive(false) },
        { icon: 'copy', text: t('dry.copy_report'), disabled: found.length === 0, onSelect: () => copyReport(found) },
        ...(lines.length > 0 ? lines : [{ icon: 'check', text: t('dry.none'), disabled: true }]),
      ],
    });
  }

  return { openMenu, wetClass: index => (wet.value.has(index) ? 'outline-wet' : '') };
}
