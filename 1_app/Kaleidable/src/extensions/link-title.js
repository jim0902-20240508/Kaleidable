import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { Facet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { cleanTitle, hostName, isBlacklisted, isImageUrl, keepsRawUrl, linkAt, loneUrl, markdownLink, selectedLink, withScheme } from '../markdown/link-text.js';

const CODE_NODES = ['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'];

export const linkTitles = Facet.define({ combine: values => values[0] ?? null });

const addPending = StateEffect.define({ map: (value, changes) => ({ ...value, from: changes.mapPos(value.from, 1), to: changes.mapPos(value.to, -1) }) });
const removePending = StateEffect.define();

class PendingLabel extends WidgetType {
  constructor(label) {
    super();
    this.label = label;
  }

  eq(other) {
    return other.label === this.label;
  }

  toDOM() {
    const element = document.createElement('span');
    element.className = 'cm-link-pending';
    element.textContent = this.label;
    return element;
  }
}

const pendingLinks = StateField.define({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(addPending)) {
        const { id, from, to, label } = effect.value;
        next = next.update({ add: [Decoration.mark({ id }).range(from, to), Decoration.widget({ widget: new PendingLabel(label), side: 1, id }).range(to)] });
      }
      if (effect.is(removePending)) next = next.update({ filter: (from, to, mark) => mark.spec.id !== effect.value });
    }
    return next;
  },
  provide: field => EditorView.decorations.from(field),
});

const jobs = new Map();
const liveViews = new Set();
const draggingViews = new WeakSet();
let nextJob = 0;

function pendingIn(view) {
  const found = [];
  for (const cursor = view.state.field(pendingLinks, false)?.iter(); cursor?.value; cursor.next()) {
    if (!cursor.value.spec.widget) found.push({ id: cursor.value.spec.id, from: cursor.from, to: cursor.to });
  }
  return found;
}

function settleIn(view, { id, from, to }) {
  const job = jobs.get(id);
  if (job && !job.done) return;
  const unchanged = job?.link && view.state.sliceDoc(from, to) === job.expected;
  jobs.delete(id);
  view.dispatch({
    effects: removePending.of(id),
    ...(unchanged ? { changes: { from, to, insert: job.link }, annotations: isolateHistory.of('full') } : {}),
  });
}

function deliver(id, service) {
  for (const view of liveViews) {
    const mark = pendingIn(view).find(item => item.id === id);
    if (!mark) continue;
    settleIn(view, mark);
    return;
  }
  if (jobs.get(id)?.link) service.closed();
}

const resumePending = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    liveViews.add(view);
    this.timer = setTimeout(() => pendingIn(view).forEach(mark => settleIn(view, mark)));
  }

  destroy() {
    clearTimeout(this.timer);
    liveViews.delete(this.view);
  }
});

async function fetchInto(id, url, service) {
  const job = jobs.get(id);
  try {
    const title = cleanTitle(await service.fetchTitle(withScheme(url)), service.settings().maxLength);
    if (!title) throw new Error(service.emptyTitle());
    job.link = markdownLink(title, url);
  } catch (error) {
    service.failed(error.message);
  }
  job.done = true;
  deliver(id, service);
}

function requestTitle(view, { from, to, url, insert }) {
  const service = view.state.facet(linkTitles);
  const { blacklist } = service.settings();
  const replaced = insert === undefined ? {} : { changes: { from, to, insert }, selection: { anchor: from + insert.length } };
  if (isBlacklisted(url, blacklist)) {
    const link = markdownLink(cleanTitle(hostName(url)), url);
    view.dispatch({ changes: { from, to, insert: link }, selection: { anchor: from + link.length }, annotations: isolateHistory.of('full'), scrollIntoView: true });
    return;
  }
  const end = insert === undefined ? to : from + insert.length;
  const id = `${Date.now()}-${nextJob += 1}`;
  jobs.set(id, { expected: insert ?? view.state.sliceDoc(from, to), done: false, link: '' });
  view.dispatch({ ...replaced, effects: addPending.of({ id, from, to: end, label: service.pendingLabel() }), annotations: isolateHistory.of('full'), scrollIntoView: true });
  fetchInto(id, url, service);
}

function isInCode(state, position) {
  return [-1, 1].some((side) => {
    for (let node = syntaxTree(state).resolveInner(position, side); node; node = node.parent) {
      if (CODE_NODES.includes(node.name) && node.from < position && position < node.to) return true;
    }
    return false;
  });
}

export function pasteLink(view, text) {
  const service = view.state.facet(linkTitles);
  const url = loneUrl(text);
  const { ranges, main } = view.state.selection;
  if (!service || !url || isImageUrl(url) || ranges.length > 1 || navigator.onLine === false) return false;
  const { from, to } = main;
  const line = view.state.doc.lineAt(from);
  if (isInCode(view.state, from) || keepsRawUrl(line.text.slice(0, from - line.from))) return false;
  if (service.settings().keepSelection && from < to) {
    const link = markdownLink(view.state.sliceDoc(from, to), url);
    view.dispatch({ changes: { from, to, insert: link }, selection: { anchor: from + link.length }, annotations: isolateHistory.of('full'), scrollIntoView: true });
    return true;
  }
  requestTitle(view, { from, to, url, insert: url });
  return true;
}

export function enhanceLink(view) {
  const { from, to, head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  const base = from < to ? from : line.from;
  const found = from < to ? selectedLink(view.state.sliceDoc(from, to)) : linkAt(line.text, head - line.from);
  if (!view.state.facet(linkTitles) || !found) return false;
  requestTitle(view, { from: base + found.from, to: base + found.to, url: found.url });
  return true;
}

const handlers = EditorView.domEventHandlers({
  paste(event, view) {
    if (event.defaultPrevented || !view.state.facet(linkTitles)?.settings().onPaste) return false;
    if (!pasteLink(view, event.clipboardData?.getData('text/plain'))) return false;
    event.preventDefault();
    return true;
  },
  dragstart(event, view) {
    draggingViews.add(view);
    return false;
  },
  dragend(event, view) {
    draggingViews.delete(view);
    return false;
  },
  drop(event, view) {
    if (event.defaultPrevented || draggingViews.has(view) || !view.state.facet(linkTitles)?.settings().onDrop) return false;
    const text = event.dataTransfer?.getData('text/plain');
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (position === null || !loneUrl(text)) return false;
    view.dispatch({ selection: { anchor: position } });
    if (!pasteLink(view, text)) return false;
    event.preventDefault();
    view.focus();
    return true;
  },
});

export const linkTitleExtension = [pendingLinks, resumePending, handlers];
