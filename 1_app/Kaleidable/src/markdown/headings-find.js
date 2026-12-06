const HEADING = /^[ \t]{0,3}#{1,9}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^[ \t]*(```|~~~)/;

const normalize = text => text.replace(/\s+/g, ' ').trim().toLowerCase();

export function headingLine(text, heading) {
  const wanted = normalize(heading);
  let fence = '';
  const index = String(text).split('\n').findIndex((line) => {
    const mark = FENCE.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark === fence) fence = '';
      return false;
    }
    const found = !fence && HEADING.exec(line);
    return Boolean(found) && normalize(found[1]) === wanted;
  });
  return index + 1;
}
