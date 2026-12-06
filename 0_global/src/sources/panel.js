import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { Icon, LabeledButton, buttonLabelCss } from '../ui/icons.js';
import { SuggestInput, suggestInputCss } from '../controls/suggest-input.js';
import { useTooltip } from '../overlay/tooltip.js';
import { SortableList, isEnabled, sortableListCss } from '../list/sortable-list.js';
import { AUTO_LANGUAGE, availableLanguages, languageName, t } from '../config/locales.js';
import { SOURCE_KINDS, normalizeLists } from './sources.js';
import { itemCss } from '../controls/item.js';
import { PathInput } from '../controls/path-input.js';
export { default as configPanelCss } from './panel.css';

export function createConfigPanelState({ lists, languageChoice = AUTO_LANGUAGE } = {}) {
  return {
    lists: signal(normalizeLists(lists)),
    kinds: signal(SOURCE_KINDS),
    languageChoice: signal(languageChoice),
    status: signal({ ok: true, headline: '' })
  };
}

const languageOptions = () => [
  { value: AUTO_LANGUAGE, label: t('config_panel.language_auto') },
  ...availableLanguages.value.map(code => ({ value: code, label: languageName(code), note: code }))
];

export function languageSuggestions(text, options, currentLabel) {
  const keyword = text.trim().toLowerCase();
  const matches = keyword && text !== currentLabel
    ? options.filter(option => option.label.toLowerCase().includes(keyword) || option.value.toLowerCase().includes(keyword))
    : options;
  return { start: 0, items: matches.map(option => ({ ...option, insert: option.label })) };
}

function LanguageField({ state, onLanguageChange }) {
  const iconRef = useTooltip(t('config_panel.language'));
  const options = languageOptions();
  const currentLabel = options.find(option => option.value === state.languageChoice.value)?.label ?? state.languageChoice.value;
  const [text, setText] = useState(currentLabel);
  useEffect(() => setText(currentLabel), [currentLabel]);
  const choose = (item) => {
    if (item.value === state.languageChoice.value) return;
    state.languageChoice.value = item.value;
    onLanguageChange?.(item.value);
  };
  return html`
    <div class="config-panel-language">
      <span ref=${iconRef} class="config-panel-language-icon" role="img" aria-label=${t('config_panel.language')}><${Icon} name="languages" /></span>
      <${SuggestInput}
        className="config-panel-language-input"
        inputClass="config-panel-field"
        value=${text}
        aria-label=${t('config_panel.language')}
        closeOnAccept=${true}
        suggest=${input => languageSuggestions(input, options, currentLabel)}
        onChange=${setText}
        onAccept=${choose}
        onBlur=${() => setText(currentLabel)}
      />
    </div>
  `;
}

function PathEntry({ entry, index, entries, onChange, result, listFolder }) {
  const update = (patch) => onChange(entries.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return html`
    <${PathInput}
      className=${`config-panel-field config-panel-path${result && !result.ok ? ' invalid' : ''}`}
      value=${entry.path}
      readOnly=${entry.text !== undefined}
      placeholder=${t('config_panel.path_placeholder')}
      listFolder=${listFolder}
      onChange=${path => update({ path })}
    />
    ${result && html`<span class=${`config-panel-mark ${result.ok ? 'success' : 'error'}`} title=${result.error || ''}>${result.ok ? '✓' : '✗'}</span>`}
    ${result && !result.ok && html`<div class="config-panel-error">${result.error}</div>`}
  `;
}

function Note({ note }) {
  return note?.text ? html`<span class=${`config-panel-note${note.ok ? '' : ' error'}`}>${note.text}</span>` : null;
}

export function PathList({ title, note, entries, onChange, resultOf, onPickFiles, listFolder }) {
  return html`
    <section class="config-panel-group">
      <div class="config-panel-title">
        <span class="config-panel-sublabel">${title}</span>
        <${Note} note=${note} />
      </div>
      <${SortableList}
        items=${entries}
        onChange=${onChange}
        createItem=${() => ({ path: '', enabled: true })}
        addText=${t('config_panel.add_path')}
        addClass="config-panel-button"
        renderItem=${(entry, index) => html`
          <${PathEntry} entry=${entry} index=${index} entries=${entries} onChange=${onChange} listFolder=${listFolder} result=${isEnabled(entry) ? resultOf?.(entry, index) : null} />
        `}
        actions=${onPickFiles && (() => html`<${LabeledButton} class="config-panel-button" icon="folderOpen" text=${t('config_panel.select_files')} onClick=${onPickFiles} />`)}
      />
    </section>
  `;
}

function SourceList({ state, kind, setList, onPickFiles, listFolder }) {
  const resultOf = (entry, index) => {
    const recorded = state.status.value.files?.[`${kind}:${index}`];
    return recorded?.path === entry.path ? recorded : null;
  };
  return html`
    <${PathList}
      title=${t(`config_panel.${kind}_files`)}
      note=${state.status.value.kinds?.[kind]}
      entries=${state.lists.value[kind]}
      onChange=${(entries) => setList(kind, entries)}
      resultOf=${resultOf}
      onPickFiles=${onPickFiles && (() => onPickFiles(kind))}
      listFolder=${listFolder}
    />
  `;
}

export function ConfigPanel({ state, onLanguageChange, onListsChange, onReload, onPickFiles, listFolder, children }) {
  const setList = (kind, entries) => {
    state.lists.value = { ...state.lists.value, [kind]: entries };
    onListsChange?.(state.lists.value);
  };
  const { ok, headline } = state.status.value;
  const sourceList = kind => html`<${SourceList} key=${kind} state=${state} kind=${kind} setList=${setList} onPickFiles=${onPickFiles} listFolder=${listFolder} />`;
  return html`
    <div class="config-panel">
      <style>${buttonLabelCss}${itemCss}${sortableListCss}${suggestInputCss}</style>
      <${LanguageField} state=${state} onLanguageChange=${onLanguageChange} />
      ${state.kinds.value.filter(kind => SOURCE_KINDS.includes(kind)).map(sourceList)}
      ${children}
      ${state.kinds.value.filter(kind => !SOURCE_KINDS.includes(kind)).map(sourceList)}
      <div class="config-panel-actions">
        <${LabeledButton} class="config-panel-button primary" icon="rotateCw" text=${t('config_panel.reload')} onClick=${onReload} />
        <${Note} note=${headline ? { ok, text: headline } : null} />
      </div>
    </div>
  `;
}
