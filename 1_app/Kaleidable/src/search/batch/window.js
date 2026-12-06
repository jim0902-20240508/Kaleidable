import { effect, signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { html, mount } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { hotkeyText } from '@global/config/hotkeys.js';
import { ChoiceInput } from '@global/controls/choice-input.js';
import { SortableList } from '@global/list/sortable-list.js';
import { LabeledButton } from '@global/ui/icons.js';
import { Dialog, dialogCss } from '@global/popup/dialog.js';
import { RuleFileSelect } from '../../config/rule-file-select.js';
import { savedSettings, toggleSetting } from '../../config/apply.js';
import { showCopyToast } from '../../environment/dom.js';
import { currentMarkdown } from '../../markdown/editor.js';
import { activePath } from '../../tabs/active.js';
import { HotkeyField } from './hotkey-field.js';
import { newRule, ruleFile, ruleGroups } from './profiles.js';
import { regexCheck, ruleMatcher } from './rules.js';
import { findDirection } from '../search-fields.js';
import { currentTarget } from './targets.js';

const job = signal(null);

export const isReplaceWindowOpen = () => Boolean(job.peek());

function runJob({ run }, { rules } = ruleGroups.active.peek()) {
  const count = run(rules);
  const invalid = regexCheck.findInvalid(rules).map(rule => rule.search).join(', ');
  showCopyToast([
    count > 0 ? t('replace.done', { count, keys: hotkeyText('edit.undo') }) : t('table.replace_none'),
    invalid && t('replace.invalid', { rules: invalid }),
  ].filter(Boolean).join('\n'));
}

function closeWindow() {
  const current = job.peek();
  if (!current) return;
  job.value = null;
  current.clear();
  if (current.opener?.isConnected && current.opener !== document.body) current.opener.focus({ preventScroll: true });
  if (document.activeElement === document.body) current.focus();
}

function execute() {
  const current = job.peek();
  closeWindow();
  runJob(current);
}

export function startReplace(inSelection) {
  const opener = document.activeElement;
  const prepared = currentTarget()?.prepare(inSelection);
  if (!prepared) return;
  if (savedSettings.peek().showReplaceWindow || !ruleGroups.active.peek()) job.value = { ...prepared, inSelection, opener };
  else runJob(prepared);
}

export function runGroup(profile) {
  const target = currentTarget();
  const prepared = target?.prepare(target.hasSelection());
  if (prepared) runJob(prepared, profile);
}

export function openReplaceWindow() {
  const target = currentTarget();
  if (!target) return;
  const inSelection = target.hasSelection();
  const prepared = target.prepare(inSelection);
  if (prepared) job.value = { ...prepared, inSelection, opener: null };
}

export function toggleReplaceWindow() {
  showCopyToast(t(toggleSetting('showReplaceWindow') ? 'replace.window_on' : 'replace.window_off'));
}

function RuleText({ value, label, disabled, invalid = false, title, onInput }) {
  return html`
    <textarea
      class=${`text-input replace-rule-text${invalid ? ' invalid' : ''}`}
      rows="1"
      value=${value}
      placeholder=${label}
      aria-label=${label}
      title=${title}
      disabled=${disabled}
      spellcheck=${false}
      onInput=${event => onInput(event.currentTarget.value)}
    ></textarea>
  `;
}

function RuleRow({ rule, disabled, onChange, onType }) {
  const error = regexCheck.error(rule);
  const isRegex = rule.type === 'regex';
  return html`
    <div class="replace-rule">
      <${LabeledButton} class="header-btn" icon="regex" text=${t('table.search_regex')} active=${isRegex} disabled=${disabled} onClick=${() => onType(isRegex ? 'text' : 'regex')} />
      <${RuleText} value=${rule.search} label=${t('replace.search')} disabled=${disabled} invalid=${Boolean(error)} title=${error} onInput=${search => onChange({ search })} />
      <${RuleText} value=${rule.replace} label=${t('replace.replacement')} disabled=${disabled} onInput=${replace => onChange({ replace })} />
    </div>
  `;
}

function ProfileRules({ profile }) {
  if (!profile) return html`<div class="replace-hint">${t('replace.empty')}</div>`;
  if (!ruleGroups.canEdit(profile)) {
    return html`
      <div class="replace-hint">${t('replace.read_only', { file: profile.source || t('replace.builtin') })}</div>
      ${profile.rules.map((rule, index) => html`<${RuleRow} key=${index} rule=${rule} disabled=${true} />`)}
    `;
  }
  const change = (indexes, patch) => ruleGroups.update(profile, profile.rules.map((rule, position) => (indexes.has(position) ? { ...rule, ...patch } : rule)));
  return html`
    <${SortableList}
      key=${profile.id}
      items=${profile.rules}
      onChange=${rules => ruleGroups.update(profile, rules)}
      createItem=${() => newRule(profile)}
      addText=${t('replace.add')}
      renderItem=${(rule, index, targets) => html`<${RuleRow} rule=${rule} onChange=${patch => change(new Set([index]), patch)} onType=${type => change(targets(), { type })} />`}
    />
  `;
}

function ReplacePanel({ current }) {
  const { inSelection } = current;
  const profile = ruleGroups.active.value;
  useEffect(() => {
    if (job.peek() === current) current.preview(ruleMatcher(profile?.rules ?? []));
  }, [current, profile?.id, profile?.rules]);
  const title = t(inSelection ? 'replace.title_selection' : 'replace.title_all');
  const onKeyDown = (event) => {
    if (event.isComposing) return;
    const backward = findDirection(event, false);
    if (backward === null) return;
    event.preventDefault();
    current.find(backward);
  };
  const actions = html`
    <${LabeledButton} class="header-btn" icon="chevronUp" text=${t('table.search_previous')} disabled=${!profile} onClick=${() => current.find(true)} />
    <${LabeledButton} class="header-btn" icon="chevronDown" text=${t('table.search_next')} disabled=${!profile} onClick=${() => current.find(false)} />
    <${LabeledButton} class="header-btn" icon="x" text=${t('replace.cancel')} onClick=${closeWindow} />
    <${LabeledButton} class="header-btn" icon="replaceAll" text=${t('replace.run')} disabled=${!profile} onClick=${execute} />
  `;
  return html`
    <${Dialog} title=${title} className="replace-window" placement="top-end" onCancel=${closeWindow} onKeyDown=${onKeyDown} actions=${actions}>
        <label class="replace-toggle">
          <input type="checkbox" checked=${savedSettings.value.showReplaceWindow} onChange=${toggleReplaceWindow} />
          ${t('replace.show_window', { keys: hotkeyText('replace.toggle_window') })}
        </label>
        <div class="replace-selects">
          <${ChoiceInput} value=${profile?.id} aria-label=${t('replace.profile')} options=${ruleGroups.list.value.map(({ id, hotkey }) => ({ value: id, note: hotkey || undefined }))} onChange=${ruleGroups.choose} />
          <${HotkeyField} profile=${profile} profiles=${ruleGroups.list.value} disabled=${!ruleGroups.canEdit(profile)} onChange=${hotkey => ruleGroups.setHotkey(profile, hotkey)} />
          <${RuleFileSelect} files=${ruleFile.files.value} file=${ruleFile.file.value} label=${t('config_panel.replacements_files')} onChange=${ruleFile.choose} />
        </div>
        <div class="replace-rules"><${ProfileRules} profile=${profile} /></div>
        ${ruleFile.error.value && html`<div class="format-error">${t('replace.save_failed', { error: ruleFile.error.value })}</div>`}
    </${Dialog}>
  `;
}

function ReplaceWindow() {
  return job.value && html`<style>${dialogCss}</style><${ReplacePanel} current=${job.value} />`;
}

export function mountReplaceWindow() {
  const host = document.createElement('div');
  host.className = 'replace-root';
  document.body.appendChild(host);
  mount(ReplaceWindow, host);
  effect(() => {
    document.querySelector('.main-wrapper').inert = Boolean(job.value);
  });
  activePath.subscribe(closeWindow);
  currentMarkdown.subscribe(closeWindow);
}
