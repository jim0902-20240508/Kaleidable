import { useEffect, useState } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { table } from '../document/table.js';
import { loadImage } from '../markdown/resources.js';
import { activePath } from '../tabs/active.js';
import { boardColumn, openRow, rowFields, rowTitle, shownRows } from './board-data.js';

const LINK_TYPES = ['url', 'path'];
const IMAGE_TARGET = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?[^/\\]*)?$/i;

function coverOf(row, columns) {
  const index = columns.findIndex((column, position) => LINK_TYPES.includes(column.type) && IMAGE_TARGET.test(row.cells[position] ?? ''));
  return index < 0 ? '' : row.cells[index];
}

function Cover({ target }) {
  const [source, setSource] = useState('');
  const path = activePath.peek();
  useEffect(() => {
    let removed = false;
    setSource('');
    loadImage(path, target).then(url => !removed && setSource(url), () => {});
    return () => { removed = true; };
  }, [target]);
  return source ? html`<img class="gallery-cover" src=${source} alt="" loading="lazy" />` : null;
}

export function GalleryView() {
  const { columns } = table.value;
  const title = boardColumn('gallery');
  const rows = shownRows();
  if (!title || rows.length === 0) return html`<div class="board-empty">${t(title ? 'views.no_rows' : 'table.empty')}</div>`;
  return html`
    <div class="gallery-view">
      ${rows.map((row) => {
        const cover = coverOf(row, columns);
        return html`
          <button type="button" key=${row.id} class="board-card gallery-card" onClick=${() => openRow(row, title.index, rows)}>
            ${cover && html`<${Cover} target=${cover} />`}
            <span class="gallery-title">${rowTitle(row)}</span>
            ${rowFields(row, [title.index]).map(field => html`
              <span key=${field.index} class="gallery-field"><span class="gallery-name">${field.name}</span><span class="gallery-value">${field.value}</span></span>
            `)}
          </button>
        `;
      })}
    </div>
  `;
}
