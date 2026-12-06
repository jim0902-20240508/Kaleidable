export function nearestBoundary(position, edges, tolerance) {
  let nearest = -1;
  let shortest = tolerance;
  edges.forEach((edge, index) => {
    const distance = Math.abs(position - edge);
    if (distance > shortest || (distance === shortest && nearest >= 0)) return;
    nearest = index;
    shortest = distance;
  });
  return nearest;
}

export function movedOrder(count, indices, boundary) {
  const moving = new Set(indices);
  const all = Array.from({ length: count }, (_, index) => index);
  const others = all.filter(index => !moving.has(index));
  const order = [...others.filter(index => index < boundary), ...all.filter(index => moving.has(index)), ...others.filter(index => index >= boundary)];
  return order.every((index, position) => index === position) ? null : order;
}

export const columnInsertIndex = (visible, boundary) => (boundary === 0 ? visible[0] ?? 0 : visible[boundary - 1] + 1);
