import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { SortableList } from '@global/list/sortable-list.js';
import { columnNames, viewState, table, view } from '../document/table.js';
import { chooseTablesFile, tablesFile, tablesFiles, tablesSaveError } from './tables.js';
import { RuleFileSelect } from '../config/rule-file-select.js';
import { formatCondition, formatSort, parseCondition, parseSort, suggestionChangesText, suggestRule } from './rule-text.js';
import { SuggestInput } from '@global/controls/suggest-input.js';
import { useEffect, useRef, useState } from 'preact/hooks';


let justAdded = null;

function takeFocus(key, index) {
  if (justAdded !== `${key}:${index}`) return false;
  justAdded = null;
  return true;
}

function newRule(key, rule) {
  justAdded = `${key}:${view.value[key].length}`;
  return { enabled: true, ...rule };
}

function updateRule(key, index, patch) {
  viewState.set({ [key]: view.value[key].map((rule, position) => (position === index ? { ...rule, ...patch } : rule)) });
}

const hasMissingColumn = rule => rule.terms.some(term => term.column === null);

function FilterRule({ rule, index }) {
  const names = columnNames();
  return html`
    <${RuleInput}
      text=${formatCondition(rule.terms, names)}
      placeholder=${t('table.filter_placeholder')}
      parse=${text => parseCondition(text, names, rule.terms.map(term => term.column))}
      suggest=${text => suggestRule(text, { kind: 'filter', names, rows: table.value.rows })}
      onCommit=${patch => updateRule('filters', index, hasMissingColumn(rule) ? { ...patch, enabled: true } : patch)}
      takeFocus=${() => takeFocus('filters', index)}
    />
  `;
}

function SortRule({ rule, index }) {
  const names = columnNames();
  return html`
    <${RuleInput}
      text=${formatSort(rule, names)}
      placeholder=${t('table.sort_placeholder')}
      parse=${text => parseSort(text, names, rule.column)}
      suggest=${text => suggestRule(text, { kind: 'sort', names })}
      onCommit=${patch => updateRule('sorts', index, patch)}
      takeFocus=${() => takeFocus('sorts', index)}
    />
  `;
}

function RuleColumn({ title, rulesKey, addText, emptyText, createItem, Rule }) {
  return html`
    <section class="rules-column" aria-label=${title}>
      <div class="rules-title">${title}</div>
      <${SortableList}
        items=${view.value[rulesKey]}
        onChange=${rules => viewState.set({ [rulesKey]: rules })}
        createItem=${createItem}
        addText=${addText}
       
        emptyText=${emptyText}
        renderItem=${(rule, index) => html`<${Rule} rule=${rule} index=${index} />`}
      />
    </section>
  `;
}

export function RulesPanel() {
  return html`
    <${RuleFileSelect} files=${tablesFiles.value} file=${tablesFile.value} label=${t('config_panel.tables_files')} onChange=${chooseTablesFile} />
    <div class="rules-panel">
      <${RuleColumn}
        title=${t('table.filter')}
        rulesKey="filters"
        addText=${t('table.filter_add')}
        emptyText=${t('table.filter_empty')}
        createItem=${() => newRule('filters', { terms: [] })}
        Rule=${FilterRule}
      />
      <${RuleColumn}
        title=${t('table.sort')}
        rulesKey="sorts"
        addText=${t('table.sort_add')}
        emptyText=${t('table.sort_empty')}
        createItem=${() => newRule('sorts', { column: null, direction: 'asc' })}
        Rule=${SortRule}
      />
    </div>
    ${tablesSaveError.value && html`<div class="rules-error">${t('table.save_failed', { error: tablesSaveError.value })}</div>`}
  `;
}

function describe(item) {
  if (item.kind === 'operator') return t(`table.operator_${item.operator}`);
  if (item.kind === 'direction') return t(`column.sort_${item.direction}`);
  return '';
}

export function RuleInput({ text, parse, suggest, onCommit, placeholder, takeFocus }) {
  const [draft, setDraft] = useState(text);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!focused) setDraft(text);
  }, [text, focused]);

  useEffect(() => {
    if (takeFocus?.()) inputRef.current?.focus();
  }, []);

  const change = (value, composing) => {
    setDraft(value);
    if (composing) return;
    const rule = parse(value);
    if (rule) onCommit(rule);
  };
  const describedSuggestions = (value) => {
    const result = suggest(value);
    return { ...result, items: result.items.map(item => ({ ...item, note: describe(item) })) };
  };
  const invalid = draft.trim() !== '' && parse(draft) === null;

  return html`
    <${SuggestInput}
      className="rule-input"
      inputClass=${`text-input rule-input-field${invalid ? ' invalid' : ''}`}
      inputRef=${inputRef}
      value=${draft}
      placeholder=${placeholder}
      suggest=${describedSuggestions}
      passTab=${(value, start, item) => parse(value) !== null && !suggestionChangesText(value, start, item)}
      onChange=${change}
      onFocus=${() => setFocused(true)}
      onBlur=${() => { setFocused(false); setDraft(text); }}
    />
  `;
}
