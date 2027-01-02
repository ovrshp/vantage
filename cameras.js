/* Public traffic cameras (World tab): a map layer, off by default, and the nearest camera on a live incident.
   app.js creates it once with PublicCams({...}). Positions: data/cameras.json (tools/build_cameras.py, weekly).
   The pictures come straight from the operator when a card is open; nothing is stored. Rules in docs/HANDOFF.md, "Public cameras". */
(function (root) {
'use strict';
// read = the browser may read when the picture was taken; elsewhere only the time stamped on the picture tells
const SRC = {
  TOR: {n: 'Toronto', by: 'City of Toronto', url: i => `https://opendata.toronto.ca/transportation/tmc/rescucameraimages/CameraImages/loc${i}.jpg`, clock: 'Toronto time', pace: 'about every 3 to 10 minutes', at: [-79.385, 43.66, 11], page: 'https://open.toronto.ca/dataset/traffic-cameras/',
    credit: 'Contains information licensed under the Open Government Licence – Toronto'},
  BC: {n: 'British Columbia', by: 'DriveBC', url: i => `https://www.drivebc.ca/images/${i}.jpg`, clock: 'Pacific time', pace: 'about every 5 to 20 minutes', at: [-122.95, 49.22, 10.6], page: 'https://www.drivebc.ca/cameras', one: i => 'https://www.drivebc.ca/cameras/' + i,
    credit: 'Contains information licensed under the Open Government Licence – British Columbia'},
  LON: {n: 'London', by: 'Transport for London', url: i => `https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/${i}.jpg`, read: true, clock: 'London time', pace: 'about every 5 minutes', at: [-.12, 51.508, 11], page: 'https://tfl.gov.uk/traffic/status/', link: 'London traffic updates',
    credit: 'Powered by TfL Open Data. Contains OS data © Crown copyright and database rights'},
  CAL: {n: 'California', by: 'Caltrans', url: i => { const [d, k] = i.split('/'); return `https://cwwp2.dot.ca.gov/data/${d}/cctv/image/${k}/${k}.jpg`; }, read: true, clock: 'Pacific time', pace: 'about every 2 to 5 minutes', at: [-122.3, 37.8, 10.6], page: 'https://cwwp2.dot.ca.gov/vm/iframemap.htm',
    credit: 'Camera pictures: Caltrans'},
};
const EVERY = 12e4, OLD = 36e5;
const km = (a, b) => { const r = Math.PI / 180, q = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(q)); };
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const inArea = (g, x, y) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).some(p => inRing(p[0], x, y) && !p.slice(1).some(h => inRing(h, x, y)));
const far = d => d < .095 ? 'less than 100 m' : d < 1 ? Math.round(d * 10) * 100 + ' m' : d < 10 ? d.toFixed(1) + ' km' : Math.round(d) + ' km';
// The cameras worth showing for an incident, nearest first. A town is not a place a camera can be near to.
function nearest(list, f) {
  const [lng, lat] = f.geometry.coordinates, w = f.where.precision;
  if (w === 'city') return [];
  const out = list.map(c => ({c, d: km(c, {lat, lng})}));
  return (w === 'area' && f.area ? out.filter(o => inArea(f.area, o.c.lng, o.c.lat)) : out.filter(o => o.d <= (w === 'area' ? 25 : 2))).sort((a, b) => a.d - b.d).slice(0, 3);
}

