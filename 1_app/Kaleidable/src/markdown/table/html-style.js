import { signal } from '@preact/signals';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { ChoiceInput } from '@global/controls/choice-input.js';
import { Icon } from '@global/ui/icons.js';
import { useTooltip } from '@global/overlay/tooltip.js';
import { colorChoices, groupColorNames } from '../../cell-format/color-choices.js';
import { showCopyToast } from '../../environment/dom.js';
import { SIDES, formatHtmlSource } from './html-source.js';
import { clearStyles, paintBackground, paintBorder } from './html-scope.js';

const DEFAULT_WIDTHS = ['1'];
const MODES = { show: 'eye', hide: 'eyeOff', reset: 'rotateCcw' };
const SIDE_ICONS = { top: 'panelTop', right: 'panelRight', bottom: 'panelBottom', left: 'panelLeft' };

const choice = signal({ color: '', width: '', mode: 'show' });

const borderWidths = () => {
  const found = window.APP_STATE?.markdown?.borderWidths;
  return found?.length ? found : DEFAULT_WIDTHS;
};

function readTheme(element) {
  const computed = element ? getComputedStyle(element) : null;
  const read = name => computed?.getPropertyValue(name).trim() ?? '';
  const names = new Set(groupColorNames());
  return {
    colors: colorChoices().filter(item => names.has(item.name)).map(item => ({ label: item.label, value: read(item.name) })).filter(item => item.value),
    border: read('--markdown-table-border'),
    header: read('--markdown-table-header-bg'),
    odd: read('--markdown-table-row-odd'),
    even: read('--markdown-table-row-even'),
  };
}

const defaultBackground = (theme, headed) => (cell) => {
  if (cell.tag === 'th') return theme.header;
  if (headed && cell.r === 0) return '';
  return (cell.r - (headed ? 1 : 0)) % 2 === 0 ? theme.odd : theme.even;
};

const borderLine = (width, color) => `${width}px solid ${color}`;

function borderValue(theme) {
  const { color, width, mode } = choice.peek();
  if (mode === 'reset') return '';
  if (mode === 'hide') return 'hidden';
  return borderLine(width || borderWidths()[0], color || theme.border);
}

function IconButton({ icon, label, selected = false, onClick }) {
  const buttonRef = useTooltip(label);
  return html`
    <button type="button" ref=${buttonRef} class=${selected ? 'html-style-button selected' : 'html-style-button'} aria-label=${label} onMouseDown=${event => event.preventDefault()} onClick=${onClick}>
      <${Icon} name=${icon} />
    </button>
  `;
}

function Swatch({ color, label, selected, onChoose }) {
  const buttonRef = useTooltip(label);
  return html`<button type="button" ref=${buttonRef} class=${selected ? 'html-style-swatch selected' : 'html-style-swatch'} style=${{ background: color }} aria-label=${label} onMouseDown=${event => event.preventDefault()} onClick=${() => onChoose(color)}></button>`;
}

function Line({ icon, label, children }) {
  const iconRef = useTooltip(label);
  return html`
    <div class="html-style-line">
      <span class="html-style-label" ref=${iconRef} aria-label=${label}><${Icon} name=${icon} /></span>
      ${children}
    </div>
  `;
}

export function CellStylePanel({ grid, headed }) {
  const theme = readTheme(grid.root);
  const { color, width, mode } = choice.value;
  const set = patch => { choice.value = { ...choice.peek(), ...patch }; };
  const target = () => {
    const { model } = grid.model.peek().table;
    const keys = new Set(grid.selectedPositions().map(({ r, c }) => `${r}:${c}`));
    return { model, cells: model.cells.filter(cell => keys.has(`${cell.r}:${cell.c}`)) };
  };
  const run = (change) => {
    const { model, cells } = target();
    const next = change(model, cells);
    if (next && formatHtmlSource(next) !== formatHtmlSource(model)) grid.applyModel(next);
    else showCopyToast(t('markdown.style_unchanged'));
  };
  const remove = () => run(clearStyles);
  const paint = value => run((model, cells) => paintBackground(model, cells, value, defaultBackground(theme, headed)));
  const frame = sides => run((model, cells) => paintBorder(model, cells, sides, borderValue(theme), borderLine(1, theme.border)));
  const listsBorder = theme.colors.some(item => item.value === theme.border);
  const swatches = listsBorder ? theme.colors : [...theme.colors, { label: t('markdown.style_default'), value: theme.border }];
  return html`
    <div class="html-style-panel">
      <div class="html-style-line">
        <${IconButton} icon="eraser" label=${t('markdown.style_remove')} onClick=${remove} />
      </div>
      <${Line} icon="paintBucket" label=${t('markdown.style_background')}>
        ${swatches.map(item => html`<${Swatch} key=${item.label} color=${item.value} label=${item.label} onChoose=${paint} />`)}
      </${Line}>
      <${Line} icon="square" label=${t('markdown.style_border_color')}>
        ${swatches.map(item => html`<${Swatch} key=${item.label} color=${item.value} label=${item.label} selected=${(color || theme.border) === item.value} onChoose=${value => set({ color: value })} />`)}
      </${Line}>
      <${Line} icon="ruler" label=${t('markdown.style_border_width')}>
        <${ChoiceInput} aria-label=${t('markdown.style_border_width')} value=${width || borderWidths()[0]} options=${borderWidths().map(value => ({ value, label: value }))} onChange=${value => set({ width: value })} />
        ${Object.entries(MODES).map(([name, icon]) => html`<${IconButton} key=${name} icon=${icon} label=${t(`markdown.style_${name}`)} selected=${mode === name} onClick=${() => set({ mode: name })} />`)}
        <${IconButton} icon="grid2x2" label=${t('markdown.style_all')} onClick=${() => frame(SIDES)} />
        ${SIDES.map(side => html`<${IconButton} key=${side} icon=${SIDE_ICONS[side]} label=${t(`markdown.style_${side}`)} onClick=${() => frame([side])} />`)}
      </${Line}>
    </div>
  `;
}
