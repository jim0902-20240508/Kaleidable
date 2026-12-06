import { customElement } from '../markdown/custom-syntax.js';
import { convertCompatibility } from './compatibility.js';
import { applyEdits, findCustom, findElements, formatSourceTag, hexColor, readCustom } from './source-scan.js';

const BLANK_LINE = /\n[ \t]*\n/;
const DEFAULT_NAME = 'default';

const colorAttributes = (kind, { name, hex }) => [[`data-${kind}`, hex ? `#${hex}` : name || DEFAULT_NAME]];

const syntaxAttributes = item => (item.kind === 'fold' ? Object.entries(customElement(item).attributes) : colorAttributes(item.kind, item));

function htmlChanges(text, resolveColor) {
  return findElements(text).flatMap(({ open, close }) => {
    const colors = close && !BLANK_LINE.test(text.slice(open.to, close.from)) ? readCustom(open, resolveColor) : null;
    if (!colors?.valid || colors.fold) return [];
    const attributes = ['fg', 'bg'].filter(kind => colors[kind]).flatMap(kind => colorAttributes(kind, colors[kind]));
    return [
      { from: open.from, to: open.to, insert: formatSourceTag('span', [...colors.rest, ...attributes]) },
      { from: close.from, to: close.to, insert: '</span>' },
    ];
  });
}

const syntaxChanges = text => findCustom(text).flatMap(color => [
  { from: color.from, to: color.contentFrom, insert: formatSourceTag('span', syntaxAttributes(color)) },
  { from: color.contentTo, to: color.to, insert: '</span>' },
]);

export function createDocumentSource(text, { rules = [], resolveColor = hexColor } = {}) {
  const updated = applyEdits(text, convertCompatibility(text, 'update', { rules }).changes).text;
  const withSyntax = applyEdits(updated, syntaxChanges(updated)).text;
  return applyEdits(withSyntax, htmlChanges(withSyntax, resolveColor)).text;
}
