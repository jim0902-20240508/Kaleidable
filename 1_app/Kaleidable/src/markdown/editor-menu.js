import { t } from '@global/config/locales.js';
import { openContextMenu } from '@global/popup/context-menu.js';
import { editMenuItems } from '@global/popup/edit-menu.js';
import { hideTooltip } from '@global/overlay/tooltip.js';
import { markupList } from '../edit/markup-hotkeys.js';
import { LINK_COMMANDS, REPLACE_COMMANDS, commandItems } from '../environment/commands.js';
import { showCopyToast } from '../environment/dom.js';
import { LINK_ACTIONS, pasteFromMenu } from './link-title.js';

const OWN_MENU = '.md-table-host';
const TEXT_SUFFIX = '_text';
const HIGHLIGHT_SUFFIX = '_highlight';

const PARAGRAPH_COMMANDS = [
  ['markdown.toggle_bullet_list', 'list', 'bulletList'],
  ['markdown.toggle_numbered_list', 'listOrdered', 'numberedList'],
  ['markdown.toggle_custom_bullet', 'list', 'toggleCustomBullets'],
  ['markdown.toggle_callout', 'messageSquare', 'callout'],
  ['markdown.insert_table', 'table', 'insertTable'],
  ['markdown.promote_heading', 'arrowLeft', 'promoteHeading'],
  ['markdown.demote_heading', 'arrowRight', 'demoteHeading'],
];
const LINE_COMMANDS = [
  ['markdown.sort_lines', 'arrowUpNarrowWide', 'sortLines'],
  ['markdown.move_line_up', 'chevronUp', 'moveLineUp'],
  ['markdown.move_line_down', 'chevronDown', 'moveLineDown'],
  ['markdown.add_cursor_above', 'chevronUp', 'addCursorAbove'],
  ['markdown.add_cursor_below', 'chevronDown', 'addCursorBelow'],
];

function markupLabel(action) {
  const id = `markup.${action}`;
  const label = t(id);
  return label === id ? action : label;
}

const isColorMarkup = ({ action }) => action.endsWith(TEXT_SUFFIX) || action.endsWith(HIGHLIGHT_SUFFIX);

function buildItems({ editor, run, openSearch, actions, embedded, plain }) {
  const command = ([id, icon, name]) => ({ icon, text: t(id), command: id, onSelect: actions[name] ?? (() => run(name)) });
  const markupItem = icon => markup => ({ icon, text: markupLabel(markup.action), command: `markup.${markup.action}`, onSelect: () => run('toggleMarkup', markup) });
  const markups = markupList();
  const selected = editor.getSelection();
  const clipboard = async (task) => {
    try {
      await task();
    } catch (error) {
      showCopyToast(t('clipboard.access_failed', { error: error.message }));
    }
  };
  const copy = () => clipboard(() => navigator.clipboard.writeText(selected));
  const cut = () => clipboard(async () => {
    await navigator.clipboard.writeText(selected);
    editor.replaceSelection('');
  });
  const paste = plain
    ? () => clipboard(async () => editor.replaceSelection(await navigator.clipboard.readText()))
    : () => pasteFromMenu(editor);
  const linkItems = Object.entries(LINK_ACTIONS).map(([id, { run: act }]) => ({ icon: 'link', text: t(id), command: id, onSelect: () => act(editor) }));
  const basics = [
    ...editMenuItems({ copy: Boolean(selected), cut: Boolean(selected), paste: true }, { copy, cut, paste }),
    command(['edit.undo', 'undo2', 'undo']),
    command(['edit.redo', 'redo2', 'redo']),
    !embedded && { icon: 'search', text: t('markdown.search'), command: 'markdown.search', onSelect: openSearch },
  ];
  if (plain) return [...basics, ...commandItems(REPLACE_COMMANDS)];
  return [
    ...basics,
    { icon: 'bold', text: t('markdown.menu_format'), submenu: [
      command(['markdown.bold', 'bold', 'bold']),
      command(['markdown.italic', 'italic', 'italic']),
      ...markups.filter(markup => !isColorMarkup(markup)).map(markupItem('type')),
    ] },
    { icon: 'baseline', text: t('markdown.menu_text_color'), submenu: markups.filter(({ action }) => action.endsWith(TEXT_SUFFIX)).map(markupItem('baseline')) },
    { icon: 'highlighter', text: t('markdown.menu_highlight'), submenu: markups.filter(({ action }) => action.endsWith(HIGHLIGHT_SUFFIX)).map(markupItem('highlighter')) },
    { icon: 'pilcrow', text: t('markdown.menu_paragraph'), submenu: PARAGRAPH_COMMANDS.map(command) },
    { icon: 'arrowUpDown', text: t('markdown.menu_line'), submenu: LINE_COMMANDS.map(command) },
    { icon: 'languages', text: t('markdown.menu_convert'), submenu: [
      command(['markdown.to_traditional', 'languages', 'toTraditional']),
      ...linkItems,
      ...(embedded ? [] : commandItems([...REPLACE_COMMANDS, ...LINK_COMMANDS])),
    ] },
  ];
}

export function openEditorMenu(event, context) {
  if (event.defaultPrevented || event.shiftKey || !event.target.closest('.cm-content')) return;
  const holder = event.target.closest(OWN_MENU);
  if (holder && event.currentTarget.contains(holder)) return;
  event.preventDefault();
  hideTooltip();
  openContextMenu({ x: event.clientX, y: event.clientY, items: buildItems(context) });
}
