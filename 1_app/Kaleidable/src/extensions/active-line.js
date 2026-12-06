import { Decoration, EditorView } from '@codemirror/view';

const activeLine = Decoration.line({ class: 'cm-activeLine' });

function cursorLines({ doc, selection }) {
  const starts = selection.ranges.filter(range => range.empty).map(range => doc.lineAt(range.head).from);
  return Decoration.set([...new Set(starts)].sort((a, b) => a - b).map(from => activeLine.range(from)));
}

export const cursorLineHighlight = EditorView.decorations.compute(['selection', 'doc'], cursorLines);
