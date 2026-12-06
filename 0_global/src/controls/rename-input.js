import { useEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';

const stopPropagation = event => event.stopPropagation();

export function RenameInput({ value, selectEnd = value.length, className, onCommit, onCancel }) {
  const inputRef = useRef(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(0, selectEnd);
  }, []);
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') onCommit(event.currentTarget.value);
    else if (event.key === 'Escape') onCancel();
  };
  return html`<input ref=${inputRef} class=${className} value=${value} autocomplete="off" spellcheck=${false} onKeyDown=${onKeyDown} onBlur=${onCancel} onClick=${stopPropagation} onDblClick=${stopPropagation} onPointerDown=${stopPropagation} onMouseDown=${stopPropagation} />`;
}
