import { html } from '@global/ui/preact.js';
import { ChoiceInput } from '@global/controls/choice-input.js';

export function RuleFileSelect({ files, file, label, onChange }) {
  if (files.length === 0) return null;
  return html`<${ChoiceInput} className="rule-file-select" aria-label=${label} title=${file} value=${file} options=${files.map(path => ({ value: path, label: path }))} onChange=${onChange} />`;
}
