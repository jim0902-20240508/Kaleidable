import { EditorView } from '@codemirror/view';
import { StyleModule } from 'style-mod';

const createTheme = EditorView.theme;
const usedNames = new Set();

function themeName(spec) {
  const [selector = ''] = Object.keys(spec);
  const purpose = selector.match(/\.(?:cm-)?([\w-]+)/)?.[1] ?? 'editor';
  const base = `cm-theme-${purpose}`;
  let name = base;
  for (let number = 2; usedNames.has(name); number++) name = `${base}-${number}`;
  usedNames.add(name);
  return name;
}

EditorView.theme = (spec, options) => {
  const { newName } = StyleModule;
  StyleModule.newName = () => themeName(spec);
  try {
    return createTheme.call(EditorView, spec, options);
  } finally {
    StyleModule.newName = newName;
  }
};
