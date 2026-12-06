const extensionOf = (path) => {
  const name = path.split(/[\\/]/).pop();
  return name.includes('.') ? name.split('.').pop().toLowerCase() : '';
};

const sameList = (a = [], b = []) => a.length === b.length && a.every((item, index) => item === b[index]);
const sameColumn = (a, b) => a === b || (a.name === b.name && a.type === b.type && (a.description || '') === (b.description || '') && sameList(a.options, b.options));
const sameRow = (a, b) => a === b || sameList(a.cells, b.cells);

function sameTable(a, b) {
  if (a === b) return true;
  if (a.columns.length !== b.columns.length || a.rows.length !== b.rows.length) return false;
  return a.columns.every((column, index) => sameColumn(column, b.columns[index])) && a.rows.every((row, index) => sameRow(row, b.rows[index]));
}

const sameText = (a, b) => a === b || (a.length === b.length && a.toString() === b.toString());

const TABLE_EXTENSIONS = ['csv', 'tsv', 'json', 'yaml', 'yml', 'toml'];
const RAW_EXTENSIONS = ['json', 'yaml', 'yml', 'toml'];

export function createDocumentTypes({ api, tableFromData, tableToData }) {
  const table = {
    kind: 'table',
    alwaysCheckMtime: false,
    keepsDraft: false,
    load: path => api.load(path),
    save: (path, content, expectedMtime) => api.save(path, tableToData(content), { expectedMtime }),
    fromData: tableFromData,
    toData: tableToData,
    isData: data => Array.isArray(data?.columns) && Array.isArray(data.rows),
    isSame: () => false,
    sameContent: sameTable,
  };
  const text = {
    kind: 'text',
    alwaysCheckMtime: true,
    keepsDraft: true,
    load: path => api.loadText(path),
    save: (path, content, expectedMtime) => api.saveText(path, content.toString(), expectedMtime),
    fromData: data => data.text.replace(/\r\n?/g, '\n'),
    toData: content => ({ text: content.toString() }),
    isData: data => typeof data?.text === 'string',
    isSame: (a, b) => a.text === b.text,
    sameContent: sameText,
  };
  const raw = { ...text, plain: true };
  const types = { ...Object.fromEntries(TABLE_EXTENSIONS.map(extension => [extension, table])), md: text };
  const typeOf = path => (Object.hasOwn(types, extensionOf(path)) ? types[extensionOf(path)] : null);
  typeOf.fallback = path => (RAW_EXTENSIONS.includes(extensionOf(path)) ? raw : null);
  typeOf.accepts = (path, type) => type !== null && (typeOf(path) === type || typeOf.fallback(path) === type);
  return typeOf;
}

export function expectedMtimeFor(type, mtime, { autoSave, overwrite }) {
  return overwrite || (autoSave && !type.alwaysCheckMtime) ? null : mtime;
}