function PublicCams(A) {
  const {S, esc, escU, ago, ready, draw, zoom, changed} = A, C = {list: null, by: new Map(), at: null, failed: false, near: null, loading: null};
  const on = () => !!S.layers.cam && A.here();
  function load() {
    return C.loading = C.loading || fetch('data/cameras.json?' + Math.floor(Date.now() / 36e5)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => {
      C.at = j.at; C.list = [];
      for (const s of Object.keys(SRC)) for (const [id, n, lat, lng, v] of j.cams[s] || []) { const c = {k: s + id, s, id, n, lat, lng, v}; C.list.push(c); C.by.set(c.k, c); }
      C.failed = false; changed(); if (ready()) draw();
    }).catch(() => { C.loading = null; C.failed = true; changed(); });
  }

  /* ---------- map ---------- */
  const ICON = {};
  const icon = sel => ICON[sel] || (ICON[sel] = {id: 'cam' + sel, width: 72, height: 72, url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24"><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="#12254a" fill-opacity=".94" stroke="${sel ? '#f8dea0' : '#79d8ee'}" stroke-width="1.5"/><rect x="5" y="8.2" width="9.4" height="7.6" rx="1.8" fill="#fff"/><path d="m15.4 11.2 3.6-2.3v6.2l-3.6-2.3z" fill="#fff"/></svg>`)});
  const shown = () => { const q = S.q.toLowerCase(); return !C.list ? [] : q ? C.list.filter(c => (c.n + ' ' + SRC[c.s].n).toLowerCase().includes(q)) : C.list; };
  function layers(openKey, incident) {
    const out = [], z = zoom(), hit = openKey || (incident && C.near), D = on() ? shown() : [], pins = z >= 11.5;
    if (D.length && !pins) out.push(new deck.ScatterplotLayer({id: 'cam-dots', data: D, pickable: z >= 7, getPosition: c => [c.lng, c.lat], radiusUnits: 'pixels', getRadius: z < 5 ? 1.6 : z < 8 ? 2.4 : 3.6, getFillColor: [121, 216, 238, z < 5 ? 150 : 215], stroked: z >= 7, getLineColor: [10, 18, 38, 230], getLineWidth: 1, lineWidthUnits: 'pixels', updateTriggers: {getRadius: [z < 5, z < 8], getFillColor: z < 5}}));
    if (D.length && pins) out.push(new deck.IconLayer({id: 'cam-pins', data: D, pickable: true, sizeUnits: 'pixels', getPosition: c => [c.lng, c.lat], getIcon: () => icon(0), getSize: z < 12.5 ? 15 : z < 13.5 ? 20 : 25, updateTriggers: {getSize: [z < 12.5, z < 13.5]}}));
    // the camera whose picture is open, also when the layer is off
    if (hit && C.by.has(hit)) out.push(new deck.IconLayer({id: 'cam-open', data: [C.by.get(hit)], pickable: true, sizeUnits: 'pixels', getPosition: c => [c.lng, c.lat], getIcon: () => icon(1), getSize: 30}));
    return out;
  }
  const tip = c => ({n: c.n, kind: 'live', sub: `Public camera · ${SRC[c.s].by}`});

  /* ---------- the picture ---------- */
  const figure = (k, load = '') => `<figure class="campic" data-cam="${esc(k)}"><div class="camimg"><span>Loading the picture…</span></div><figcaption>${load}</figcaption></figure>`;
  function show(fig, src, text, old) {
    const box = fig.querySelector('.camimg'), cap = fig.querySelector('figcaption');
    if (src) { const c = C.by.get(fig.dataset.cam); src.alt = 'Traffic camera: ' + c.n; box.replaceChildren(src); } else { const s = document.createElement('span'); s.textContent = 'No picture from this camera right now.'; box.replaceChildren(s); }
    cap.textContent = text; cap.classList.toggle('old', !!old);
  }
  async function fill(fig) {
    const k = fig.dataset.cam, c = C.by.get(k), s = SRC[c.s], turn = fig._turn = (fig._turn || 0) + 1, u = s.url(c.id) + '?t=' + Math.floor(Date.now() / 6e4), img = new Image();
    fig._at = Date.now(); img.referrerPolicy = 'no-referrer';
    try {
      let taken = null, src = u;
      if (s.read) {
        const r = await fetch(u, {referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(2e4)}); if (!r.ok) throw new Error(r.status);
        taken = Date.parse(r.headers.get('last-modified')); src = URL.createObjectURL(await r.blob());
      }
      img.src = src;
      await Promise.race([img.decode(), new Promise((_, no) => setTimeout(no, 3e4))]);
      if (s.read) URL.revokeObjectURL(src);
      if (turn !== fig._turn || !fig.isConnected) return;
      const old = taken && Date.now() - taken > OLD;
      show(fig, img, taken ? `${old ? 'Old picture: taken' : 'Taken'} ${ago(new Date(taken).toISOString())}. New ${s.pace}.` : `The time is stamped on the picture, ${s.clock}. New ${s.pace}.`, old);
    } catch (_) { if (turn === fig._turn && fig.isConnected) show(fig, null, 'The operator may have paused it, or it is out of service. Trying again every 2 minutes.'); }
  }
  const figs = () => document.querySelectorAll('#detail.open .campic[data-cam]');
  setInterval(() => { if (!document.hidden) figs().forEach(f => { if (Date.now() - (f._at || 0) >= EVERY - 2e3) fill(f); }); }, 1e4);

  /* ---------- cards ---------- */
  function detail(c) {
    const s = SRC[c.s]; setTimeout(() => figs().forEach(f => { if (!f._at) fill(f); }));
    return {tag: 'Public camera', col: '#79d8ee', hero: `<div class="dhero"><img class="dsym" src="${icon(0).url}" alt=""><div><div class="dmon">${esc(c.n)}</div><div class="dwk">${esc(s.n)}${c.v ? ' · facing ' + esc(c.v) : ''}</div></div></div>`, body: '',
      bars: figure(c.k) + A.rel('high', `Official traffic camera, run by ${s.by}. A still picture, not video.`) + A.cta((s.one || (() => s.page))(c.id), s.one ? 'This camera at ' + s.by : s.link || 'Cameras of ' + s.by, s.page.split('/')[2].replace('www.', '')) + `<div class="srcl">${esc(s.credit)}</div>`};
  }
  // a slot in an incident's card, filled once the positions are here
  function slot(f) {
    C.near = null; if (f.where.precision === 'city') return '';
    load().then(() => setTimeout(() => near(f)));
    return `<div id="camNear" data-for="${esc(f.properties.id)}"></div>`;
  }
  function near(f) {
    const el = document.getElementById('camNear'); if (!el || el.dataset.for !== f.properties.id || !C.list) return;
    const L = nearest(C.list, f); if (!L.length) return;
    const area = f.where.precision === 'area', dist = o => area ? (f.area ? 'in the alert area' : far(o.d) + ' from the pin') : far(o.d) + ' away';
    const pick = i => {
      const o = L[i]; C.near = o.c.k;
      el.innerHTML = `<div class="dsec">${area ? 'Camera in this area' : 'Nearest public camera'}</div>${figure(o.c.k)}
        ${L.length > 1 ? `<div class="camalt" role="group" aria-label="Cameras nearby">${L.map((p, j) => `<button type="button" aria-pressed="${i === j}"><b>${esc(p.c.n)}</b><small>${dist(p)}</small></button>`).join('')}</div>` : `<div class="camone"><b>${esc(o.c.n)}</b> · ${dist(o)}</div>`}
        <p class="camlimit">It looks at the road and may not show the incident.</p><div class="srcl">${esc(SRC[o.c.s].credit)}</div>`;
      el.querySelectorAll('.camalt button').forEach((b, j) => b.onclick = () => { if (j !== i) pick(j); });
      fill(el.querySelector('.campic')); if (ready()) draw();
    };
    pick(0);
  }
  function section() {
    const n = C.list ? shown().length : '';
    return A.section('wcam', 'Public cameras', A.row('cam', 'Show public cameras', `<img class="pinsw" src="${icon(0).url}" alt="">`, S.layers.cam ? C.failed ? 'no answer' : n ? n.toLocaleString() : '' : '', 'Traffic cameras that cities and road agencies publish. Click one for its latest picture')
      + (S.layers.cam ? `<div class="camgo">${Object.entries(SRC).map(([k, s]) => `<button type="button" data-camgo="${k}">${s.n}</button>`).join('')}</div>
        <div class="lnote">Still pictures, a few minutes old, straight from the operator. North Star stores none. ${Object.values(SRC).map(s => `<a href="${escU(s.page)}" target="_blank" rel="noopener noreferrer">${esc(s.by)}</a>`).join(', ')}. ${Object.values(SRC).map(s => esc(s.credit)).join('. ')}.</div>` : ''));
  }
  return {load, layers, tip, detail, slot, section, toggle() { if (S.layers.cam) load(); changed(); if (ready()) draw(); }, go: k => SRC[k] && SRC[k].at, get near() { return C.near; }, get list() { return C.list; }};
}
root.PublicCams = PublicCams;
if (typeof module === 'object') module.exports = {nearest, far};
})(typeof window === 'object' ? window : globalThis);
