import { computed, effect, signal, untracked } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { PLAIN_TEMPLATE, formats, formatInfo } from './format-label.js';
import { activePath } from '../tabs/active.js';
import { api } from '../environment/api.js';
import { cleanPath } from '@global/sources/sources.js';
import { copyText } from '@global/overlay/toast.js';
import { table, view, viewFile } from '../document/table.js';
import { selectedCells } from '../range/select.js';
import { currentMarkdown, markdownSelection } from '../markdown/editor.js';
import { tableSelection } from '../markdown/table/grid.js';
import { arrangeRows } from '../table/rows.js';
import { showCopyToast } from '../environment/dom.js';
import { MODES, convertCompatibility } from './compatibility.js';
import { createDocumentSource } from './document-source.js';
import { createColorResolver, readPalette } from './palette.js';
import { conversionRules } from './rules.js';
import { applyEdits } from './source-scan.js';

const COMPATIBILITY_KEY = 'converter_compatibility';
const BOX_FORMAT = 'box';
const TEXT_FORMAT = 'md';
const TABLE_FORMAT = 'csv';
const TABLE_TEMPLATE = 'table';
const TERM_TEMPLATE = 'term';
const NO_DETECTION = { template: '', source_template: '', term_mismatch: { missing: [], extra: [] } };
const BOX_ROW = /^[^\S\n]*[│┃║]/m;
const SELECTION_DELAY_MS = 200;

const storedCompatibility = localStorage.getItem(COMPATIBILITY_KEY);
export const compatibility = signal(MODES.includes(storedCompatibility) ? storedCompatibility : '');
export const previewText = signal(null);
const sourcePath = signal('');
const fileFormat = signal('');
const template = signal('');
export const sourceTemplate = signal('');
const termMismatch = signal({ missing: [], extra: [] });

let ctxRef = null;
let detectRequest = 0;

const fileNameOf = path => cleanPath(path).split(/[\\/]/).pop() || '';
const extensionOf = path => {
  const name = fileNameOf(path);
  return name.includes('.') ? name.split('.').pop().toLowerCase() : '';
};
const templatesOfFormat = format => formatInfo(format)?.templates || [];

const describeMismatch = ({ missing, extra }) => {
  const separator = t('convert.list_separator');
  const parts = [
    missing.length && t('convert.mismatch_missing', { names: missing.join(separator) }),
    extra.length && t('convert.mismatch_extra', { names: extra.join(separator) }),
  ].filter(Boolean);
  return t('convert.template_mismatch', { details: parts.join(t('convert.detail_separator')) });
};

const isMarkdownOpen = computed(() => fileFormat.value === TEXT_FORMAT && !viewFile.value);
const gridSelection = computed(() => (isMarkdownOpen.value ? tableSelection.value : null));
const selectedText = computed(() => (isMarkdownOpen.value ? gridSelection.value?.text ?? markdownSelection.value : ''));
const sourceText = computed(() => (selectedText.value.trim() ? selectedText.value : null));
const sourceIsOpenTable = computed(() => Boolean(viewFile.value) && table.value.columns.length > 0 && cleanPath(viewFile.value) === sourcePath.value);

export const sourceFormat = computed(() => {
  if (sourceText.value !== null && !gridSelection.value && BOX_ROW.test(sourceText.value)) return BOX_FORMAT;
  return fileFormat.value || (sourceIsOpenTable.value ? TABLE_FORMAT : '');
});

const isSource = (format, templateId = '') => format === sourceFormat.value && (templatesOfFormat(format).length === 0 || templateId === sourceTemplate.value);

export const termProblem = computed(() => (termMismatch.value.missing.length || termMismatch.value.extra.length ? describeMismatch(termMismatch.value) : ''));

const compatibilityBlocked = computed(() => compatibility.value !== '' && Boolean(sourcePath.value) && !isMarkdownOpen.value && !sourceIsOpenTable.value);

export function targetsFor({ clipboard = false } = {}) {
  return formats.value
    .filter(info => !(clipboard && info.binary))
    .flatMap(({ id: format }) => {
      const templates = templatesOfFormat(format);
      return (templates.length > 0 ? templates : ['']).filter(templateId => !isSource(format, templateId)).map(templateId => ({ format, templateId }));
    });
}

