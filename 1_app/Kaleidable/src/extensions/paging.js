import { syntaxTree } from '@codemirror/language';
import { EditorView, ViewPlugin, scrollPastEnd } from '@codemirror/view';
import { pageAt, splitPages } from '../markdown/paging.js';
import { pagedHeadings } from './sticky-headings.js';
import { tableRows } from './table.js';

const SCROLL_TOLERANCE = 1;
const SETTLE_PASSES = 4;
const INFO_KEYS = ['current', 'count', 'from', 'to', 'total'];

const controllers = new WeakMap();

const pagingUpdates = ViewPlugin.fromClass(class {
  update(update) {
    controllers.get(update.view)?.update(update);
  }
});

const scrollToPage = EditorView.scrollHandler.of((view, range) => controllers.get(view)?.seekTo(range.head) ?? false);

export const pagingExtension = [
  pagingUpdates,
  scrollToPage,
  scrollPastEnd(),
  EditorView.editorAttributes.of({ class: 'cm-paged' }),
];

function positionHeight(view, position) {
  const coords = view.coordsAtPos(position);
  return coords ? (coords.top - view.documentTop) / view.scaleY : view.lineBlockAt(position).top;
}

function lineStartAt(view, height) {
  const block = view.lineBlockAtHeight(height);
  return tableRows(view, block).find(row => height < row.bottom)?.from ?? block.from;
}

function anchorHeight(view, { position, offset }) {
  const block = view.lineBlockAt(position);
  const row = position === block.from ? null : tableRows(view, block).find(({ from }) => from === position);
  return (row ?? block).top + offset;
}

function describePage(view, pages, current) {
  const { doc } = view.state;
  const { top, bottom } = pages[current];
  const lineAt = height => doc.lineAt(lineStartAt(view, height)).number;
  return { current, count: pages.length, from: lineAt(top + SCROLL_TOLERANCE), to: lineAt(Math.max(top, bottom - SCROLL_TOLERANCE)), total: doc.lines };
}

class PagingController {
  constructor(view, { anchor, onChange, createWheelPaging }) {
    this.view = view;
    this.onChange = onChange;
    this.pages = [{ top: 0, bottom: 0 }];
    this.current = 0;
    this.requestedPage = null;
    this.seek = null;
    this.passes = 0;
    this.anchor = anchor;
    this.moved = false;
    this.info = null;
    this.dragging = false;
    this.stopped = false;
    this.request = { key: this, read: () => this.measure(), write: result => this.apply(result) };
    this.wheel = createWheelPaging({ current: () => this.current, count: () => this.pages.length, show: next => this.show(next) });
    this.bind();
    this.schedule();
  }

