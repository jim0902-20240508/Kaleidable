import { t } from '../config/locales.js';

const EDIT_ITEMS = [
  { action: 'startCreate', can: 'create', icon: 'plus', text: () => t('tree.new_file'), command: 'tree.new_file' },
  { action: 'openDefault', can: 'openDefault', icon: 'externalLink', text: () => t('tree.open_default'), command: 'tree.open_default' },
  { action: 'startRename', can: 'rename', icon: 'pencil', text: () => t('tree.rename'), command: 'tree.rename' },
  { action: 'copy', can: 'copy', icon: 'copy', text: () => t('tree.copy'), command: 'clipboard.copy' },
  { action: 'copyPath', can: 'copyPath', icon: 'copy', text: () => t('tree.copy_path'), command: 'tree.copy_path' },
  { action: 'cut', can: 'cut', icon: 'scissors', text: () => t('tree.cut'), command: 'clipboard.cut' },
  { action: 'paste', can: 'paste', icon: 'clipboardPaste', text: () => t('tree.paste'), command: 'clipboard.paste' },
  { action: 'duplicate', can: 'duplicate', icon: 'copyPlus', text: count => t('tree.duplicate', { count }), command: 'tree.duplicate' },
  { action: 'selectAll', can: 'selectAll', icon: 'textSelect', text: () => t('tree.select_all'), command: 'tree.select_all' },
  { action: 'delete', can: 'delete', icon: 'trash2', text: () => t('tree.delete'), command: 'tree.delete' }
];

export function editMenuItems(can, actions) {
  const count = Math.max(Number(can.count) || 0, 1);
  return EDIT_ITEMS
    .filter(item => typeof actions[item.action] === 'function' && (item.action !== 'selectAll' || can.selectAll))
    .map(item => ({ icon: item.icon, text: item.text(count), command: item.command, disabled: !can[item.can], onSelect: () => actions[item.action]() }));
}

export const editModeItem = (active, onSelect) => ({ icon: active ? 'check' : 'penLine', text: t('tree.edit_mode'), command: 'tree.edit_mode', onSelect });
