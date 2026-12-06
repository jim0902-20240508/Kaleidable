export function insertColumn(tableData, index, column, cellOf = () => '') {
  const insertAt = (list, item) => [...list.slice(0, index), item, ...list.slice(index)];
  return {
    columns: insertAt(tableData.columns, column),
    rows: tableData.rows.map(row => ({ ...row, cells: insertAt(row.cells, cellOf(row)) })),
  };
}

export function removeColumn(tableData, index) {
  const removeAt = list => list.filter((_, position) => position !== index);
  return {
    columns: removeAt(tableData.columns),
    rows: tableData.rows.map(row => ({ ...row, cells: removeAt(row.cells) })),
  };
}

export function reorderColumns(tableData, order) {
  const arrange = list => order.map(index => list[index] ?? '');
  return { columns: arrange(tableData.columns), rows: tableData.rows.map(row => ({ ...row, cells: arrange(row.cells) })) };
}

export function movedIndexMap(order) {
  const positions = new Map(order.map((index, position) => [index, position]));
  return old => positions.get(old) ?? old;
}

export const insertedIndexMap = index => old => (old >= index ? old + 1 : old);

export const removedIndexMap = index => old => (old === index ? null : old > index ? old - 1 : old);

const shiftRules = (rules, mapIndex) => (rules || []).flatMap((rule) => {
  if (!Number.isInteger(rule.column)) return [rule];
  const column = mapIndex(rule.column);
  return column === null ? [] : [{ ...rule, column }];
});

function shiftTerm(term, mapIndex, removedName) {
  if (!Number.isInteger(term.column)) return term;
  const column = mapIndex(term.column);
  return column === null ? { ...term, column: null, missing: removedName ?? '' } : { ...term, column };
}

const shiftFilters = (filters, mapIndex, removedName) => (filters || []).map((rule) => {
  const terms = (rule.terms || []).map(term => shiftTerm(term, mapIndex, removedName));
  const lost = terms.some((term, index) => term.column === null && Number.isInteger(rule.terms[index].column));
  return lost ? { ...rule, terms, enabled: false } : { ...rule, terms };
});

function shiftKeys(record, mapIndex) {
  return Object.fromEntries(Object.entries(record || {})
    .map(([key, value]) => [mapIndex(Number(key)), value])
    .filter(([key]) => key !== null));
}

export function shiftView(view, mapIndex, removedName) {
  const groupBy = view.groupBy === null ? null : mapIndex(view.groupBy);
  return {
    ...view,
    sorts: shiftRules(view.sorts, mapIndex),
    groupBy,
    collapsed: groupBy === null && view.groupBy !== null ? [] : view.collapsed,
    hidden: (view.hidden || []).map(mapIndex).filter(index => index !== null),
    filters: shiftFilters(view.filters, mapIndex, removedName),
    widths: shiftKeys(view.widths, mapIndex),
    unfolded: (view.unfolded || []).map(mapIndex).filter(index => index !== null),
    display: shiftKeys(view.display, mapIndex),
  };
}

export function uniqueName(names, base) {
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
}
