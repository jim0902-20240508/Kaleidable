import { CELL_BORDER } from '../html-tags.js';
import { SIDES, bareTag, setBorder, styleOf, tagAttributes, tagSource, withStyle } from './html-source.js';

const BACKGROUND = 'background-color';
const SIDE_NAMES = SIDES.map(side => `border-${side}`);
const TABLE_NAMES = [BACKGROUND, CELL_BORDER];
const ROW_NAMES = [BACKGROUND, 'border-top', 'border-bottom'];
const COLUMN_NAMES = [BACKGROUND, 'border-left', 'border-right'];

const range = length => Array.from({ length }, (_, index) => index);
const picked = (holder, names) => [...styleOf(holder)].filter(([name]) => names.includes(name));
const cleared = names => Object.fromEntries(names.map(name => [name, '']));
const keyOf = ({ r, c }) => `${r}:${c}`;

const tableHolder = model => ({ attributes: tagAttributes(model.table) });
const rowHolder = row => ({ attributes: tagAttributes(row.raw) });
const columnHolder = (model, c) => ({ attributes: model.cols[c] ?? [] });

const sharedBorder = model => styleOf(tableHolder(model)).get(CELL_BORDER) ?? '';

function tableStyles(model) {
  const border = sharedBorder(model);
  return [...picked(tableHolder(model), [BACKGROUND]), ...(border ? SIDE_NAMES.map(name => [name, border]) : [])];
}

const inherited = (model, cell) => [
  ...tableStyles(model),
  ...picked(columnHolder(model, cell.c), COLUMN_NAMES),
  ...picked(rowHolder(model.rows[cell.r]), ROW_NAMES),
];

export const effectiveStyle = (model, cell) => new Map([...inherited(model, cell), ...styleOf(cell)]);

const stripped = (raw, name, names) => tagSource(name, withStyle({ attributes: tagAttributes(raw) }, cleared(names)).attributes);

function expandStyles(model) {
  return {
    ...model,
    table: stripped(model.table, 'table', TABLE_NAMES),
    rows: model.rows.map(row => ({ ...row, raw: stripped(row.raw, 'tr', ROW_NAMES) })),
    cols: range(model.columns).map(c => withStyle(columnHolder(model, c), cleared(COLUMN_NAMES)).attributes),
    cells: model.cells.map(cell => withStyle({ ...cell, attributes: cell.attributes.filter(([key]) => key !== 'style') }, Object.fromEntries(effectiveStyle(model, cell)))),
  };
}

function uniform(cells, name) {
  const values = new Set(cells.map(cell => styleOf(cell).get(name) ?? ''));
  return values.size === 1 ? [...values][0] : '';
}

function lineCells(model, axis, index) {
  const [start, span] = axis === 'row' ? ['r', 'rs'] : ['c', 'cs'];
  return model.cells.filter(cell => index >= cell[start] && index < cell[start] + cell[span]);
}

const isPlainLine = cells => cells.length > 1 && cells.every(cell => cell.rs === 1 && cell.cs === 1);

function sharedStyles(model, axis, names) {
  return range(axis === 'row' ? model.rows.length : model.columns).map((index) => {
    const cells = lineCells(model, axis, index);
    return isPlainLine(cells) ? Object.fromEntries(names.map(name => [name, uniform(cells, name)]).filter(([, value]) => value)) : {};
  });
}

function commonBorder(cells, previous) {
  const values = cells.flatMap(cell => SIDE_NAMES.map(name => styleOf(cell).get(name) ?? ''));
  if (!values.every(Boolean)) return '';
  return new Set(values).size === 1 ? values[0] : previous;
}

const withoutBorder = (cell, border) => withStyle(cell, cleared(SIDE_NAMES.filter(name => styleOf(cell).get(name) === border)));

function collapseStyles(source, previous) {
  const border = commonBorder(source.cells, previous);
  const model = border ? { ...source, cells: source.cells.map(cell => withoutBorder(cell, border)) } : source;
  const background = isPlainLine(model.cells) ? uniform(model.cells, BACKGROUND) : '';
  const scoped = names => (border ? [BACKGROUND] : names).filter(name => !(background && name === BACKGROUND));
  const rows = sharedStyles(model, 'row', scoped(ROW_NAMES));
  const columns = sharedStyles(model, 'column', scoped(COLUMN_NAMES));
  const applied = (holder, patch) => withStyle(holder, patch).attributes;
  return {
    ...model,
    table: tagSource('table', applied(tableHolder(model), { [BACKGROUND]: background, [CELL_BORDER]: border })),
    rows: model.rows.map((row, r) => ({ ...row, raw: tagSource('tr', applied(rowHolder(row), rows[r])) })),
    cols: columns.map((patch, c) => applied(columnHolder(model, c), patch)),
    cells: model.cells.map(cell => withStyle(cell, cleared([...(background ? [BACKGROUND] : []), ...Object.keys(rows[cell.r]), ...Object.keys(columns[cell.c])]))),
  };
}

function editExpanded(model, cells, change) {
  const keys = new Set(cells.map(keyOf));
  const expanded = expandStyles(model);
  return collapseStyles(change(expanded, expanded.cells.filter(cell => keys.has(keyOf(cell)))), sharedBorder(model));
}

const replacing = (model, targets, make) => ({ ...model, cells: model.cells.map(cell => (targets.includes(cell) ? make(cell) : cell)) });

export function paintBackground(model, cells, color, defaultOf) {
  const differs = cell => (effectiveStyle(model, cell).get(BACKGROUND) || defaultOf(cell)) !== color;
  const targets = cells.filter(differs);
  if (targets.length === 0) return null;
  return editExpanded(model, targets, (expanded, found) => replacing(expanded, found, cell => withStyle(cell, { [BACKGROUND]: color === defaultOf(cell) ? '' : color })));
}

export function paintBorder(model, cells, sides, value, defaultValue) {
  const differs = cell => sides.some((side) => {
    const style = effectiveStyle(model, cell);
    const found = style.get(`border-${side}`) ?? style.get('border') ?? '';
    return value === '' ? found !== '' : (found || defaultValue) !== value;
  });
  const targets = cells.filter(differs);
  if (targets.length === 0) return null;
  const restores = value === '' || value === defaultValue;
  const keepsShared = sharedBorder(model) && targets.length < model.cells.length;
  const written = restores ? (keepsShared ? defaultValue : '') : value;
  return editExpanded(model, targets, (expanded, found) => setBorder(expanded, found, sides, written));
}

const isClean = model => bareTag(model.table) && model.rows.every(row => bareTag(row.raw)) && model.cols.every(attributes => attributes.length === 0) && model.cells.every(cell => cell.attributes.length === 0);

export function clearStyles(model, cells) {
  if (isClean(model)) return null;
  return editExpanded(model, cells, (expanded, found) => {
    const selected = new Set(found);
    const covered = (axis, index) => lineCells(expanded, axis, index).every(cell => selected.has(cell));
    const whole = found.length === expanded.cells.length;
    const next = replacing(expanded, found, cell => ({ ...cell, attributes: [] }));
    return {
      ...next,
      table: whole ? '<table>' : expanded.table,
      rows: expanded.rows.map((row, r) => ({
        ...row,
        raw: covered('row', r) ? '<tr>' : row.raw,
        section: whole && row.section ? { name: row.section.name, raw: `<${row.section.name}>` } : row.section,
      })),
      cols: expanded.cols.map((attributes, c) => (covered('column', c) ? [] : attributes)),
    };
  });
}
