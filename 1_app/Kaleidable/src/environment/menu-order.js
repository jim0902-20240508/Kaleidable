const SEPARATOR_TOKEN = '---';

export function arrangedMenu(order, known, createItem) {
  const seen = new Set();
  return (order?.length ? order : known).flatMap((id) => {
    if (id === SEPARATOR_TOKEN) return [{ separator: true }];
    if (seen.has(id) || !known.includes(id)) return [];
    seen.add(id);
    return [createItem(id)];
  });
}
