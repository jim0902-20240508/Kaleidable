import '../extensions/theme-names.js';
import { cursorLineHighlight } from '../extensions/active-line.js';
import { Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, drawSelection, dropCursor, keymap, lineNumbers } from '@codemirror/view';
import { fieldRanges } from '../source/field-ranges.js';
import {
  addCursorAbove, addCursorBelow, defaultKeymap, history, indentWithTab, isolateHistory, moveLineDown, moveLineUp, redo, undo,
} from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { indentOnInput, indentUnit } from '@codemirror/language';
import { GFM } from '@lezer/markdown';
import {
  additionalMarkdownSyntaxTags, baseTheme, blockQuoteExtension, bulletListExtension, clickLinkExtension,
  codeBlockDecorationsExtension, codeFenceTheme, defaultHideExtensions, escapeMarkdownSyntaxExtension,
  frontmatterMarkdownSyntaxExtension, horizonalRuleExtension, nestedLinkAsPlainText,
  prosemarkMarkdownFormattingKeymap, taskExtension,
} from '@prosemark/core';
import { customExtension, customSyntax } from '../extensions/custom-syntax.js';
import { batchReplacements, findExtension, findMatch, matchPosition, previewMatches, replacementsInView, selectMatch, showMatches } from '../extensions/find.js';
import { deepHeadingSyntax, headingElements } from '../extensions/headings.js';
import { inlineRenderer } from '../extensions/hover-expand.js';
import { htmlExtension, htmlRenderer } from '../extensions/html.js';
import { blockMenu, tableBlockMenu } from '../extensions/table-blocks.js';
import { listMarks } from '../extensions/list-marks.js';
import { leadTabs } from '../extensions/lead-tabs.js';
import { hideLines, lineFilterExtension } from '../extensions/line-filter.js';
import { markdownHighlight, tableMarkSyntax } from '../extensions/highlight.js';
import { attachPaging, pagingExtension } from '../extensions/paging.js';
import { calloutExtension } from '../extensions/callout.js';
import { formulaSelected, mathExtension, mathRenderer, mathSyntax } from '../extensions/math.js';
import { imageExtension, resources } from '../extensions/images.js';
import { wikiExtension, wikiSyntax } from '../extensions/wikilink.js';
import { clickOnlyLinks, steadyPointerExtension } from '../extensions/pointer.js';
import { revealOnRelease } from '../extensions/reveal.js';
import { insertTable, tableExtension, tableMount } from '../extensions/table.js';
import { keepingPlace } from '../extensions/history-place.js';
import { jumpMark, markJump } from '../extensions/jump-mark.js';
import { enhanceLink, linkTitleExtension, linkTitles, pasteLink } from '../extensions/link-title.js';
import { softIndent } from '../extensions/soft-indent.js';
import { stickyHeadings } from '../extensions/sticky-headings.js';
import { convertToTraditional, textCommands } from './commands/apply.js';
import { minimalChange } from './table/source.js';

const APP_KEYS = ['Escape', 'Mod-Enter', 'Alt-ArrowUp', 'Alt-ArrowDown', 'Mod-Alt-ArrowUp', 'Mod-Alt-ArrowDown'];

const syntax = [GFM, additionalMarkdownSyntaxTags, frontmatterMarkdownSyntaxExtension, nestedLinkAsPlainText, escapeMarkdownSyntaxExtension, deepHeadingSyntax, tableMarkSyntax, mathSyntax, customSyntax, wikiSyntax];
const rendering = [
  defaultHideExtensions, blockQuoteExtension, bulletListExtension, taskExtension, horizonalRuleExtension, clickLinkExtension,
  softIndent, leadTabs, codeBlockDecorationsExtension,
  customExtension, htmlExtension, tableExtension, imageExtension, wikiExtension, calloutExtension, mathExtension,
];
const renderingMode = new Compartment();
const numbering = new Compartment();
const indentation = new Compartment();
const appearance = [markdownHighlight, headingElements, baseTheme, codeFenceTheme, EditorView.darkTheme.of(true), EditorView.lineWrapping];
const editorKeys = [...defaultKeymap.filter(({ key }) => !APP_KEYS.includes(key)), indentWithTab];

