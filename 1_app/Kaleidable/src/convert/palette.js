import { t } from '@global/config/locales.js';
import { COLORS, DEFAULT_BACKGROUND } from '../markdown/custom-syntax.js';

const FOREGROUND = '--markdown-fg';
const CONTEXT_VALUE = /var\(|^(?:currentcolor|inherit|initial|unset|revert|revert-layer)$/i;
const OPAQUE_RGB = /^rgb\((\d+), (\d+), (\d+)\)$/;

function computedHex(value) {
  const probe = document.createElement('span');
  probe.style.color = value;
  if (!probe.style.color) return '';
  document.body.append(probe);
  const found = OPAQUE_RGB.exec(getComputedStyle(probe).color);
  probe.remove();
  return found ? found.slice(1).map(part => Number(part).toString(16).padStart(2, '0')).join('') : '';
}

export function createColorResolver() {
  const known = new Map();
  return (value) => {
    if (!known.has(value)) known.set(value, CONTEXT_VALUE.test(value.trim()) ? '' : computedHex(value));
    return known.get(value);
  };
}

function variableHex(name) {
  const defined = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = defined && computedHex(`var(${name})`);
  if (!hex) throw new Error(t('convert.invalid_color', { name }));
  return hex;
}

export function readPalette() {
  const collect = kind => Object.fromEntries(COLORS.map(color => [color.name, variableHex(color[kind])]));
  return { fg: collect('fg'), bg: { ...collect('bg'), default: variableHex(DEFAULT_BACKGROUND) }, text: variableHex(FOREGROUND) };
}
