import { t } from '@global/config/locales.js';

const definitions = new Map();

export function registerCommands(added) {
  Object.entries(added).forEach(([command, definition]) => definitions.set(command, definition));
}

export function commandItem(command) {
  const { icon, label, run } = definitions.get(command);
  return { command, icon, text: t(label), onSelect: run };
}

export const commandItems = commands => commands.filter(command => definitions.has(command)).map(commandItem);

export const HISTORY_COMMANDS = ['edit.undo', 'edit.redo'];
export const REPLACE_COMMANDS = ['replace.toggle_window', 'replace.all', 'replace.selection'];
export const LINK_COMMANDS = ['view.open_private'];