const formatCommand = shortcut => prosemarkMarkdownFormattingKeymap.find(({ key }) => key === shortcut).run;
const commands = { ...textCommands, insertTable, addCursorAbove, addCursorBelow, moveLineUp, moveLineDown, undo, redo, bold: formatCommand('Mod-b'), italic: formatCommand('Mod-i') };

const numberingOf = options => (options.lineNumbers ? lineNumbers() : []);

const indentationOf = ({ tabSize }) => [
  indentUnit.of('\t'),
  EditorState.tabSize.of(tabSize),
];

const selectionText = ({ doc, selection }) => selection.ranges.filter(range => !range.empty).map(({ from, to }) => doc.sliceString(from, to)).join('\n');

const cursorLineNumber = ({ doc, selection }) => doc.lineAt(selection.main.head).number;

function reportCursor(view, onCursor) {
  view.dom.addEventListener('focusin', (event) => {
    const host = event.target.closest?.('.md-table-host');
    if (host) onCursor(view.state.doc.lineAt(view.posAtDOM(host)).number);
  });
  onCursor(cursorLineNumber(view.state));
}

const reportUpdates = ({ onChange, onSelection, onCursor }) => EditorView.updateListener.of((update) => {
  if (update.docChanged) onChange();
  if (!update.docChanged && !update.selectionSet) return;
  onSelection(selectionText(update.state));
  onCursor(cursorLineNumber(update.state));
});

const editing = () => [
  history(),
  EditorState.allowMultipleSelections.of(true),
  drawSelection(),
  dropCursor(),
  indentOnInput(),
  keymap.of(editorKeys),
];

function colorFields(view, delimiter, columnMarks) {
  const builder = new RangeSetBuilder();
  view.visibleRanges.forEach(({ from, to }) => {
    for (let position = from; position <= to;) {
      const line = view.state.doc.lineAt(position);
      fieldRanges(line.text, delimiter).forEach(([start, end], column) => {
        if (end > start && line.from + start >= from) builder.add(line.from + start, line.from + end, columnMarks[column % columnMarks.length]);
      });
      position = line.to + 1;
    }
  });
  return builder.finish();
}

const fieldColors = (delimiter, levels) => {
  const columnMarks = Array.from({ length: levels }, (_, index) => Decoration.mark({ class: `level-${index + 1}` }));
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.decorations = colorFields(view, delimiter, columnMarks);
    }

    update(update) {
      if (update.docChanged || update.viewportChanged) this.decorations = colorFields(update.view, delimiter, columnMarks);
    }
  }, { decorations: plugin => plugin.decorations });
};

const createPlainState = ({ text, delimiter = '', fieldLevels, ...options }) => EditorState.create({
  doc: text,
  extensions: [
    delimiter ? fieldColors(delimiter, fieldLevels) : [],
    numbering.of(numberingOf(options)),
    jumpMark,
    indentation.of(indentationOf(options)),
    findExtension,
    cursorLineHighlight,
    EditorView.darkTheme.of(true),
    editing(),
    reportUpdates(options),
  ],
});

const createState = ({ text, paged, onLink, ...options }) => EditorState.create({
  doc: text,
  extensions: [
    markdown({ extensions: syntax, completeHTMLTags: false, pasteURLAsLink: false }),
    revealOnRelease,
    renderingMode.of(rendering),
    numbering.of(numberingOf(options)),
    jumpMark,
    indentation.of(indentationOf(options)),
    listMarks(options),
    tableMount.of(options.mountTableGrid),
    blockMenu.of(options.openBlockMenu),
    tableBlockMenu,
    htmlRenderer.of(options.renderMarkdown),
    inlineRenderer.of(options.renderInline),
    mathRenderer.of(options.math),
    formulaSelected.of(options.onFormulaSelect),
    resources.of(options.resources),
    findExtension,
    lineFilterExtension,
    cursorLineHighlight,
    paged ? [pagingExtension, stickyHeadings({ ...options.stickyHeadings, paged })] : stickyHeadings(options.stickyHeadings),
    steadyPointerExtension,
    clickOnlyLinks(onLink),
    linkTitles.of(options.linkTitles),
    linkTitleExtension,
    appearance,
    editing(),
    reportUpdates(options),
  ],
});

function selectedText(state) {
  return selectionText(state) || state.doc.lineAt(state.selection.main.head).text;
}

function startAnchor({ doc }, { snapshot, firstLine }) {
  if (snapshot) return snapshot.anchor ?? null;
  return { position: doc.line(Math.min(Math.max(1, firstLine), doc.lines)).from, offset: 0 };
}

