import { useRef, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { LabeledButton } from '@global/ui/icons.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { Popover } from '@global/popup/popover.js';
import { SortableList } from '@global/list/sortable-list.js';
import { RuleFileSelect } from '../config/rule-file-select.js';
import { SECTION_FIELD, activeLineRules, analyzeLines, formatLineRule, hasSections, parseLineRule, sortSections } from '../markdown/line-filter.js';
import { TOOLBAR_TOOLTIP } from '../search/toolbar.js';
import { lineRulesOf, setLineRules } from './markdown-rules.js';
import { RuleInput } from './panel.js';
import { suggestRule } from './rule-text.js';
import { chooseTablesFile, tablesFile, tablesFiles, tablesSaveError } from './tables.js';

let justAdded = null;

function claimNewRule(index) {
  if (justAdded !== index) return false;
  justAdded = null;
  return true;
}

const sectionRows = text => analyzeLines(text).units.map(unit => ({ cells: [unit.section] }));

function LineRule({ rule, index, path, getText }) {
  const commit = patch => setLineRules(path, lineRulesOf(path).rules.map((item, position) => (position === index ? { ...item, ...patch, enabled: item.enabled } : item)));
  return html`
    <${RuleInput}
      text=${formatLineRule(rule)}
      placeholder=${t('markdown.filter_placeholder')}
      parse=${text => parseLineRule(text, (rule.terms ?? []).map(term => term.column))}
      suggest=${text => suggestRule(text, { kind: 'filter', names: [SECTION_FIELD], rows: sectionRows(getText()) })}
      onCommit=${commit}
      takeFocus=${() => claimNewRule(index)}
    />
  `;
}

function MarkdownRules({ path, getText, onRewrite }) {
  const { rules } = lineRulesOf(path);
  const sortable = hasSections(getText());
  const createRule = () => {
    justAdded = rules.length;
    return { enabled: true, terms: [] };
  };
  const sortButton = (direction, key) => html`<${LabeledButton} class="board-button" icon="arrowUpDown" text=${t(key)} disabled=${!sortable} onClick=${() => onRewrite(sortSections(getText(), direction))} />`;
  return html`
    <${RuleFileSelect} files=${tablesFiles.value} file=${tablesFile.value} label=${t('config_panel.tables_files')} onChange=${chooseTablesFile} />
    <div class="rules-panel">
      <section class="rules-column" aria-label=${t('table.filter')}>
        <div class="rules-title">${t('table.filter')}</div>
        <${SortableList}
          items=${rules}
          onChange=${next => setLineRules(path, next)}
          createItem=${createRule}
          addText=${t('table.filter_add')}
          emptyText=${t('table.filter_empty')}
          renderItem=${(rule, index) => html`<${LineRule} rule=${rule} index=${index} path=${path} getText=${getText} />`}
        />
      </section>
      <section class="rules-column" aria-label=${t('table.sort')}>
        <div class="rules-title">${t('table.sort')}</div>
        ${sortButton('asc', 'markdown.sort_sections_ascending')}
        ${sortButton('desc', 'markdown.sort_sections_descending')}
      </section>
    </div>
    ${tablesSaveError.value && html`<div class="rules-error">${t('table.save_failed', { error: tablesSaveError.value })}</div>`}
  `;
}

export function MarkdownSettingsMenu({ path, getText, onRewrite }) {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const ruling = activeLineRules(lineRulesOf(path).rules).length > 0;
  const openMenu = (event) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    openContextMenu({ x: left, y: bottom, items: [{ icon: 'funnel', text: t('table.rules'), onSelect: () => setOpen(true) }] });
  };
  return html`
    <span key="anchor" class="rules-anchor" ref=${anchorRef}>
      <${LabeledButton} class="header-btn" tooltipOptions=${TOOLBAR_TOOLTIP} icon="settings" text=${t('document.settings')} active=${open || ruling} onClick=${openMenu} />
    </span>
    <${Popover} key="panel" open=${open} anchorRef=${anchorRef} onClose=${() => setOpen(false)} className="rules-popover">
      ${open && html`<${MarkdownRules} path=${path} getText=${getText} onRewrite=${onRewrite} />`}
    </${Popover}>
  `;
}
