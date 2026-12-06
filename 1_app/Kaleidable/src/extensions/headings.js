import { syntaxTree } from '@codemirror/language';
import { BlockWrapper, EditorView, ViewPlugin } from '@codemirror/view';
import { htmlBlocksChanged, isInsideHtml } from './html.js';

const DEEP_LEVELS = [7, 8, 9];
const DEEP_HEADING = /^(#{7,9})(?:[ \t]|$)/;
const CLOSING_MARK = /[ \t](#+)[ \t]*$/;
export const HEADING_NODE = /^(?:ATX|Setext)Heading(\d)$/;

const deepHeadingLevel = line => DEEP_HEADING.exec(line.text.slice(line.pos))?.[1].length ?? 0;

function parseDeepHeading(context, line) {
  const level = deepHeadingLevel(line);
  if (!level) return false;
  const start = context.lineStart + line.pos;
  const text = line.text.slice(line.pos);
  const closing = CLOSING_MARK.exec(text.slice(level));
  const closingStart = closing ? level + closing.index + 1 : text.length;
  const marks = [context.elt('HeaderMark', start, start + level)];
  marks.push(...context.parser.parseInline(text.slice(level + 1, closingStart), start + level + 1));
  if (closing) marks.push(context.elt('HeaderMark', start + closingStart, start + closingStart + closing[1].length));
  context.nextLine();
  context.addElement(context.elt(`ATXHeading${level}`, start, start + text.length, marks));
  return true;
}

export const deepHeadingSyntax = {
  defineNodes: DEEP_LEVELS.map(level => ({ name: `ATXHeading${level}`, block: true })),
  parseBlock: [{
    name: 'DeepHeading',
    after: 'ATXHeading',
    parse: parseDeepHeading,
    endLeaf: (context, line) => deepHeadingLevel(line) > 0,
  }],
};

const wrappers = Array.from({ length: 9 }, (_, index) => BlockWrapper.create({ tagName: `h${index + 1}` }));

function wrapHeadings(view) {
  const ranges = new Map();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        const level = HEADING_NODE.exec(node.name)?.[1];
        if (!level || isInsideHtml(view.state, node.from)) return;
        const start = view.state.doc.lineAt(node.from).from;
        ranges.set(start, wrappers[level - 1].range(start, view.state.doc.lineAt(node.to).to));
      },
    });
  }
  return BlockWrapper.set([...ranges.values()], true);
}

export const headingElements = ViewPlugin.fromClass(class {
  constructor(view) {
    this.wrappers = wrapHeadings(view);
  }

  update(update) {
    if (update.docChanged || update.viewportChanged || htmlBlocksChanged(update) || syntaxTree(update.startState) !== syntaxTree(update.state)) this.wrappers = wrapHeadings(update.view);
  }
}, { provide: plugin => EditorView.blockWrappers.of(view => view.plugin(plugin)?.wrappers ?? BlockWrapper.set([])) });
