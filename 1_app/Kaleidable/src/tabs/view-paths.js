export function planViewMoves(paths, remap, preferred, keyOf) {
  const sources = [];
  const byTarget = new Map();
  for (const from of new Set(paths)) {
    const to = remap(from);
    if (to === from) continue;
    sources.push(from);
    const key = keyOf(to);
    if (!byTarget.has(key) || from === preferred) byTarget.set(key, { from, to });
  }
  return { sources, moves: [...byTarget.values()] };
}
