import { useState } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { SuggestInput } from './suggest-input.js';
export { default as choiceInputCss } from './choice-input.css';
export { default as textInputCss } from './text-input.css';

function choicesOf(value, options, emptyLabel) {
  const listed = emptyLabel === undefined ? options : [{ value: '', label: emptyLabel }, ...options];
  const known = listed.some(option => option.value === value);
  return known || value === undefined || value === null || value === '' ? listed : [{ value, label: String(value) }, ...listed];
}

const labelOf = option => option.label ?? String(option.value);

function suggestChoices(text, choices, current) {
  const currentLabel = current ? labelOf(current) : '';
  const typed = text === currentLabel ? '' : text.trim().toLowerCase();
  const shown = typed ? choices.filter(option => labelOf(option).toLowerCase().includes(typed)) : choices;
  const active = typed ? 0 : Math.max(shown.indexOf(current), 0);
  return { start: 0, active, items: shown.map(option => ({ kind: String(option.value), label: labelOf(option), insert: labelOf(option), note: option.note, option })) };
}

export function ChoiceInput({ value, options, emptyLabel, onChange, className = '', inputClass = '', ...rest }) {
  const [draft, setDraft] = useState(null);
  const choices = choicesOf(value, options, emptyLabel);
  const current = choices.find(option => option.value === value) ?? null;
  const accept = ({ option }) => {
    setDraft(null);
    if (option.value !== value) onChange(option.value);
  };
  return html`
    <${SuggestInput}
      ...${rest}
      className=${`choice-input ${className}`.trim()}
      inputClass=${`text-input ${inputClass}`.trim()}
      title=${current ? labelOf(current) : ''}
      value=${draft ?? (current ? labelOf(current) : '')}
      closeOnAccept=${true}
      suggest=${text => suggestChoices(text, choices, current)}
      onChange=${text => setDraft(text)}
      onAccept=${accept}
      onFocus=${event => event.currentTarget.select()}
      onClick=${event => draft === null && event.currentTarget.select()}
      onBlur=${() => setDraft(null)}
    />
  `;
}
