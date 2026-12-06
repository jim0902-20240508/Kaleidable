import { t } from '@global/config/locales.js';
import { formatIconUrl, formatName } from '../convert/format-label.js';

const BOARD_VIEWS = {
  calendar: { icon: 'calendar', label: 'views.calendar' },
  gallery: { icon: 'layoutGrid', label: 'views.gallery' },
  kanban: { icon: 'squareKanban', label: 'views.kanban' },
};

const FORMAT_VIEWS = {
  'md-term': { format: 'md', templateId: 'term' },
  'md-table': { format: 'md', templateId: 'table' },
  'md-plain': { format: 'md', templateId: 'plain' },
  csv: { format: 'csv', templateId: '' },
  tsv: { format: 'tsv', templateId: '' },
  json: { format: 'json', templateId: '' },
  yaml: { format: 'yaml', templateId: '' },
  toml: { format: 'toml', templateId: '' },
  'html-table': { format: 'html', templateId: 'table' },
  box: { format: 'box', templateId: '' },
};

export const VIEW_IDS = [...Object.keys(FORMAT_VIEWS), ...Object.keys(BOARD_VIEWS)];

export const isViewId = id => VIEW_IDS.includes(id);

export const formatViewOf = id => FORMAT_VIEWS[id] ?? null;

export function viewLabel(id) {
  const board = BOARD_VIEWS[id];
  if (board) return t(board.label);
  const { format, templateId } = FORMAT_VIEWS[id];
  return format === 'md' ? t('convert.with_template', { format: formatName(format), template: t(`template.${templateId}`) }) : formatName(format);
}

export function viewGlyph(id) {
  const board = BOARD_VIEWS[id];
  return board ? { icon: board.icon } : { image: formatIconUrl(FORMAT_VIEWS[id].format) };
}
