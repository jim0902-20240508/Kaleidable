import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { ruleTables } from '@global/config/csv.js';
import { colorChoices } from './color-choices.js';
import { SortableList } from '@global/list/sortable-list.js';
import { columnNames, table, viewFile } from '../document/table.js';
import { chooseFormatsFile, editableRules, formatRules, formatsFile, formatsFiles, formatsSaveError, otherRules, setEditableRules, joinNames, splitNames } from './formats.js';
import { RuleFileSelect } from '../config/rule-file-select.js';
import { ChoiceInput } from '@global/controls/choice-input.js';
import { isTagType } from '../table/columns.js';
import { fileTitle, formatTagColors } from '../filter/settings.js';
import { fileTags } from '../edit/cell-suggest.js';
import { RuleInput } from '../filter/panel.js';
import { parseCondition, suggestRule } from '../filter/rule-text.js';
import { formatClasses, tagFormats } from './cell-formats.js';
import { Card } from '@global/controls/card.js';


const tagChoices = () => [...new Set(table.value.columns.flatMap((column, index) => (isTagType(column.type) ? fileTags(column, table.value.rows, index) : [])))];


function updateRule(index, patch) {
  setEditableRules(editableRules.value.map((rule, position) => (position === index ? { ...rule, ...patch } : rule)));
}

function ColorSelect({ value, label, onChange }) {
  const choices = colorChoices().map(choice => ({ value: choice.name, label: choice.label }));
  const customColor = value && !choices.some(choice => choice.value === value) ? [{ value, label: value }] : [];
  return html`
    <label class="format-color">
      <span class="format-color-label">${label}</span>
      <${ChoiceInput} className="format-color-select" value=${value} emptyLabel=${t('cell_format.none')} options=${[...customColor, ...choices]} onChange=${onChange} />
    </label>
  `;
}

function Preview({ rule }) {
  const index = formatRules.value.indexOf(rule);
  const classes = formatClasses({ fg: rule.fg ? index : null, bg: rule.bg ? index : null });
  const colors = [{ index, tagFg: rule.tagFg ?? [], tagBg: rule.tagBg ?? [] }];
  const tags = [...new Set(colors.flatMap(({ tagFg, tagBg }) => [...tagFg, ...tagBg]).map(item => item.tag))];
  return html`
    <span class=${['format-preview', ...classes].join(' ')}>
      ${t('cell_format.preview')}
      ${tags.map(tag => html`<${Card} key=${tag} compact className=${tagFormats.classes(tagFormats.colors(colors, tag)).join(' ')}>${tag || t('cell_format.tag_preview')}</${Card}>`)}
    </span>
  `;
}

function TagColorsInput({ value, label, onChange }) {
  return html`
    <label class="format-color format-tag-colors">
      <span class="format-color-label">${label}</span>
      <${RuleInput}
        text=${formatTagColors(value)}
        placeholder=${t('cell_format.tag_colors')}
        parse=${ruleTables.tagColors}
        suggest=${text => tagFormats.suggest(text, tagChoices(), colorChoices())}
        onCommit=${onChange}
      />
    </label>
  `;
}

function TextField({ value, placeholder, onCommit, className = '' }) {
  return html`
    <input
      class=${`text-input ${className}`}
      value=${value}
      placeholder=${placeholder}
      spellcheck=${false}
      onChange=${event => onCommit(event.currentTarget.value.trim())}
    />
  `;
}

function FormatRule({ rule, index }) {
  const names = columnNames();
  const update = patch => updateRule(index, patch);
  return html`
    <div class="format-rule">
      <div class="format-rule-line">
        <${TextField} className="format-rule-name" value=${rule.name} placeholder=${t('cell_format.name')} onCommit=${name => update({ name })} />
        <${TextField} value=${rule.file} placeholder=${t('cell_format.file_all')} onCommit=${file => update({ file })} />
        <${TextField} value=${joinNames(rule.columns)} placeholder=${t('cell_format.columns')} onCommit=${text => update({ columns: splitNames(text) })} />
        <${TextField} value=${joinNames(rule.types)} placeholder=${t('cell_format.types')} onCommit=${text => update({ types: splitNames(text) })} />
      </div>
      <div class="format-rule-line">
        <${RuleInput}
          text=${rule.condition}
          placeholder=${t('cell_format.condition')}
          parse=${text => (text.trim() === '' || parseCondition(text, names, [], { implicitColumn: true }) ? { condition: text.trim() } : null)}
          suggest=${text => suggestRule(text, { kind: 'filter', names, rows: table.value.rows })}
          onCommit=${patch => update(patch)}
        />
        <${ColorSelect} value=${rule.fg} label=${t('cell_format.fg')} onChange=${fg => update({ fg })} />
        <${ColorSelect} value=${rule.bg} label=${t('cell_format.bg')} onChange=${bg => update({ bg })} />
      </div>
      <div class="format-rule-line">
        <${TagColorsInput} value=${rule.tagFg} label=${t('cell_format.tag_fg')} onChange=${tagFg => update({ tagFg })} />
        <${TagColorsInput} value=${rule.tagBg} label=${t('cell_format.tag_bg')} onChange=${tagBg => update({ tagBg })} />
        <${Preview} rule=${rule} />
      </div>
    </div>
  `;
}

function OtherRule({ rule }) {
  const target = [rule.columns.join(';'), rule.types.join(';')].filter(Boolean).join(' · ');
  return html`
    <li class=${`format-other${rule.enabled === false ? ' disabled' : ''}`}>
      <${Preview} rule=${rule} />
      <span class="format-other-name">${rule.name}</span>
      <span class="format-other-detail">${[rule.file || t('cell_format.file_all'), target, rule.condition].filter(Boolean).join('　')}</span>
    </li>
  `;
}

const newRule = () => ({ file: fileTitle(viewFile.value), name: '', columns: [], types: [], condition: '', fg: '', bg: '', tagFg: [], tagBg: [], enabled: true });

export function FormatPanel() {
  const editable = Boolean(formatsFile.value);
  const others = otherRules.value;
  return html`
    <div class="format-panel">
      <${RuleFileSelect} files=${formatsFiles.value} file=${formatsFile.value} label=${t('config_panel.formats_files')} onChange=${chooseFormatsFile} />
      ${editable
        ? html`
          <${SortableList}
            items=${editableRules.value}
            onChange=${setEditableRules}
            createItem=${newRule}
            addText=${t('cell_format.add')}
           
            emptyText=${t('cell_format.empty')}
            renderItem=${(rule, index) => html`<${FormatRule} rule=${rule} index=${index} />`}
          />
          ${formatsSaveError.value && html`<div class="format-error">${t('cell_format.save_failed', { error: formatsSaveError.value })}</div>`}
        `
        : html`<div class="format-hint">${t('cell_format.no_file')}</div>`}
      ${others.length > 0 && html`
        <div class="rules-title">${t('cell_format.others')}</div>
        <ul class="format-others">${others.map(rule => html`<${OtherRule} rule=${rule} />`)}</ul>
      `}
    </div>
  `;
}
