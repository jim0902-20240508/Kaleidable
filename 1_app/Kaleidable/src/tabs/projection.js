import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { api } from '../environment/api.js';
import { formatViewOf } from '../views/registry.js';

const APPLY_DELAY_MS = 500;
const MARKDOWN = 'md';
const GRID_VIEW = 'csv';
const DELIMITERS = { csv: ',', tsv: '\t' };

export const baseKind = signal('table');

export function projectionSpec(id, kind) {
  if (!id) return null;
  const format = formatViewOf(id);
  if (kind === 'text') {
    if (!format || id === GRID_VIEW) return { kind: 'table', format: '', template: '' };
  } else if (!format) {
    return null;
  }
  return { kind: 'text', format: format.format, template: format.templateId };
}

export const sharesProjection = (projection, spec) => projection.spec.kind === spec.kind && projection.spec.format === spec.format && projection.spec.template === spec.template;

export const isRichView = spec => spec.format === MARKDOWN;

export const delimiterOf = spec => DELIMITERS[spec.format] ?? '';

const dataOf = (projection, tableToData) => (projection.spec.kind === 'table' ? tableToData(projection.content()) : { text: projection.content().toString() });

const describe = errors => errors.map(({ line, reason }) => (line ? t('views.error_line', { line, error: reason || t('views.cannot_hold') }) : reason));

export async function openProjection({ spec, base, fromData }) {
  const data = await api.openView({ base, view: spec });
  return { spec, initial: spec.kind === 'table' ? fromData(data) : data.text, errors: signal([]) };
}

export function createSync({ projection, tableToData, readBase, writeBase }) {
  let synced = JSON.stringify(dataOf(projection, tableToData));
  let timer = null;
  let running = null;
  const isPending = () => Boolean(running) || JSON.stringify(dataOf(projection, tableToData)) !== synced;
  const apply = () => {
    clearTimeout(timer);
    if (running) return running.then(apply);
    const after = dataOf(projection, tableToData);
    const key = JSON.stringify(after);
    if (key === synced) {
      projection.errors.value = [];
      writeBase(null);
      return Promise.resolve(true);
    }
    const base = readBase();
    running = api.mergeView({ base, view: projection.spec, before: JSON.parse(synced), after })
      .then((result) => {
        if (result.errors) {
          projection.errors.value = describe(result.errors);
          return false;
        }
        projection.errors.value = [];
        synced = key;
        writeBase(result, base);
        return true;
      }, (error) => {
        projection.errors.value = [error.message];
        return false;
      })
      .finally(() => { running = null; });
    return running.then(done => (done && JSON.stringify(dataOf(projection, tableToData)) !== synced ? apply() : done));
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(apply, APPLY_DELAY_MS);
  };
  return { isPending, flush: apply, schedule, cancel: () => clearTimeout(timer) };
}
