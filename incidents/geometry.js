// A point that is certainly inside a Polygon or MultiPolygon, near the middle of its largest part.
export function inside(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(x => x.type === 'Polygon' ? [x.coordinates] : x.type === 'MultiPolygon' ? x.coordinates : []) : [];
  let best = null, size = 0;
  for (const p of polys) { const a = Math.abs(middle(p[0]).area); if (a > size) { size = a; best = p; } }
  if (!best) return null;
  const {y} = middle(best[0]), xs = [];
  for (const ring of best) for (let i = 1; i < ring.length; i++) {       // where the rings cross the line through the middle
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
    if (y1 > y !== y2 > y) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1));
  }
  xs.sort((a, b) => a - b);
  let from = xs[0], to = xs[1];
  for (let i = 2; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > to - from) [from, to] = [xs[i], xs[i + 1]];
  const at = [(from + to) / 2, y].map(n => Math.round(n * 1e5) / 1e5);
  return at.every(Number.isFinite) ? at : null;
}
function middle(r) {
  let area = 0, x = 0, y = 0;
  const [ox, oy] = r[0];
  for (let i = 1; i < r.length; i++) {
    const ax = r[i - 1][0] - ox, ay = r[i - 1][1] - oy, bx = r[i][0] - ox, by = r[i][1] - oy, c = ax * by - bx * ay;
    area += c / 2; x += (ax + bx) * c; y += (ay + by) * c;
  }
  return {area, x: ox + x / (6 * area), y: oy + y / (6 * area)};
}
