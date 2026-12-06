import { useEffect, useRef } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { contextMenuState } from '@global/popup/context-menu.js';
import { MATH_LAYERS } from '../markdown/math.js';

const OWN_KEYS = '.global-popover';
const EDITOR_ROOT = '.rich-cell-editor';

let MarkdownEditor = null;

export const provideCellEditor = (component) => { MarkdownEditor = component; };
export const hasCellEditor = () => MarkdownEditor !== null;

const unifyBreaks = text => String(text ?? '').replace(/\r\n?/g, '\n');
const isComposing = event => event.isComposing || event.keyCode === 229;
const stop = event => event.stopPropagation();

export function RichCellEditor({ type, value, onChange, onKey, onBlur, getPath, caret = 'end', autoFocus = false, isolated = true }) {
  const rootRef = useRef(null);
  const editorRef = useRef(null);
  const latest = useRef({});
  latest.current = { value, onChange, onKey, onBlur };

  const syncValue = () => {
    const editor = editorRef.current;
    const next = unifyBreaks(latest.current.value);
    if (editor && editor.getText() !== next) editor.setText(next);
  };
  useEffect(syncValue, [value]);

  const onReady = (editor) => {
    editorRef.current = editor;
    syncValue();
    if (!autoFocus) return;
    editor.focus();
    editor.setCaret(caret);
  };
  const release = () => { editorRef.current = null; };
  const report = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = editor.getText();
    if (text !== unifyBreaks(latest.current.value)) latest.current.onChange(text);
  };
  const onKeyDownCapture = (event) => {
    if (!editorRef.current || isComposing(event) || event.target.closest(OWN_KEYS)) return;
    if (event.target.closest(EDITOR_ROOT) !== rootRef.current) return;
    latest.current.onKey?.(event, editorRef.current);
  };
  const onFocusOut = () => {
    setTimeout(() => {
      const root = rootRef.current;
      if (!root?.isConnected || root.contains(document.activeElement) || document.activeElement?.closest(MATH_LAYERS) || contextMenuState.peek()) return;
      latest.current.onBlur?.();
    });
  };

  const contained = isolated ? { onKeyDown: stop, onMouseDown: stop, onPointerDown: stop, onClick: stop, onDblClick: stop, onContextMenu: stop } : {};
  return html`
    <div class="rich-cell-editor" data-type=${type} ref=${rootRef} onKeyDownCapture=${onKeyDownCapture} onFocusOut=${onFocusOut} ...${contained}>
      <${MarkdownEditor} embedded=${true} compact=${true} getText=${() => unifyBreaks(latest.current.value)} getPath=${getPath} onReady=${onReady} onChange=${report} onError=${release} onRemove=${release} />
    </div>
  `;
}
