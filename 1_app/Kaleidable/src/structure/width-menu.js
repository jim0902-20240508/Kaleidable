import { t } from '@global/config/locales.js';
import { view, viewState } from '../document/table.js';
import { AUTO_CONTENT, AUTO_HEADER } from '../filter/settings.js';

function widthItems(index, targets) {
  const current = view.value.widths[index];
  const choice = (width, text) => ({ icon: width !== null && width === current ? 'check' : undefined, text, onSelect: () => viewState.setWidth(targets, width) });
  const presets = window.APP_STATE?.widthPresets || [];
  return [
    choice(AUTO_CONTENT, t('table.width_auto_content')),
    choice(AUTO_HEADER, t('table.width_auto_header')),
    ...presets.map(width => choice(width, t('table.width_pixels', { width }))),
    choice(null, t('table.width_default')),
  ];
}

export function widthMenuItem(index, targets, text = t('table.width_menu')) {
  return { icon: 'arrowLeftRight', text, submenu: widthItems(index, targets) };
}
