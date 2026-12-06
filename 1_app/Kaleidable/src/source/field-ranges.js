export function fieldRanges(line, delimiter = ',') {
  const ranges = [];
  let start = 0;
  let quoted = false;
  for (let index = 0; index <= line.length; index++) {
    const char = line[index];
    if (char === '"') quoted = !quoted;
    else if ((char === delimiter && !quoted) || index === line.length) {
      ranges.push([start, index]);
      start = index + 1;
    }
  }
  return ranges;
}
