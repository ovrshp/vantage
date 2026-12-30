/* One pin design for every section of the map.
   event   something that happened: a coloured disc with a white rim and a white symbol. The colour says what kind.
   place   something that is always there (a base, a bridge, a port): a dark disc with a coloured rim. Smaller, under the events.
   unit    a military unit: the same dark disc with its own badge inside, rim in the colour of its side
   dot     a place or unit seen from far away, or one with no room for its disc
   Reports that would overlap share one pin with a small count. Things that move (planes, ships) keep their own outline, since that shows where they are heading. */
(function (root) {
'use strict';
// 24 × 24, drawn as white lines
const G = {
  blast: '<path d="M12 2.5l2 6 5.8-2.8L17 11.4l5 2.8-6 .8.9 6.5-4.9-4.6-4.9 4.6.9-6.5-6-.8 5-2.8-2.8-5.7L10 8.500z"/>',
  missile: '<path d="M19.5 4.500c-4-.6-7.2 1-9.6 3.900L6.3 12.700l5 5 4.3-3.600c2.9-2.4 4.5-5.6 3.9-9.600zM8.5 10H5l-2 3.5 3.3-.8M14 15.500V19l-3.5 2 .8-3.300M6 18l-2.5 2.5"/>',
  drone: '<path d="M9 9l6 6M15 9l-6 6"/><circle cx="5.8" cy="5.8" r="3.2"/><circle cx="18.2" cy="5.8" r="3.2"/><circle cx="5.8" cy="18.2" r="3.2"/><circle cx="18.2" cy="18.2" r="3.2"/>',
  bomb: '<path d="M12 21.500c-3-2.2-4.5-5-4.5-8.500S9 7 12 5c3 2 4.5 4.5 4.5 8s-1.5 6.3-4.5 8.500zM12 5V2M8.5 2.500h7"/>',
  artillery: '<circle cx="8" cy="17" r="4"/><path d="M10 13.5 20 5M12.5 17H21"/>',
  flag: '<path d="M6 21.500V3M6 4h12.500l-3 4.2 3 4.300H6"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.500S22 12 22 12s-3.6 6.5-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
  jet: '<path d="M12 2.500v19M12 9l9 6.500M12 9l-9 6.500M12 18l4 3M12 18l-4 3"/>',
  ship: '<path d="M3 14h18l-3 6H6zM7 14V9h10v5M12 9V4"/>',
  mine: '<circle cx="12" cy="12" r="5.5"/><path d="M12 2.500v4M12 17.500v4M2.5 12h4M17.5 12h4M5.3 5.300l2.8 2.800M15.9 15.900l2.8 2.800M18.7 5.300l-2.8 2.800M8.1 15.900l-2.8 2.8"/>',
  gun: '<path d="M3 7.500h18v4h-8.500l-1.5 4H8L6.5 20H3l2-8.500H3z"/>',
  knife: '<path d="M20.5 3.5 9 15l-3-3zM7.5 13.500l-4.5 7M5.5 11.500l7 7"/>',
  fire: '<path d="M12 21.500c-4 0-6.5-2.7-6.5-6.2 0-4.3 4.3-5.8 4.8-12.3 4 2 8.2 6.7 8.2 11.8 0 4-2.5 6.7-6.5 6.700z"/>',
  car: '<path d="M4 16.500v-4l2.2-6h11.600l2.2 6v4zM4 12.500h16M7 16.500v3M17 16.500v3"/>',
  crowd: '<circle cx="12" cy="7" r="3.2"/><path d="M5.5 20.500c0-4.5 2.5-7 6.5-7s6.5 2.5 6.5 7M4.5 5.500v4M19.5 5.500v4"/>',
  wrench: '<path d="M20.5 7.200a5 5 0 0 1-6.7 5.800L7 20l-3-3 7-6.800a5 5 0 0 1 5.8-6.700l-2.9 3 .6 2.9 2.9.6z"/>',
  alert: '<path d="M12 4v10M12 18.800v.4"/>',
  news: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7.5 9.5h9M7.5 14.5h5"/>',
  star: '<path d="M12 2.5 14 10l7.5 2-7.5 2-2 7.5-2-7.500L2.5 12 10 10z"/>',
  atom: '<circle cx="12" cy="12" r="1.5"/><path d="M12 9.2 8.2 3.500a10 10 0 0 1 7.6 0zM14.4 13.400l6.9.4a10 10 0 0 1-3.8 6.600zM9.6 13.400l-6.9.4a10 10 0 0 0 3.8 6.600z"/>',
  radar: '<path d="M4 4c0 9 7 16 16 16zM12 12l6-6M10 21l2-3"/><circle cx="19" cy="5" r="1.5"/>',
  anchor: '<circle cx="12" cy="5" r="2.5"/><path d="M12 7.500V21M4 13c0 5 3.5 8 8 8s8-3 8-8M8 11h8"/>',
  bunker: '<path d="M3 19v-4a9 9 0 0 1 18 0v4zM8 19v-4h8v4"/>',
  ammo: '<path d="M6 20V9l2-5 2 5v11zM14 20V9l2-5 2 5v11zM4.5 20h15"/>',
  bolt: '<path d="M13.5 2.5 5 13.500h6l-1 8 8.5-11.500h-6z"/>',
  shield: '<path d="M12 2.5 20 5.500v6c0 5-3.3 8.3-8 10-4.7-1.7-8-5-8-10v-6z"/>',
  bridge: '<path d="M2.5 9h19M2.5 9v9M21.5 9v9M6 18c0-4 2.5-6 6-6s6 2 6 6"/>',
  factory: '<path d="M3 20.500V10l6 4v-4l6 4V4h5v16.500z"/>',
  drop: '<path d="M12 3c4 5 6 8 6 11.500a6 6 0 0 1-12 0C6 11 8 8 12 3z"/>',
  rail: '<path d="M6 4h12v11H6zM6 10h12M8 15l-3 6M16 15l3 6"/>',
  dam: '<path d="M4 4h6l5 16H4zM14 14c2-1.5 3 1.5 5 0l2-1M16 19c1.5-1 3 1 5 0"/>',
};
const cache = new Map(), uri = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
const lum = h => { const n = parseInt(h.slice(1), 16); return (.299 * (n >> 16 & 255) + .587 * (n >> 8 & 255) + .114 * (n & 255)) / 255; };
const NAVY = '#0c1730', GOLD = '#ffd479';
/* o: {t: 'event'|'place'|'unit'|'dot', g: symbol, c: colour, img: picture (units), n: count, on: selected}. The disc fills 28 of the 48 units of the picture. */
function svg(o) {
  const c = o.c || '#8fa3c4', on = o.on, ink = lum(c) > .62 ? '#0a1322' : '#fff', D = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="-4 -4 48 48">';
  const line = (col, w) => `<g transform="translate(11.6 11.6) scale(.7)" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${G[o.g] || G.alert}</g>`;
  if (o.t === 'dot') return `${D}<circle cx="20" cy="20" r="13" fill="${c}" stroke="#050b1a" stroke-opacity=".75" stroke-width="5"/></svg>`;
  // a wide soft edge in the map's own dark blue keeps the disc apart from whatever is under it, on satellite pictures too
  let s = `${D}<circle cx="20" cy="20" r="16" fill="#030817" fill-opacity=".32"/><circle cx="20" cy="20" r="14.9" fill="#030817" fill-opacity=".6"/>`;
  if (o.t === 'event') s += `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><circle cx="20" cy="20" r="12.9" fill="${c}"/><circle cx="20" cy="20" r="12.9" fill="url(#g)"/><circle cx="20" cy="20" r="13" fill="none" stroke="${on ? GOLD : '#fff'}" stroke-width="${on ? 2.6 : 1.9}"/>` + line(ink, 2.3);
  else if (o.t === 'unit' && o.img) s += `<defs><clipPath id="k"><circle cx="20" cy="20" r="11.8"/></clipPath></defs><circle cx="20" cy="20" r="12.9" fill="${NAVY}"/><image href="${o.img}" x="8.5" y="8.5" width="23" height="23" preserveAspectRatio="xMidYMid meet" clip-path="url(#k)"/><circle cx="20" cy="20" r="13" fill="none" stroke="${on ? GOLD : c}" stroke-width="2.4"/>`;
  else s += `<circle cx="20" cy="20" r="12.9" fill="${NAVY}"/><circle cx="20" cy="20" r="13" fill="none" stroke="${on ? GOLD : c}" stroke-width="2"/>` + line(on ? GOLD : lum(c) < .45 ? '#dbe6fb' : c, 2.2);
  if (o.n > 1) { const t = o.n > 99 ? '99+' : String(o.n), w = 9.5 + t.length * 6.6, x = 43 - w; s += `<rect x="${x}" y="-3" width="${w}" height="17" rx="8.5" fill="#fff" stroke="#030817" stroke-width="1.6"/><text x="${x + w / 2}" y="10" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="12.5" fill="#0a1322">${t}</text>`; }
  return s + '</svg>';
}
const key = o => ['pin', o.t, o.g || '', o.c || '', o.k || '', o.n > 99 ? 100 : o.n > 1 ? o.n : 1, o.on ? 1 : 0].join('_');
function icon(o) { const k = key(o); let i = cache.get(k); if (!i) cache.set(k, i = {id: k, url: uri(svg(o)), width: 96, height: 96, anchorY: 48}); return i; }
// the same picture for menus and panels, without the margin the count needs on the map
const url = o => uri(svg({...o, n: 1}).replace('viewBox="-4 -4 48 48"', 'viewBox="5 5 30 30"'));
// width of the disc on screen, by zoom: the same steps for every section
const step = z => z < 4 ? 0 : z < 6 ? 1 : z < 8 ? 2 : z < 10 ? 3 : 4;
const DISC = {event: [20, 21, 23, 25, 27], place: [0, 0, 14, 17, 20], unit: [0, 0, 0, 18, 24], dot: [4, 4.5, 5, 6, 7]};
const size = (t, z, on) => (DISC[t][step(z)] || DISC.dot[step(z)]) * (on ? 1.2 : 1) * 48 / 28;
const far = (t, z) => !DISC[t][step(z)];      // too far out for its disc: drawn as a dot
const px = (x, z) => { const k = 256 * 2 ** z, y = Math.sin(Math.max(-85, Math.min(85, x.lat)) * Math.PI / 180); return [(x.lng + 180) / 360 * k, (.5 - Math.log((1 + y) / (1 - y)) / (4 * Math.PI)) * k]; };
/* items that would overlap at this zoom share a pin, which stands exactly where its weightiest item is.
   Returns [{x: lead, all: [items], n, lat, lng}], lightest first so that the weightiest is drawn on top */
function stack(items, z, weight = () => 0, gap = DISC.event[step(z)] * 1.2) {
  const L = items.map(x => ({x, w: weight(x), p: px(x, z)})).sort((a, b) => b.w - a.w), grid = new Map(), out = [], cell = v => Math.floor(v / gap);
  for (const o of L) {
    const cx = cell(o.p[0]), cy = cell(o.p[1]); let best = null, bd = gap;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get((cx + i) + ':' + (cy + j)) || []) { const d = Math.hypot(s.p[0] - o.p[0], s.p[1] - o.p[1]); if (d < bd) { bd = d; best = s; } }
    if (best) best.all.push(o.x); else { const s = {x: o.x, all: [o.x], p: o.p}, k = cx + ':' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(s); out.push(s); }
  }
  return out.map(s => ({x: s.x, all: s.all, n: s.all.length, lat: s.x.lat, lng: s.x.lng})).reverse();
}
/* which places or units get their full disc at this zoom; the others are drawn as dots, so nothing is hidden */
function room(items, z, t, weight = () => 0) { return new Set(stack(items, z, weight, (DISC[t][step(z)] || 1) * .9).map(s => s.x)); }
root.Pins = {G, icon, url, size, far, step, stack, room};
})(typeof window !== 'undefined' ? window : module.exports);
