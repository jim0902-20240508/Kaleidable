import { escapeRegExp } from '../search/search.js';

function findMarked(text, start, end, marker) {
  const edge = escapeRegExp(marker);
  const pattern = new RegExp(`${edge}(|\\S|\\S.*?\\S)${edge}`, 'g');
  return [...text.matchAll(pattern)].find(found => found.index <= start && found.index + found[0].length >= end);
}

export function toggleMarker(text, start, end, marker) {
  const marked = findMarked(text, start, end, marker);
  if (marked) {
    const [whole, inner] = marked;
    return { from: marked.index, to: marked.index + whole.length, insert: inner, start: marked.index, end: marked.index + inner.length };
  }
  return { from: start, to: end, insert: `${marker}${text.slice(start, end)}${marker}`, start: start + marker.length, end: end + marker.length };
}
