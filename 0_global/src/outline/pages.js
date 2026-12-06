export function flattenOutline(nodes, isCollapsed) {
  const rows = [];
  const walk = (list, depth) => list.forEach((node) => {
    rows.push({ node, depth });
    if (node.children.length > 0 && !isCollapsed(node)) walk(node.children, depth + 1);
  });
  walk(nodes, 0);
  return rows;
}
