import { useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { RenameInput } from '@global/controls/rename-input.js';
import { t } from '@global/config/locales.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { Icon } from '@global/ui/icons.js';
import { useTooltip } from '@global/overlay/tooltip.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { arrangedMenu } from '../environment/menu-order.js';
import { activePath } from '../tabs/active.js';
import { sourceFormat, sourceTemplate } from '../convert/session.js';
import { table } from '../document/table.js';
import { baseKind } from '../tabs/projection.js';
import { VIEW_IDS, formatViewOf, viewGlyph, viewLabel } from './registry.js';
import { setViewName, viewsOf } from './state.js';
import { closeViewTab, showView } from './switch.js';

const MIDDLE_BUTTON = 1;
const TOOLTIP = { below: true };
const TEXT_DOCUMENT = 'text';
const MARKDOWN = 'md';
const TERM_NAMES = ['section', 'term', 'abbr', 'original', 'definition', 'example', 'url'];
const PLAIN_NAMES = 'content,section';

function isOwnFormat({ format, templateId }) {
  if (format !== sourceFormat.peek()) return false;
  return !templateId || templateId === sourceTemplate.peek();
}

function lacksColumns(templateId, kind) {
  const columns = kind === 'table' ? table.peek().columns : [];
  if (columns.length === 0) return false;
  const names = columns.map(column => column.name);
  if (templateId === 'term') return !names.includes('term') || names.some(name => !TERM_NAMES.includes(name));
  return templateId === 'plain' && [...names].sort().join() !== PLAIN_NAMES;
}

function viewMenuItem(id, kind) {
  const spec = formatViewOf(id);
  if (spec && isOwnFormat(spec)) return null;
  const blocked = Boolean(spec) && spec.format === MARKDOWN && lacksColumns(spec.templateId, kind);
  return { ...viewGlyph(id), text: viewLabel(id), disabled: blocked, onSelect: () => showView(id) };
}

function openViewMenu(event) {
  const kind = baseKind.peek();
  const { left, bottom } = event.currentTarget.getBoundingClientRect();
  openContextMenu({ x: left, y: bottom, items: arrangedMenu(window.APP_STATE?.viewMenu, VIEW_IDS, id => viewMenuItem(id, kind)) });
}

function Glyph({ icon, image }) {
  return image ? html`<img class="view-tab-image" src=${image} alt="" />` : html`<${Icon} name=${icon || 'file'} />`;
}

function openViewTabMenu(event, { onRename, onClose }) {
  event.preventDefault();
  openContextMenu({ x: event.clientX, y: event.clientY, items: [
    { icon: 'pencil', text: t('views.rename'), command: 'tree.rename', onSelect: onRename },
    { icon: 'x', text: t('views.close'), onSelect: onClose },
  ] });
}

function Tab({ active, glyph, text, onSelect, onClose, onRename }) {
  const [renaming, setRenaming] = useState(false);
  const startRename = onRename ? () => setRenaming(true) : undefined;
  const rename = (name) => {
    setRenaming(false);
    onRename(name);
  };
  const renameByKey = (event) => {
    if (!startRename || !matchesHotkey(event, 'tree.rename')) return;
    event.preventDefault();
    event.stopPropagation();
    startRename();
  };
  const closeRef = useTooltip(t('views.close'), TOOLTIP);
  const closeWithMiddleButton = (event) => {
    if (event.button !== MIDDLE_BUTTON || !onClose) return;
    event.preventDefault();
    onClose();
  };
  return html`
    <div class=${`view-tab${active ? ' active' : ''}`} onAuxClick=${closeWithMiddleButton} onContextMenu=${onRename ? event => openViewTabMenu(event, { onRename: startRename, onClose }) : undefined}>
      ${renaming
        ? html`<span key="rename" class="view-tab-label"><${Glyph} ...${glyph} /><${RenameInput} className="text-input view-tab-rename" value=${text} onCommit=${rename} onCancel=${() => setRenaming(false)} /></span>`
        : html`<button type="button" key="select" class="view-tab-select" role="tab" aria-selected=${active ? 'true' : 'false'} onClick=${onSelect} onDblClick=${startRename} onKeyDown=${renameByKey}>
          <span class="view-tab-label"><${Glyph} ...${glyph} /><span>${text}</span></span>
        </button>`}
      ${onClose && html`<button type="button" class="view-tab-close" ref=${closeRef} aria-label=${t('views.close')} onClick=${onClose}><${Icon} name="x" /></button>`}
    </div>
  `;
}

export function ViewTabs() {
  const { open, active, names } = viewsOf(activePath.value);
  const isText = baseKind.value === TEXT_DOCUMENT;
  const baseIcon = isText ? 'type' : 'table';
  const baseText = t(isText ? 'markdown.view_text' : 'table.view_grid');
  const addRef = useTooltip(t('views.add'), TOOLTIP);
  return html`
    <div class="view-tabs" role="tablist">
      <${Tab} key="base" active=${!active} glyph=${{ icon: baseIcon }} text=${baseText} onSelect=${() => showView('')} />
      ${open.map(id => html`<${Tab} key=${id} active=${id === active} glyph=${viewGlyph(id)} text=${names[id] || viewLabel(id)} onSelect=${() => showView(id)} onClose=${() => closeViewTab(id)} onRename=${name => setViewName(id, name)} />`)}
      <button type="button" key="add" class="view-tab-add" ref=${addRef} aria-label=${t('views.add')} onClick=${openViewMenu}><${Icon} name="plus" /></button>
    </div>
  `;
}
