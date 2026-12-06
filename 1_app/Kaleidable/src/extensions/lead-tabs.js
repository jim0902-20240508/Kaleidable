import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';

const PREFIX = /^(?:> )*\s*/;
const TAB = '\t';

const leadTab = Decoration.mark({ class: 'cm-lead-tab' });

function markLeadTabs(view) {
  const builder = new RangeSetBuilder();
  const { doc } = view.state;
  let done = 0;
  view.visibleRanges.forEach(({ from, to }) => {
    for (let { number } = doc.lineAt(from); number <= doc.lines && doc.line(number).from <= to; number++) {
      if (number <= done) continue;
      done = number;
      const line = doc.line(number);
      const [prefix] = PREFIX.exec(line.text);
      for (let index = prefix.indexOf(TAB); index !== -1; index = prefix.indexOf(TAB, index + 1)) builder.add(line.from + index, line.from + index + 1, leadTab);
    }
  });
  return builder.finish();
}

export const leadTabs = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = markLeadTabs(view);
  }

  update(update) {
    if (update.docChanged || update.viewportChanged) this.decorations = markLeadTabs(update.view);
  }
}, { decorations: plugin => plugin.decorations });