export function targetProblem({ templateId }) {
  if (!sourceFormat.value || !sourcePath.value.trim()) return t('convert.no_source_format');
  if (templateId === TERM_TEMPLATE && termProblem.value) return termProblem.value;
  if (compatibilityBlocked.value) return t('convert.compatibility_unavailable');
  return '';
}

export function setCompatibility(value) {
  compatibility.value = value;
  localStorage.setItem(COMPATIBILITY_KEY, value);
}

const selectionBox = computed(() => {
  if (!sourceIsOpenTable.value) return null;
  const cells = selectedCells();
  if (cells.length === 0) return null;
  const rows = [...new Map(cells.map(cell => [cell.r, cell.row])).entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
  const columns = [...new Map(cells.map(cell => [cell.c, cell.column])).entries()].sort((a, b) => a[0] - b[0]).map(([, column]) => column);
  return { rows, columns, keys: new Set(cells.map(cell => `${cell.row.id}:${cell.column}`)) };
});

export function selectionHint() {
  if (selectionBox.value) return t('convert.selection_only', { rows: selectionBox.value.rows.length, columns: selectionBox.value.columns.length });
  if (gridSelection.value) return t('convert.selection_only', { rows: gridSelection.value.rows, columns: gridSelection.value.columns });
  if (sourceText.value !== null) return t('convert.text_selection', { count: sourceText.value.trim().split('\n').length });
  return '';
}

function shownColumns() {
  return table.value.columns.map((_, index) => index).filter(index => !view.value.hidden.includes(index));
}

function sourceTable() {
  if (!sourceIsOpenTable.value) return null;
  const { columns: allColumns, rows: allRows } = table.value;
  const box = selectionBox.value;
  if (box) {
    return {
      columns: box.columns.map(column => allColumns[column]),
      rows: box.rows.map(row => box.columns.map(column => (box.keys.has(`${row.id}:${column}`) ? row.cells[column] ?? '' : ''))),
    };
  }
  const columns = shownColumns();
  const rows = arrangeRows(allRows, allColumns, { ...view.value, collapsed: [] }).filter(item => item.kind === 'row').map(item => item.row);
  return { columns: columns.map(column => allColumns[column]), rows: rows.map(row => columns.map(column => row.cells[column] ?? '')) };
}

function applyDetection(info) {
  template.value = info.template;
  sourceTemplate.value = info.source_template;
  termMismatch.value = info.term_mismatch;
}

function detectTemplate() {
  const request = ++detectRequest;
  if (!sourcePath.value.trim() || !sourceFormat.value) {
    applyDetection(NO_DETECTION);
    return;
  }
  api.convertDetect({ source_format: sourceFormat.value, source_path: sourcePath.value, source_text: sourceText.value }).then((info) => {
    if (request === detectRequest) applyDetection(info);
  }).catch(() => {
    if (request === detectRequest) applyDetection(NO_DETECTION);
  });
}

function refreshSource() {
  sourceTemplate.value = '';
  detectTemplate();
}

function watchSelection() {
  let timer = null;
  let previous = sourceText.peek();
  effect(() => {
    const text = sourceText.value;
    if (text === previous) return;
    previous = text;
    clearTimeout(timer);
    timer = setTimeout(refreshSource, SELECTION_DELAY_MS);
  });
}

function setSource(path) {
  sourcePath.value = cleanPath(path);
  fileFormat.value = formats.value.find(item => item.readable && item.extensions.includes(extensionOf(path)))?.id || '';
  refreshSource();
}

function describe(info) {
  const parts = [t('convert.done_rows', { count: info.rows })];
  if (info.lossy) parts.push(t('convert.done_lossy'));
  if (info.skipped) parts.push(t('convert.done_skipped', { count: info.skipped }));
  if (info.rewritten?.length) parts.push(t('convert.done_rewritten', { count: info.rewritten.length, rows: info.rewritten.slice(0, 20).join('、') }));
  return parts.join('\n');
}

function convertSource(text, options) {
  const { changes, converted, skipped } = convertCompatibility(text, options.mode, options);
  options.counts.converted += converted;
  options.counts.skipped += skipped;
  return applyEdits(text, changes).text;
}

function compatibilityOptions() {
  const mode = compatibility.value;
  return { mode, rules: conversionRules.value, palette: mode === 'inline' ? readPalette() : null, resolveColor: createColorResolver(), counts: { converted: 0, skipped: 0 } };
}

const describeCompatibility = counts => t('convert.compatibility_result', counts);

export const canApplyCompatibility = () => compatibility.value !== '' && isMarkdownOpen.value && Boolean(currentMarkdown.value) && !gridSelection.value;

export function applyCompatibility() {
  if (!canApplyCompatibility()) return;
  try {
    const { editor } = currentMarkdown.value;
    const ranges = editor.getSelectedRanges();
    const { changes, converted, skipped } = convertCompatibility(editor.getText(), compatibility.value, { ...compatibilityOptions(), ranges: ranges.length > 0 ? ranges : null });
    if (changes.length > 0) editor.applyChanges(changes);
    showCopyToast(describeCompatibility({ converted, skipped }));
  } catch (error) {
    showCopyToast(t('convert.failed', { error: error.message }));
  }
}

function openMarkdownText() {
  if (sourceText.value !== null) return sourceText.value;
  if (previewText.value !== null) return previewText.value;
  if (!currentMarkdown.value) throw new Error(t('markdown.not_ready'));
  return currentMarkdown.value.editor.getText();
}

const writesDocument = ({ format, templateId }) => Boolean(formatInfo(format)?.documents.includes(templateId));

function createSource(target, options) {
  const usesOpenText = isMarkdownOpen.value && (previewText.value !== null || options || writesDocument(target));
  const text = usesOpenText ? openMarkdownText() : sourceText.value;
  const opened = sourceTable();
  if (!options) return { text, table: opened };
  return {
    text: text === null ? null : convertSource(text, options),
    table: opened && { ...opened, rows: opened.rows.map(cells => cells.map(cell => convertSource(cell, options))) },
  };
}

const sourceRequest = ({ text, table: opened }) => ({ source_format: sourceFormat.value, source_path: sourcePath.value, source_text: text, source_table: opened });

async function readAsMarkdown(source) {
  if (sourceFormat.value === TEXT_FORMAT) return source.text;
  const info = await api.convert({ ...sourceRequest(source), target_format: TEXT_FORMAT, target_template: template.value === PLAIN_TEMPLATE ? PLAIN_TEMPLATE : TABLE_TEMPLATE, to_clipboard: true });
  return info.text;
}

async function exportDocument(source, target, output) {
  const started = { path: sourcePath.value, editor: currentMarkdown.value?.editor };
  const text = createDocumentSource(await readAsMarkdown(source), { rules: conversionRules.value, resolveColor: createColorResolver() });
  if (started.path !== sourcePath.value || started.editor !== currentMarkdown.value?.editor) throw new Error(t('convert.source_changed'));
  return api.convertDocument({ ...output, target_format: target.format, target_template: target.templateId, source_path: started.path, text, palette: readPalette() });
}

async function convertTo(target, output) {
  const problem = targetProblem(target);
  if (problem) throw new Error(problem);
  const options = compatibility.value ? compatibilityOptions() : null;
  const isDocument = writesDocument(target);
  const source = createSource(target, options);
  const info = isDocument
    ? await exportDocument(source, target, output)
    : await api.convert({ ...sourceRequest(source), ...output, target_format: target.format, target_template: target.templateId });
  const notes = [options && describeCompatibility(options.counts), ...(info.warnings ?? [])].filter(Boolean);
  return { info, isDocument, notes };
}

export async function exportFile(target, { folder, overwrite }) {
  const { info, isDocument, notes } = await convertTo(target, { target_folder: folder, overwrite, to_clipboard: false });
  return { target: info.target, message: [isDocument ? t('convert.done_document') : describe(info), ...notes].join('\n') };
}

export async function copyConverted(target) {
  try {
    const { info, isDocument, notes } = await convertTo(target, { target_folder: '', overwrite: false, to_clipboard: true });
    const message = isDocument ? t('convert.copied_document') : t('convert.copied', { count: info.rows });
    const copied = await copyText(info.text);
    showCopyToast(copied ? [message, ...notes].join('\n') : t('convert.copy_failed'));
  } catch (error) {
    showCopyToast(t('convert.failed', { error: error.message }));
  }
}

export const openExported = path => ctxRef?.documents?.openPath(path);

export function initSession(ctx) {
  ctxRef = ctx;
  effect(() => {
    const path = activePath.value;
    untracked(() => setSource(path));
  });
  watchSelection();
  api.convertList().then(data => {
    formats.value = data.formats || [];
    setSource(sourcePath.value);
  }).catch(error => console.warn('轉換器清單載入失敗:', error.message));
}
