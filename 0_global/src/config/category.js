const SEPARATOR = '/';
const ESCAPE = '\\';

export function splitCategory(value) {
  const segments = [];
  let current = '';
  const text = String(value ?? '');
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === ESCAPE) {
      current += index + 1 < text.length ? text[++index] : ESCAPE;
    } else if (character === SEPARATOR) {
      segments.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  segments.push(current.trim());
  return segments.filter(Boolean);
}

const escapeSegment = segment => segment.replaceAll(ESCAPE, ESCAPE + ESCAPE).replaceAll(SEPARATOR, ESCAPE + SEPARATOR);

export function joinCategory(segments) {
  return segments.map(escapeSegment).join(SEPARATOR);
}
