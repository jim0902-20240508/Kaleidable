import { syntaxTree } from '@codemirror/language';
import { Facet } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { HEADING_NODE } from './headings.js';
import { htmlBlocksChanged, isInsideHtml } from './html.js';

const OPENING_MARK = /^[ \t]{0,3}#{1,9}[ \t]+/;
const CLOSING_MARK = /[ \t]+#+[ \t]*$/;
const PAGE_TOLERANCE = 1;

const stickyOptions = Facet.define({ combine: values => values[0] ?? { levels: 0, paged: false, trailsOf: () => [] } });

function headingsOf(state) {
  const headings = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      const level = HEADING_NODE.exec(node.name)?.[1];
      if (!level || isInsideHtml(state, node.from)) return;
      const line = state.doc.lineAt(node.from);
      const text = line.text.replace(OPENING_MARK, '').replace(CLOSING_MARK, '');
      headings.push({ from: line.from, number: line.number, level: Number(level), depth: Number(level), text });
    },
  });
  return headings;
}

function outlineOf(state) {
  const headings = headingsOf(state);
  return { headings, trails: state.facet(stickyOptions).trailsOf(headings, heading => heading) };
}

function chainAt({ headings, trails }, position) {
  const index = headings.findLastIndex(heading => heading.from < position);
  return index < 0 ? [] : [...trails[index], headings[index]];
}

class StickyHeadings {
  constructor(view) {
    this.view = view;
    this.outline = outlineOf(view.state);
    this.height = 0;
    this.shown = '';
    this.dom = view.dom.appendChild(document.createElement('div'));
    this.dom.className = 'cm-sticky-headings';
    this.paged = view.state.facet(stickyOptions).paged;
    this.onScroll = () => this.schedule();
    this.dom.addEventListener('wheel', (event) => {
      if (!this.paged) view.scrollDOM.scrollTop += event.deltaY;
    }, { passive: true });
    if (this.paged) return;
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
    this.schedule();
  }

  update(update) {
    const parsed = update.docChanged || htmlBlocksChanged(update) || syntaxTree(update.startState) !== syntaxTree(update.state);
    if (parsed) this.outline = outlineOf(update.state);
    if (!this.paged && (parsed || update.geometryChanged || update.viewportChanged)) this.schedule();
  }

  schedule() {
    this.view.requestMeasure({ key: this, read: () => this.measure(), write: layout => this.draw(layout) });
  }

  chain(position) {
    return chainAt(this.outline, position).slice(0, this.view.state.facet(stickyOptions).levels);
  }

  pageRows(top) {
    return top > PAGE_TOLERANCE ? this.chain(this.view.lineBlockAtHeight(top + PAGE_TOLERANCE).from) : [];
  }

  layout(rows) {
    const { view } = this;
    const frame = view.dom.getBoundingClientRect();
    const scroller = view.scrollDOM.getBoundingClientRect();
    const content = view.contentDOM.getBoundingClientRect();
    const gutters = view.dom.querySelector('.cm-gutters')?.getBoundingClientRect();
    const start = gutters?.left ?? content.left;
    return {
      rows,
      top: (scroller.top - frame.top) / view.scaleY,
      left: (start - frame.left) / view.scaleX,
      width: (content.right - start) / view.scaleX,
      numberWidth: (gutters?.width ?? 0) / view.scaleX,
    };
  }

  measure() {
    const { view } = this;
    const limit = view.state.facet(stickyOptions).levels;
    const top = (view.scrollDOM.getBoundingClientRect().top - view.documentTop) / view.scaleY;
    const chainBelow = rows => this.chain(view.lineBlockAtHeight(top + rows * view.defaultLineHeight).from);
    let count = 0;
    while (top > 0 && count < limit && chainBelow(count).length > count) count += 1;
    return this.layout(count > 0 ? chainBelow(count).slice(0, count) : []);
  }

  draw({ rows, top, left, width, numberWidth }) {
    Object.assign(this.dom.style, { top: `${top}px`, left: `${left}px`, width: `${width}px` });
    const key = JSON.stringify([rows, this.view.defaultLineHeight]);
    if (key !== this.shown) {
      this.shown = key;
      this.dom.replaceChildren(...rows.map(heading => this.row(heading)));
    }
    this.dom.querySelectorAll('.cm-sticky-number').forEach((element) => {
      element.hidden = numberWidth === 0;
      element.style.width = `${numberWidth}px`;
    });
    this.height = this.dom.offsetHeight;
  }

  row({ from, number, level, text }) {
    const element = document.createElement('div');
    element.className = `cm-sticky-heading global-sticky-row level-${level}`;
    element.style.height = `${this.view.defaultLineHeight}px`;
    const part = (className, content) => {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = content;
      return span;
    };
    element.append(part('cm-sticky-number', String(number)), part('cm-sticky-title', text));
    element.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      this.view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'start' }) });
      this.view.focus();
    });
    return element;
  }

  destroy() {
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
    this.dom.remove();
  }
}

const plugin = ViewPlugin.fromClass(StickyHeadings, {
  provide: provided => EditorView.scrollMargins.of(view => ({ top: view.plugin(provided)?.height ?? 0 })),
});

export const stickyHeadings = ({ levels = 0, trailsOf, paged = false } = {}) => (levels > 0 ? [stickyOptions.of({ levels, trailsOf, paged }), plugin] : []);

export function pagedHeadings(view) {
  const sticky = view.plugin(plugin);
  if (!sticky) return null;
  return {
    heightAt: top => sticky.pageRows(top).length * view.defaultLineHeight,
    read: top => sticky.layout(sticky.pageRows(top)),
    draw: layout => sticky.draw(layout),
  };
}
