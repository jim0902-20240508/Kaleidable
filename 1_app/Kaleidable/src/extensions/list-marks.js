import { syntaxTree } from '@codemirror/language';
import { Decoration, ViewPlugin } from '@codemirror/view';
import { listMarkerRange } from '../markdown/commands/lists.js';

const SKIPPED_NODES = new Set(['FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock', 'HorizontalRule', 'Table']);

const listMark = Decoration.mark({ class: 'md-list-mark' });

function isSkipped(tree, position) {
  for (let node = tree.resolveInner(position, 1); node; node = node.parent) {
    if (SKIPPED_NODES.has(node.name)) return true;
  }
  return false;
}

function markLists(view, options) {
  const { doc } = view.state;
  const tree = syntaxTree(view.state);
  const marks = new Map();
  for (const visible of view.visibleRanges) {
    for (let { number } = doc.lineAt(visible.from); number <= doc.lines && doc.line(number).from <= visible.to; number++) {
      const line = doc.line(number);
      const range = listMarkerRange(line.text, options);
      if (range && !isSkipped(tree, line.from + range.from)) marks.set(line.from, listMark.range(line.from + range.from, line.from + range.to));
    }
  }
  return Decoration.set([...marks.values()], true);
}

export const listMarks = options => ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = markLists(view, options);
  }

  update(update) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = markLists(update.view, options);
  }
}, { decorations: plugin => plugin.decorations });
