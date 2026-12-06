import { isolateHistory } from '@codemirror/commands';

const isFilled = line => line.text.trim() !== '';

export function replaceBlockText(view, from, to, insert) {
  const { doc } = view.state;
  const first = doc.lineAt(from);
  const last = doc.lineAt(to);
  const before = first.number > 1 && isFilled(doc.line(first.number - 1)) ? '\n' : '';
  const next = last.number < doc.lines ? doc.line(last.number + 1) : null;
  const after = !next || isFilled(next) ? '\n' : '';
  const text = `${before}${insert}${after}`;
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + before.length + insert.length + 1 }, annotations: isolateHistory.of('full') });
  view.focus();
}
