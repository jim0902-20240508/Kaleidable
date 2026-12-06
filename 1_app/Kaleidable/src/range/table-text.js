const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

const normalizeLineBreaks = text => text.replace(/\r\n?/g, '\n');
const escapeHtml = text => text.replace(/[&<>"]/g, character => HTML_ESCAPES[character]);

export function formatHtmlTable(matrix) {
  const rows = matrix.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(normalizeLineBreaks(String(cell ?? ''))).replaceAll('\n', '<br>')}</td>`).join('')}</tr>`);
  return `<table>${rows.join('')}</table>`;
}

function cellText(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('br').forEach(lineBreak => lineBreak.replaceWith('\n'));
  return copy.textContent.replace(/ /g, ' ');
}

export function parseHtmlTable(html) {
  const tableElement = new DOMParser().parseFromString(String(html ?? ''), 'text/html').querySelector('table');
  if (!tableElement) return null;
  return [...tableElement.querySelectorAll('tr')].map(row => [...row.querySelectorAll('td, th')].map(cellText));
}

export function parseTsv(text) {
  const source = normalizeLineBreaks(String(text ?? '')).replace(/\n$/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let atCellStart = true;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
      continue;
    }
    if (character === '"' && atCellStart) {
      quoted = true;
      atCellStart = false;
    } else if (character === '\t') {
      row.push(cell);
      cell = '';
      atCellStart = true;
    } else if (character === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atCellStart = true;
    } else {
      cell += character;
      atCellStart = false;
    }
  }
  if (source.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
