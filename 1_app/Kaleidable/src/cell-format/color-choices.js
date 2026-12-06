import { t } from '@global/config/locales.js';
import { parseDeclarations } from '@global/config/csv.js';
import { GLOBAL_SETTINGS } from '@global/config/settings.js';

const GROUP_SECTION = '樣式/主題/顏色組';
const COLOR_SECTIONS = [GROUP_SECTION, '樣式/主題/前景', '樣式/主題/背景'];

const declared = row => parseDeclarations(row.value).filter(([name, value]) => name.startsWith('--') && !value.includes('gradient('));

export const groupColorNames = () => GLOBAL_SETTINGS.filter(row => row.path === GROUP_SECTION).flatMap(row => declared(row).map(([name]) => name));

const labelOf = name => t(`color.${name.slice(2).replace(/-/g, '_')}`);

export const colorChoices = () => GLOBAL_SETTINGS
  .filter(row => COLOR_SECTIONS.includes(row.path))
  .flatMap(row => declared(row).map(([name]) => ({ name, label: labelOf(name) })));