  bind() {
    const { dom, scrollDOM } = this.view;
    this.events = new AbortController();
    const { signal } = this.events;
    const endDrag = () => this.endDrag();
    dom.addEventListener('wheel', this.wheel.onWheel, { passive: false, signal });
    scrollDOM.addEventListener('scroll', () => this.onScroll(), { passive: true, signal });
    scrollDOM.addEventListener('pointerdown', (event) => { this.dragging = event.button === 0; }, { signal });
    ['pointerup', 'pointercancel', 'blur'].forEach(name => window.addEventListener(name, endDrag, { signal }));
    this.observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.schedule()) : null;
    this.observer?.observe(scrollDOM);
  }

  visibleHeights() {
    const page = this.pages[this.current];
    return { top: page.top + SCROLL_TOLERANCE, bottom: Math.max(page.top, page.bottom - SCROLL_TOLERANCE) };
  }

  schedule() {
    if (!this.stopped) this.view.requestMeasure(this.request);
  }

  update(update) {
    if (update.docChanged && this.anchor) this.anchor = { ...this.anchor, position: update.changes.mapPos(this.anchor.position) };
    if (update.docChanged && this.seek !== null) this.seek = update.changes.mapPos(this.seek);
    if (update.docChanged || update.geometryChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.schedule();
  }

  seekTo(position) {
    if (this.stopped || this.dragging) return false;
    this.moved = true;
    this.requestedPage = null;
    this.seek = position;
    this.passes = SETTLE_PASSES;
    this.schedule();
    return true;
  }

  show(page) {
    this.moved = true;
    this.current = this.wheel.clampPage(page, this.pages.length);
    this.requestedPage = this.current;
    this.seek = null;
    this.passes = SETTLE_PASSES;
    this.schedule();
  }

  isAligned() {
    return Math.abs(this.view.scrollDOM.scrollTop - this.scrollTopOf(this.current)) <= SCROLL_TOLERANCE;
  }

  scrollTopOf(page) {
    return this.view.documentPadding.top + this.pages[page].top - (this.pages[page].reserved ?? 0);
  }

  onScroll() {
    if (this.isAligned() || this.requestedPage !== null || this.seek !== null) return;
    if (this.dragging) {
      this.view.scrollDOM.style.clipPath = 'none';
      return;
    }
    this.moved = true;
    const { scrollTop, clientHeight } = this.view.scrollDOM;
    this.requestedPage = pageAt(this.pages, scrollTop - this.view.documentPadding.top + clientHeight / 2);
    this.passes = SETTLE_PASSES;
    this.schedule();
  }

  endDrag() {
    if (!this.dragging) return;
    this.dragging = false;
    if (!this.isAligned()) this.seekTo(this.view.state.selection.main.head);
  }

  choosePage(pages) {
    if (this.requestedPage !== null) return this.wheel.clampPage(this.requestedPage, pages.length);
    if (this.seek !== null) return pageAt(pages, positionHeight(this.view, this.seek));
    if (!this.anchor) return 0;
    return pageAt(pages, anchorHeight(this.view, this.anchor) + SCROLL_TOLERANCE);
  }

  measure() {
    const { view } = this;
    const viewHeight = view.scrollDOM.clientHeight;
    if (this.stopped || this.dragging || viewHeight < 1 || !view.dom.isConnected) return null;
    const headings = pagedHeadings(view);
    const pages = splitPages({
      reservedAt: headings?.heightAt,
      contentHeight: view.lineBlockAt(view.state.doc.length).bottom,
      viewHeight,
      lineHeight: view.defaultLineHeight,
      blockAt: height => view.lineBlockAtHeight(height),
      cutsOf: block => tableRows(view, block).slice(1).map(row => row.bottom),
    });
    const current = this.choosePage(pages);
    const block = view.lineBlockAtHeight(pages[current].top + SCROLL_TOLERANCE);
    const fitHeight = Math.ceil(view.documentPadding.top + view.lineBlockAt(view.state.doc.length).bottom) + SCROLL_TOLERANCE;
    const sticky = headings && { draw: headings.draw, layout: headings.read(pages[current].top) };
    return { pages, current, viewHeight, fitHeight, sticky, anchor: { position: block.from, offset: pages[current].top - block.top }, info: describePage(view, pages, current) };
  }

  apply(result) {
    if (!result || this.stopped) return;
    const { pages, current, viewHeight, fitHeight, sticky, anchor, info } = result;
    const { dom, scrollDOM } = this.view;
    dom.style.setProperty('--markdown-paged-height', `${fitHeight}px`);
    this.pages = pages;
    this.current = current;
    if (this.requestedPage !== null || this.seek !== null || !this.anchor) this.anchor = anchor;
    this.settle();
    const { top, bottom, reserved = 0 } = pages[current];
    const blank = Math.max(0, viewHeight - reserved - (bottom - top));
    scrollDOM.style.clipPath = `inset(${reserved}px 0 ${blank}px 0)`;
    sticky?.draw(sticky.layout);
    if (!this.isAligned()) scrollDOM.scrollTop = this.scrollTopOf(current);
    if (this.info && INFO_KEYS.every(key => this.info[key] === info[key])) return;
    this.info = info;
    this.onChange(info, this.moved);
  }

  settle() {
    this.passes = Math.max(0, this.passes - 1);
    if (this.passes > 0) {
      this.schedule();
      return;
    }
    this.requestedPage = null;
    this.seek = null;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events.abort();
    this.observer?.disconnect();
    this.wheel.cancel();
    controllers.delete(this.view);
  }
}

export function attachPaging(view, options) {
  const controller = new PagingController(view, options);
  controllers.set(view, controller);
  return { show: next => controller.show(next), stop: () => controller.stop(), getAnchor: () => controller.anchor, visibleHeights: () => controller.visibleHeights() };
}
