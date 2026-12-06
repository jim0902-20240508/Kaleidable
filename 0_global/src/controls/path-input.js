import { useEffect, useMemo, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { SuggestInput } from './suggest-input.js';
import { cleanPath } from '../sources/sources.js';

const NO_SUGGESTIONS = { start: 0, items: [] };

export function folderQuery(text) {
  const path = String(text || '').replace(/^["']+/, '').replace(/\\/g, '/');
  const index = path.lastIndexOf('/');
  if (index < 0) return null;
  const folderText = path.slice(0, index + 1);
  const isRoot = /^([A-Za-z]:)?\/$/.test(folderText);
  return { folderText, folder: isRoot ? folderText : folderText.slice(0, -1), prefix: path.slice(index + 1).toLowerCase() };
}

export function pathSuggestions(query, entries) {
  if (!query || !Array.isArray(entries)) return NO_SUGGESTIONS;
  const items = entries
    .filter(entry => entry.name.toLowerCase().startsWith(query.prefix))
    .map(entry => {
      const name = entry.isDir ? `${entry.name}/` : entry.name;
      return { label: name, insert: query.folderText + name, kind: entry.isDir ? 'folder' : 'file' };
    });
  return { start: 0, items };
}

export function PathInput({ value, className = '', placeholder, ariaLabel, readOnly = false, onInput, onChange, listFolder }) {
  const [draft, setDraft] = useState(value);
  const folders = useMemo(() => new Map(), [listFolder]);
  useEffect(() => setDraft(value), [value]);

  const entriesOf = (folder) => {
    if (!folders.has(folder)) folders.set(folder, Promise.resolve(listFolder(folder)).catch(() => null));
    return folders.get(folder);
  };
  const suggest = (text) => {
    const query = listFolder && !readOnly ? folderQuery(text) : null;
    return query ? entriesOf(query.folder).then(entries => pathSuggestions(query, entries)) : NO_SUGGESTIONS;
  };
  const edit = (text) => {
    setDraft(text);
    onInput?.(text);
  };
  const commit = () => {
    const path = cleanPath(draft);
    folders.clear();
    setDraft(path);
    if (path !== value) onChange?.(path);
  };
  const commitOnEnter = (event) => {
    if (event.key === 'Enter' && !event.isComposing) commit();
  };
  return html`
    <${SuggestInput}
      className="path-input"
      inputClass=${className}
      value=${draft}
      readOnly=${readOnly}
      placeholder=${placeholder}
      aria-label=${ariaLabel || placeholder}
      suggest=${suggest}
      onChange=${edit}
      onKeyDown=${commitOnEnter}
      onBlur=${commit}
    />
  `;
}
