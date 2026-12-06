import { t } from '@global/config/locales.js';
import { formatIconUrl, formatLabel } from './format-label.js';
import { MODES } from './compatibility.js';
import { openExportDialog } from './export-dialog.js';
import { applyCompatibility, canApplyCompatibility, compatibility, copyConverted, initSession, setCompatibility, targetProblem, targetsFor } from './session.js';
import { registerMoreItems } from '../environment/more-items.js';

function compatibilityItems() {
  const choices = ['', ...MODES].map(mode => ({
    text: t(mode ? `convert.mode_${mode}` : 'convert.mode_none'),
    current: compatibility.peek() === mode,
    onSelect: () => setCompatibility(mode),
  }));
  return [...choices, { separator: true }, { icon: 'check', text: t('convert.apply_current'), disabled: !canApplyCompatibility(), onSelect: applyCompatibility }];
}

const targetItems = (targets, onSelect) => targets.map(target => ({
  image: formatIconUrl(target.format),
  text: formatLabel(target.format, target.templateId),
  disabled: Boolean(targetProblem(target)),
  onSelect: () => onSelect(target),
}));

function convertMenuItems() {
  return [
    { icon: 'arrowLeftRight', text: t('convert.compatibility'), submenu: compatibilityItems() },
    { icon: 'save', text: t('convert.export_file'), submenu: targetItems(targetsFor(), openExportDialog) },
    { icon: 'copy', text: t('convert.copy_as'), submenu: targetItems(targetsFor({ clipboard: true }), copyConverted) },
  ];
}

export function init(ctx) {
  registerMoreItems(convertMenuItems);
  initSession(ctx);
}
