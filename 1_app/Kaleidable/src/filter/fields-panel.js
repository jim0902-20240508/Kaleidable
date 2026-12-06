import { useEffect, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { SortableList, isEnabled } from '@global/list/sortable-list.js';
import { SuggestInput } from '@global/controls/suggest-input.js';
import { ChoiceInput } from '@global/controls/choice-input.js';
import { RuleFileSelect } from '../config/rule-file-select.js';
import { table, view, viewState } from '../document/table.js';
import { showCopyToast } from '../environment/dom.js';
import { clearSelection } from '../range/select.js';
import { flushSourceEdits, sourceMode } from '../source/source-view.js';
import { setColumnOrder } from '../structure/column.js';
import { AUTO_CONTENT, AUTO_HEADER } from './settings.js';
import { chooseTablesFile, tablesFile, tablesFiles, tablesSaveError } from './tables.js';

const WIDTH_MODES = [AUTO_CONTENT, AUTO_HEADER];

function parseSize(text, modes) {
  const value = text.trim().toLowerCase();
  if (value === '') return null;
  if (modes.includes(value)) return value;
  return /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : undefined;
}

function suggestModes(text, modes) {
  const value = text.trim().toLowerCase();
  const shown = modes.includes(value) ? modes : modes.filter(mode => mode.startsWith(value));
  return { start: 0, active: value === '' ? -1 : Math.max(0, shown.indexOf(value)), items: shown.map(mode => ({ label: mode, insert: mode })) };
}

function SizeInput({ label, size, modes, onCommit }) {
  const text = size === undefined ? '' : String(size);
  const [draft, setDraft] = useState(text);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(text);
  }, [text, focused]);

  const commit = (value) => {
    const next = parseSize(value, modes);
    if (next !== undefined && String(next ?? '') !== text) onCommit(next);
  };
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') event.currentTarget.blur();
  };
  const onBlur = () => {
    setFocused(false);
    commit(draft);
  };
  return html`
    <label class="field-size">
      <span>${label}</span>
      <${SuggestInput}
        className="field-size-suggest"
        inputClass=${`text-input field-size-input${parseSize(draft, modes) === undefined ? ' invalid' : ''}`}
        value=${draft}
        closeOnAccept=${true}
        suggest=${value => suggestModes(value, modes)}
        onChange=${value => setDraft(value)}
        onAccept=${item => commit(item.insert)}
        onKeyDown=${onKeyDown}
        onFocus=${() => setFocused(true)}
        onBlur=${onBlur}
      />
    </label>
  `;
}

function changeFields(fields) {
  const order = fields.map(field => field.index);
  if (order.some((index, position) => index !== position)) {
    if (!sourceMode.value || flushSourceEdits()) setColumnOrder(order);
    return;
  }
  const hidden = fields.filter(field => !isEnabled(field)).map(field => field.index);
  if (hidden.length >= fields.length) {
    showCopyToast(t('table.field_keep_visible'));
    return;
  }
  clearSelection();
  viewState.setHidden(hidden);
}

function FieldItem({ field, targetsOf }) {
  const save = width => viewState.setWidth([...targetsOf()], width);
  return html`
    <div class="field-item">
      <span class="field-name">${field.name}</span>
      <${SizeInput} label=${t('table.field_width')} size=${view.value.widths[field.index]} modes=${WIDTH_MODES} onCommit=${save} />
    </div>
  `;
}

function TablesFile() {
  return html`<${RuleFileSelect} files=${tablesFiles.value} file=${tablesFile.value} label=${t('config_panel.tables_files')} onChange=${chooseTablesFile} />`;
}

function SaveError() {
  return tablesSaveError.value ? html`<div class="rules-error">${t('table.save_failed', { error: tablesSaveError.value })}</div>` : null;
}

export function FieldsPanel() {
  const { hidden } = view.value;
  const fields = table.value.columns.map(({ name }, index) => ({ index, name, enabled: !hidden.includes(index) }));
  return html`
    <${TablesFile} />
    <${SortableList}
      items=${fields}
      keyOf=${field => field.index}
      removable=${false}
      onChange=${changeFields}
      renderItem=${(field, index, targetsOf) => html`<${FieldItem} field=${field} targetsOf=${targetsOf} />`}
    />
    <${SaveError} />
  `;
}

export function GroupPanel() {
  const { groupBy } = view.value;
  const options = table.value.columns.map(({ name }, index) => ({ value: String(index), label: name }));
  return html`
    <${TablesFile} />
    <${ChoiceInput}
      className="group-select"
      aria-label=${t('table.group')}
      value=${groupBy === null ? '' : String(groupBy)}
      emptyLabel=${t('table.group_none')}
      options=${options}
      onChange=${value => viewState.setGroup(value === '' ? null : Number(value))}
    />
    <${SaveError} />
  `;
}
