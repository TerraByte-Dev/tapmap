// All coordinates are in map space. Layout never edits a screen or a route.
export const GAP = 26;
const horizontal = 164;
export const card = { w: 264, h: 104 };
export const launch = { w: 222, h: 430 };

export function indexRoutes(map) {
  const outgoing = new Map(Object.keys(map.screens).map((key) => [key, []]));
  for (const edge of map.edges) outgoing.get(edge.from).push(edge);
  const parent = new Map([[map.start, null]]);
  for (const key of parent.keys()) {
    for (const edge of outgoing.get(key)) {
      if (edge.enabled && !parent.has(edge.to)) parent.set(edge.to, edge);
    }
  }
  return { outgoing, parent };
}

export function routeTo(parent, key) {
  const route = [];
  while (parent.get(key)) {
    const edge = parent.get(key);
    route.push(edge);
    key = edge.from;
  }
  return route.reverse();
}

// Place each screen once, including historical branches and cycles. Connectors
// are drawn separately so that every observed edge remains visible.
export function layout(map) {
  const { outgoing, parent } = indexRoutes(map);
  const tree = new Map(Array.from(outgoing.keys(), (key) => [key, []]));
  const order = [...parent.keys()];
  for (const [key, edge] of parent) if (edge) tree.get(edge.from).push(key);
  for (const key of order) {
    for (const { to } of outgoing.get(key)) {
      if (parent.has(to)) continue;
      parent.set(to, null);
      tree.get(key).push(to);
      order.push(to);
    }
  }
  // Spread the longest branches across the row of siblings.
  const heights = new Map();
  const size = (key) => (key === map.start ? launch : card);
  for (let i = order.length - 1; i >= 0; i--) {
    const key = order[i],
      children = tree.get(key);
    const branches = children.filter((c) => tree.get(c).length);
    if (branches.length > 1 && branches.length < children.length) {
      const leaves = children.filter((c) => !tree.get(c).length);
      branches.forEach((c, j) => {
        leaves.splice(
          Math.round((j * (children.length - 1)) / (branches.length - 1)),
          0,
          c,
        );
      });
      tree.set(key, leaves);
    }
    const height = children.reduce(
      (sum, child) => sum + heights.get(child) + GAP,
      -GAP,
    );
    heights.set(key, Math.max(size(key).h, height));
  }
  const positions = new Map([
    [map.start, { x: 0, y: -launch.h / 2, ...launch }],
  ]);
  for (const key of order) {
    const p = positions.get(key),
      children = tree.get(key);
    let top =
      p.y +
      p.h / 2 -
      children.reduce((h, c) => h + heights.get(c) + GAP, -GAP) / 2;
    for (const c of children) {
      positions.set(c, {
        x: p.x + p.w + horizontal,
        y: top + (heights.get(c) - card.h) / 2,
        ...card,
      });
      top += heights.get(c) + GAP;
    }
  }
  // Sparse columns can move inward. Retain minimum gaps and tree order.
  const columns = new Map();
  for (const p of positions.values()) {
    if (!columns.has(p.x)) columns.set(p.x, []);
    columns.get(p.x).push(p);
  }
  for (const column of columns.values()) {
    if (column[0].x <= launch.w + horizontal) continue;
    column.sort((a, b) => a.y - b.y);
    const step = card.h + GAP;
    column.forEach((p, i) => {
      const packed = (i - (column.length - 1) / 2) * step - card.h / 2;
      p.y = p.y * 0.55 + packed * 0.45;
    });
  }
  return positions;
}

export function bounds(rects) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const r of rects) {
    x = Math.min(x, r.x);
    y = Math.min(y, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}

export function connector(a, b) {
  const x = a.x + a.w,
    y = a.y + a.h / 2;
  const u = b.x,
    v = b.y + b.h / 2;
  if (x + 32 < u) {
    const bend = (u - x) * 0.52;
    return `M${x} ${y} C${x + bend} ${y} ${u - bend} ${v} ${u} ${v}`;
  }
  // A back edge needs to clear both cards, even when they share a row.
  const mid =
    Math.abs(y - v) > (a.h + b.h) / 2 + 20
      ? (y + v) / 2
      : Math.max(a.y + a.h, b.y + b.h) + GAP / 2;
  const r = mid > y ? 12 : -12,
    t = v > mid ? 12 : -12;
  return `M${x} ${y} q32 0 32 ${r} V${mid - r} q0 ${r} -12 ${r} H${u - 20} q-12 0 -12 ${t} V${v - t} q0 ${t} 32 ${t}`;
}