export function createMarkdownEditor({ parent, snapshot, cursorAtEnd, firstLine = 1, onPage, createWheelPaging, ...options }) {
  const initialState = options.plain ? createPlainState : createState;
  const view = new EditorView({ parent, state: snapshot?.state ?? initialState(options), scrollTo: options.paged ? undefined : snapshot?.scroll });
  if (snapshot) view.dispatch({ effects: [numbering.reconfigure(numberingOf(options)), indentation.reconfigure(indentationOf(options))] });
  const paging = options.paged ? attachPaging(view, { anchor: startAnchor(view.state, { snapshot, firstLine }), onChange: onPage, createWheelPaging }) : null;
  if (!snapshot && cursorAtEnd) view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  reportCursor(view, options.onCursor);
  const applyChanges = changes => view.dispatch({ changes, annotations: isolateHistory.of('full') });
  const scrolledHeights = () => {
    const top = view.scrollDOM.scrollTop - view.documentPadding.top;
    return { top, bottom: top + view.scrollDOM.clientHeight };
  };
  const visibleHeights = () => paging?.visibleHeights() ?? scrolledHeights();
  const placed = { undo: keepingPlace(undo, visibleHeights), redo: keepingPlace(redo, visibleHeights) };
  return {
    getContent: () => view.state.doc,
    getText: () => view.state.doc.toString(),
    takeSnapshot: () => ({ state: view.state, scroll: view.scrollSnapshot(), anchor: paging?.getAnchor() }),
    focus: () => view.focus(),
    goToLine(number) {
      const { from } = view.state.doc.line(Math.min(number, view.state.doc.lines));
      view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'start' }) });
      markJump(view, from);
      view.focus();
    },
    applyChanges,
    pasteLink: text => !options.plain && pasteLink(view, text),
    enhanceLink: () => !options.plain && enhanceLink(view),
    replaceSelection:text => view.dispatch({ ...view.state.replaceSelection(text), annotations: isolateHistory.of('full'), scrollIntoView: true }),
    isSourceMode: () => options.plain || renderingMode.get(view.state) !== rendering,
    setSourceMode: enabled => options.plain || view.dispatch({ effects: renderingMode.reconfigure(enabled ? [] : rendering) }),
    showMatches: matcher => showMatches(view, matcher),
    hideLines: ranges => options.plain || hideLines(view, ranges),
    find: (matcher, backward) => findMatch(view, matcher, backward),
    matchPosition: matcher => matchPosition(view, matcher),
    selectMatch: (matcher, index) => selectMatch(view, matcher, index),
    setText(text) {
      const change = minimalChange(0, view.state.doc.toString(), text);
      if (change) view.dispatch({ changes: change, userEvent: 'sync' });
    },
    setCaret: place => view.dispatch({ selection: { anchor: place === 'start' ? 0 : view.state.doc.length } }),
    caret() {
      const { doc, selection } = view.state;
      const singleLine = doc.lines === 1 && view.lineBlockAt(0).height < view.defaultLineHeight * 2;
      return { selectionStart: selection.main.from, selectionEnd: selection.main.to, value: doc.toString(), singleLine };
    },
    previewMatches: (matcher, inSelection, index) => previewMatches(view, matcher, inSelection, index),
    replaceAll(matcher, replacement) {
      const { changes, inSelection } = replacementsInView(view, matcher, replacement);
      if (changes.length > 0) applyChanges(changes);
      return { count: changes.length, inSelection };
    },
    runRules(rules, inSelection) {
      const { changes, count } = batchReplacements(view.state, rules, inSelection);
      if (count > 0) applyChanges(changes);
      return count;
    },
    hasSelection: () => view.state.selection.ranges.some(range => !range.empty),
    getSelection: () => selectionText(view.state),
    getSelectedRanges: () => view.state.selection.ranges.filter(range => !range.empty).map(({ from, to }) => ({ from, to })),
    getSelectedText: () => selectedText(view.state),
    convertToTraditional: map => convertToTraditional(view, map),
    run: (name, options) => (placed[name] ?? commands[name])(view, options),
    showPage: next => paging?.show(next),
    stopPaging: () => paging?.stop(),
    destroy() {
      paging?.stop();
      view.destroy();
    },
  };
}
