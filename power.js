/* The Power lens (World tab): who leaders are tied to, on a map, as a web around one body, and as a chain between two people.
   app.js creates it once with PowerLens({...}), calls sync() when the lens or the tab changes and layers() while drawing the map.
   Data: data/power.json, kept by hand and checked by tools/check_power.py. The rules for what goes in are in docs/HANDOFF.md. */
(function (root) {
'use strict';
const KIND = {   // strongest first; w is the line's width
  own: {n: 'Money or ownership', w: 5}, run: {n: 'Runs it', w: 3.2}, biz: {n: 'Business deal', w: 2.4}, job: {n: 'Job', w: 2.4}, sit: {n: 'Seat or friendship', w: 1.6}, att: {n: 'Only attended', w: 2.4}};
const RANK = Object.keys(KIND), GROUP = {gov: 'Governments and public bodies', civ: 'Forums, media and research', fin: 'Funds and finance', co: 'Companies'};
const RELS = {high: ['High', '#6fe0a0'], good: ['Good', '#b5e36a'], mixed: ['Mixed', '#ffc94d']};
const LIMIT = '<p class="pwlimit">A tie is a documented link, not proof of influence.</p>';
const LIVE = '#79d8ee', PAST = '#8ea3c7', VIA = '#c3aeff', MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
root.PowerLens = function (A) {
  const {$, S, esc, escU, on} = A, box = $('#power'), P = {view: 'map', who: 'carney', hub: 'wef', a: 'carney', b: 'merz', card: null, ci: 0, labels: []};
  try { const s = JSON.parse(localStorage.getItem('northstar.power') || '{}'); for (const k of ['view', 'who', 'hub', 'a', 'b']) if (typeof s[k] === 'string') P[k] = s[k]; } catch (_) {}
  const save = () => { if (!A.wall()) try { localStorage.setItem('northstar.power', JSON.stringify({view: P.view, who: P.who, hub: P.hub, a: P.a, b: P.b})); } catch (_) {} };

  // the room a view may use. Command view keeps its own panel on the left and its bars at the bottom
  const room = () => { const W = innerWidth, H = innerHeight; if (!A.wall()) return {W, H, l: 0}; const s = $('#cmdSide').getBoundingClientRect(), b = $('#base').getBoundingClientRect(); return {W, H, l: Math.round(s.right), t: Math.round(s.top), b: Math.round(b.top || H - 180)}; };

  /* ---------- data ---------- */
  let D = null, loading = null, geo = null;
  const by = new Map(), adj = new Map();
  function load() {
    loading = loading || Promise.all(['data/power.json', 'data/geo-countries.json'].map(u => fetch(u + '?' + Math.floor(Date.now() / 36e5)).then(r => { if (!r.ok) throw new Error(u); return r.json(); }))).then(([d, g]) => {
      D = d; geo = g; by.clear(); adj.clear(); for (const n of d.nodes) { by.set(n.id, n); adj.set(n.id, []); }
      d.ties.forEach((t, i) => { t.i = i; adj.get(t.a).push(t); adj.get(t.b).push(t); });
      for (const k of ['who', 'hub', 'a', 'b']) if (!by.has(P[k])) P[k] = {who: 'carney', hub: 'wef', a: 'carney', b: 'merz'}[k];
      sync();
    }).catch(() => { loading = null; box.innerHTML = '<div class="pwleft"><h1>Could not load the ties</h1><p class="pwnote">Check the connection, then press Power again.</p></div>'; });
  }
  const other = (t, id) => by.get(t.a === id ? t.b : t.a), live = t => t.to === null, last = n => n.n.split(' ').pop();
  const strength = t => (t.k === 'att' ? 20 : live(t) ? 0 : 10) + RANK.indexOf(t.k);
  // one entry per neighbour, holding every tie to it, strongest first
  function around(id) {
    const m = new Map();
    for (const t of adj.get(id)) { const o = other(t, id); if (!m.has(o.id)) m.set(o.id, {o, ts: []}); m.get(o.id).ts.push(t); }
    const out = [...m.values()]; for (const e of out) { e.ts.sort((a, b) => strength(a) - strength(b)); e.t = e.ts[0]; }
    return out.sort((a, b) => strength(a.t) - strength(b.t));
  }

  /* ---------- small parts ---------- */
  const when = d => { const [y, m, x] = d.split('-'); return (x ? +x + ' ' : '') + (m ? MON[m - 1] + ' ' : '') + y; };
  function span(t) {
    if (t.k === 'att') return t.from === t.to ? t.from : `${t.from.slice(0, 4)} to ${t.to.slice(0, 4)}`;
    if (live(t)) return t.from ? 'Since ' + when(t.from) : 'Current. Start date not on record here';
    if (t.to === '?') return t.from ? `From ${when(t.from)}. No end date on record` : 'Dates not on record';
    return t.from ? (t.from === t.to ? when(t.from) : `${when(t.from)} to ${when(t.to)}`) : 'Until ' + when(t.to);
  }
  const rt = (r, long) => `<span class="rt" style="--rc:${RELS[r][1]}">${RELS[r][0]}${long ? ' reliability' : ''}</span>`;
  const stroke = (t, via) => t.k === 'att' ? [PAST, 2.6, '0.1 7'] : !live(t) ? [PAST, Math.min(2.6, KIND[t.k].w), '7 6'] : [via ? VIA : LIVE, via ? 2.3 : KIND[t.k].w, ''];
  const css = ([c, w, d]) => `stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ''}`;
  const ln = t => `<svg class="ln" viewBox="0 0 30 12" aria-hidden="true"><path d="M2 6H28" ${css(stroke(t))}/></svg>`;
  const flag = n => n.c ? `<img src="flags/${n.c.toLowerCase()}.svg" alt="">` : '';
  const row = (o, ts, extra) => `<button class="pwrow${live(ts[0]) ? '' : ' off'}" data-ties="${ts.map(t => t.i).join()}">${ln(ts[0])}<span><b>${esc(o.n)}</b><small>${esc(ts[0].l)}${ts.length > 1 ? ` <i>+${ts.length - 1} more</i>` : ''}</small></span>${extra || rt(ts[0].rel)}</button>`;
  const srcs = keys => keys.map(k => D.sources[k]).map(s => `<a href="${escU(s.u)}" target="_blank" rel="noopener noreferrer">${esc(s.n)}</a>`).join('');
  const docs = id => D.docs.map((d, i) => d.ids.includes(id) ? `<button class="pwrow doc" data-doc="${i}"><svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/></svg><span><b>${esc(d.t)}</b><small>${esc(d.kind)}, ${esc(when(d.d))}</small></span>${rt(d.rel)}</button>` : '').join('');
  const sect = (h, body) => body ? `<h3>${h}</h3>${body}` : '';
  function picker(key, list) {
    const cur = P[key], g = {};
    for (const n of list) (g[n.lead ? 'G7 leaders' : n.t === 'p' ? 'People' : GROUP[n.g]] = g[n.lead ? 'G7 leaders' : n.t === 'p' ? 'People' : GROUP[n.g]] || []).push(n);
    const order = ['G7 leaders', ...Object.values(GROUP), 'People'];
    return `<select data-pick="${key}" aria-label="${{who: 'Person', hub: 'Person or body', a: 'First person', b: 'Second person'}[key]}">${order.filter(k => g[k]).map(k => `<optgroup label="${k}">${g[k].sort((a, b) => k === 'G7 leaders' ? 0 : a.n.localeCompare(b.n)).map(n => `<option value="${n.id}"${n.id === cur ? ' selected' : ''}>${esc(n.n)}</option>`).join('')}</optgroup>`).join('')}</select>`;
  }

  /* ---------- the page ---------- */
  function sync() {
    const act = on();
    box.hidden = !act;
    if (!act) { if (P.mapOn) mapMode(false); return; }
    if (!D) { load(); return; }
    render();
  }
  function render() {
    document.body.dataset.pw = P.view; save();
    const body = {map: mapView, web: webView, two: twoView}[P.view]();
    box.innerHTML = `${body}<div class="seg pwviews" role="group" aria-label="View">${[['map', 'Map'], ['web', 'Web'], ['two', 'Connect two']].map(([k, l]) => `<button data-pwv="${k}" class="${P.view === k ? 'on' : ''}" aria-pressed="${P.view === k}">${l}</button>`).join('')}</div>${bar()}<aside id="pwCard" ${P.card ? '' : 'hidden'}>${P.card || ''}</aside>`;
    if (P.view === 'two' && $('#pwTime')) timeline();
    if (A.wall()) whole();
    mapMode(P.view === 'map'); A.draw();
    if (P.view === 'map') { place(); if (P.fit !== P.who && !A.wall()) { P.fit = P.who; fit(); } }
  }
  // nobody scrolls a wall screen: only the rows that fit, and how many more there are
  function whole() {
    const el = box.querySelector('.pwscroll'); if (!el) return; const low = el.getBoundingClientRect().bottom;
    const rows = [...el.querySelectorAll('.pwrow')], n = rows.findIndex(r => r.getBoundingClientRect().bottom > low + 1); if (n < 0) return;
    const cut = Math.max(0, n - 1); rows.slice(cut).forEach(r => { r.hidden = true; });
    let any = false; for (const e of [...el.children].reverse()) { if (e.tagName === 'H3') { e.hidden = !any; any = false; } else if (!e.hidden) any = true; }
    el.insertAdjacentHTML('beforeend', `<p class="pwmore">and ${rows.length - cut} more</p>`);
  }
  function bar() {
    const c = D.changes[P.ci % D.changes.length], key = [[{k: 'own', to: null}, 'Money or ownership'], [{k: 'run', to: null}, 'Runs it'], [{k: 'sit', to: null}, 'Seat or friendship'], [{k: 'job', to: ''}, 'Ended'], [{k: 'att', to: ''}, 'Only attended']];
    return `<div id="pwBar"><div class="pwch"><div class="pwt"><b>What changed</b><time>${esc(when(c.d))}</time>${rt(c.rel, 1)}<span class="pws">${srcs([c.s])}</span></div><button data-change="${c.ids[0]}">${esc(c.t)}</button></div>
      <button class="iconbtn" data-step="-1" aria-label="Newer change"><svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></button><button class="iconbtn" data-step="1" aria-label="Older change"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></button>
      <div class="pwkey">${key.map(([t, l]) => `<span>${ln(t)}${l}</span>`).join('')}${P.view === 'map' ? `<span><svg class="ln" viewBox="0 0 30 12"><path d="M2 6H28" stroke="${VIA}" stroke-width="2.4"/></svg>One step further</span>` : ''}</div></div>`;
  }
  function openTies(list) {
    const seen = new Set();
    P.card = `<button class="iconbtn pwx" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>${list.map(i => D.ties[i]).map(t => { const a = by.get(t.a), b = by.get(t.b); [a, b].forEach(n => seen.add(n)); return `<section><div class="pwk">${ln(t)}${t.k === 'job' || !live(t) || t.k === 'att' ? '' : 'Now. '}${t.k === 'att' ? 'Only attended' : live(t) ? KIND[t.k].n : KIND[t.k].n + (t.to === '?' ? ', may have ended' : ', ended')}</div><h2>${esc(a.n)} <i>and</i> ${esc(b.n)}</h2><p>${esc(t.l)}</p><p class="pwd">${esc(span(t))}</p><div class="pwsrc">${rt(t.rel, 1)}${srcs(t.s)}</div></section>`; }).join('')}
      <div class="pwopen">${[...seen].filter(n => !n.place && !(P.view === 'web' && n.id === P.hub)).slice(0, 4).map(n => `<button data-hub="${n.id}">See ${esc(n.n)}'s web</button>`).join('')}</div>
      <p class="pwlim">A tie is a documented link. It does not show that anyone influenced a decision. Checked ${esc(when(D.checked))}.</p>`;
    showCard();
  }
  function openDoc(i) {
    const d = D.docs[i];
    P.card = `<button class="iconbtn pwx" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button><section><div class="pwk">${esc(d.kind)}</div><h2>${esc(d.t)}</h2><p>${esc(d.x)}</p><p class="pwd">${esc(when(d.d))}</p><div class="pwsrc">${rt(d.rel, 1)}${srcs(d.s)}</div></section><p class="pwlim">Documents never count as a tie, and are not used when connecting two people.</p>`;
    showCard();
  }
  function showCard() { const c = $('#pwCard'); c.innerHTML = P.card || ''; c.hidden = !P.card; c.scrollTop = 0; if (P.card && P.view === 'map' && P.spots && P.spots[0].x > innerWidth - 440) fit(); }
  const closeCard = () => { if (!P.card) return false; P.card = null; showCard(); return true; };

  /* ---------- map ---------- */
  function mapView() {
    const me = by.get(P.who), near = around(P.who), steps = further(near);
    const has = new Set([...near.map(e => e.o), ...steps.map(e => e.o)].map(n => n.c).filter(c => c && c !== me.c));
    const now = near.filter(e => live(e.t) && e.t.k !== 'att'), att = near.filter(e => e.t.k === 'att'), old = near.filter(e => !now.includes(e) && !att.includes(e));
    const leads = D.nodes.filter(n => n.lead), rows = l => l.map(e => row(e.o, e.ts)).join('');
    P.near = near; P.steps = steps;
    P.fill = {near: new Set([me.c, ...near.map(e => e.o.c)].filter(Boolean)), far: new Set(steps.map(e => e.o.c).filter(Boolean))}; for (const c of P.fill.near) P.fill.far.delete(c);
    return `<svg class="pwsvg" id="pwLines"></svg><div id="pwLabels"></div><div class="pwleft"><div class="pwlead" role="group" aria-label="G7 leaders">${leads.map(n => `<button data-who="${n.id}" class="${n.id === P.who ? 'on' : ''}" title="${esc(n.n)}" aria-label="${esc(n.n)}" aria-pressed="${n.id === P.who}">${flag(n)}</button>`).join('')}</div>
      <div class="pwkick">${esc(me.r)}${me.since ? ' since ' + esc(when(me.since)) : ''}</div><h1>${esc(me.n)}</h1>
      <div class="pwfig"><div><b>${now.length}</b><span>${now.length === 1 ? 'live tie' : 'live ties'}</span></div><div><b>${old.length}</b><span>ended</span></div><div><b>${has.size}</b><span>${has.size === 1 ? 'country' : 'countries'} reached</span></div></div>
      <div class="pwscroll">${sect('Now', rows(now))}${sect('Ended, or end not on record', rows(old))}${sect('Only attended', rows(att))}${sect('Documents', docs(me.id))}</div>${LIMIT}</div>`;
  }
  // from a live tie with a body, follow its own money and business ties, twice at most
  function further(near) {
    const out = [], seen = new Set([P.who, ...near.map(e => e.o.id)]); let edge = near.filter(e => e.o.t === 'b' && e.ts.some(t => live(t) && ['own', 'run', 'biz'].includes(t.k))).map(e => e.o);
    for (let d = 0; d < 2; d++) { const next = []; for (const n of edge) for (const e of around(n.id)) if (!seen.has(e.o.id) && e.o.t === 'b' && live(e.t) && ['own', 'biz'].includes(e.t.k)) { seen.add(e.o.id); out.push({...e, from: n}); next.push(e.o); } edge = next; }
    return out;
  }
  // people and bodies in one city share a dot and a label
  function place() {
    const me = by.get(P.who), spots = new Map(), key = n => n.at;
    const add = (n, ts, via, from) => { if (!n.ll) return; const k = key(n); if (!spots.has(k)) spots.set(k, {ll: n.ll, at: n.at, ns: [], ts: [], via, from: from && from.ll ? key(from) : key(me)}); const s = spots.get(k); s.ns.push(n); s.ts.push(...ts); if (!via) s.via = false; };
    spots.set(key(me), {ll: me.ll, at: me.at, ns: [], ts: [], me: true, from: null});
    for (const e of P.near) add(e.o, e.ts, false); for (const e of P.steps) add(e.o, e.ts, true, e.from);
    P.spots = [...spots.values()]; P.key = spots;
    const wrap = $('#pwLabels');
    wrap.innerHTML = P.spots.map((s, i) => { s.ts.sort((a, b) => strength(a) - strength(b));
      const names = s.ns.map(n => n.n), list = names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
      return `<button class="pwl${s.me ? ' me' : s.via ? ' via' : ''}" data-ties="${s.ts.map(t => t.i).join()}" data-s="${i}"${s.me && !s.ts.length ? ' tabindex="-1"' : ''}>${s.me ? esc(me.n) : esc(list)}<small>${esc(s.ns.length === 1 && s.ns[0].place ? s.ns[0].r : s.at)}${s.me && names.length ? ', also ' + esc(list) : ''}</small></button>`; }).join('');
    P.spots.forEach((s, i) => { s.el = wrap.children[i]; s.w = s.el.offsetWidth; s.h = s.el.offsetHeight; s.off = null; });
    settle();
  }
  function settle() {
    if (P.view !== 'map' || !P.spots || !on()) return;
    const gl = A.map(), put = [], {W, H, l, t, b: low} = room(), L = l ? l + 12 : 420, R = l ? 30 : 92, T = l ? t + 10 : 138, B = l ? low - 10 : H - 140; if (!gl) return;
    for (const s of P.spots) { const q = gl.project(s.ll); s.x = q.x; s.y = q.y; put.push({x: s.x, y: s.y, w: 14, h: 14}); }
    const hit = (x, y, s) => { let n = 0; for (const o of put) { const dx = (o.w + s.w) / 2 + 5 - Math.abs(o.x - x), dy = (o.h + s.h) / 2 + 4 - Math.abs(o.y - y); if (dx > 0 && dy > 0) n += dx * dy; } if (x - s.w / 2 < L) n += (L - x + s.w / 2) * 40; if (x + s.w / 2 > W - R) n += (x + s.w / 2 - W + R) * 40; if (y - s.h / 2 < T) n += (T - y + s.h / 2) * 40; if (y + s.h / 2 > B) n += (y + s.h / 2 - B) * 40; return n; };
    for (const s of [...P.spots].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || a.via - b.via)) {
      const g = 13, X = s.w / 2 + g, Y = s.h / 2 + g; let best = null;
      for (const m of [1, 1.7, 2.8, 4.2]) { for (const [dx, dy] of [[0, -Y], [X, 0], [-X, 0], [0, Y], [X, -Y], [-X, -Y], [X, Y], [-X, Y]]) { const x = s.x + (dx ? Math.sign(dx) * (Math.abs(dx) + (m - 1) * 26) : 0), y = s.y + (dy ? Math.sign(dy) * (Math.abs(dy) + (m - 1) * 26) : 0), v = hit(x, y, s) + m; if (!best || v < best[0]) best = [v, x - s.x, y - s.y, m]; } if (best[0] <= m) break; }
      s.off = best; put.push({x: s.x + best[1], y: s.y + best[2], w: s.w, h: s.h});
    }
    paint();
  }
  function paint() {
    const gl = A.map(), svg = $('#pwLines'); if (P.view !== 'map' || !svg || !P.spots || !gl || (gl.isMoving() && document.body.classList.contains('cut'))) return;   // hidden while Command view flies
    let h = '', dots = '';
    for (const s of P.spots) { const q = gl.project(s.ll); s.x = q.x; s.y = q.y; }
    const arc = (a, b, st) => { const d = Math.hypot(b.x - a.x, b.y - a.y); return `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${((a.x + b.x) / 2).toFixed(1)} ${((a.y + b.y) / 2 - d * .2).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}" ${css(st)}/>`; };
    for (const s of [...P.spots].reverse()) {
      if (!s.me) h += arc(P.key.get(s.from) || P.spots[0], s, stroke(s.ts[0], s.via));
      if (s.off) { s.el.style.transform = `translate(${Math.round(s.x + s.off[1] - s.w / 2)}px,${Math.round(s.y + s.off[2] - s.h / 2)}px)`; if (s.off[3] > 1) dots += `<path d="M${s.x} ${s.y}L${s.x + s.off[1]} ${s.y + s.off[2]}" stroke="rgba(214,230,255,.4)" stroke-width="1"/>`; }
      const c = s.me ? '#fff' : s.via ? VIA : live(s.ts[0]) && s.ts[0].k !== 'att' ? LIVE : '#a9bbd9';
      dots += `<circle cx="${s.x}" cy="${s.y}" r="${s.me ? 8 : 5.5}" fill="${c}" stroke="#030817" stroke-width="2"/>${s.me ? `<circle cx="${s.x}" cy="${s.y}" r="14" stroke="#e9c46f" stroke-width="2.4"/>` : ''}`;
    }
    svg.innerHTML = h + dots;
  }
  function fit() {
    const gl = A.map(); if (!gl) return; const pts = P.spots.map(s => s.ll); if (!pts.length) return;
    const x = pts.map(p => p[0]), y = pts.map(p => p[1]);
    gl.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], {padding: {left: Math.min(520, innerWidth * .4), right: P.card ? 460 : 190, top: 190, bottom: 200}, maxZoom: 4, duration: 0});
  }
  // the map may repeat sideways here, so a leader near the edge of the world still fits beside the text
  function mapMode(m) {
    const gl = A.map(); if (!gl || !!m === !!P.mapOn) return; P.mapOn = m;
    if (A.wall()) { gl[m ? 'on' : 'off']('move', paint); gl[m ? 'on' : 'off']('moveend', settle); return; }   // Command view sets the edges of the map itself
    if (m) { P.bounds = gl.getMaxBounds(); gl.setMaxBounds(null); gl.setRenderWorldCopies(true); gl.on('move', paint); gl.on('moveend', settle); P.fit = null; }
    else { gl.off('move', paint); gl.off('moveend', settle); gl.setRenderWorldCopies(false); gl.setMaxBounds(P.bounds); }
  }
  function layers() {
    if (P.view !== 'map' || !P.fill || !geo) return [];
    const mk = (set, c, a) => [...set].filter(k => geo[k]).map(k => ({type: 'Feature', properties: {c, a}, geometry: {type: 'MultiPolygon', coordinates: geo[k].p}}));
    return [new deck.GeoJsonLayer({id: 'power-fill', data: {type: 'FeatureCollection', features: [...mk(P.fill.near, [121, 216, 238], 44), ...mk(P.fill.far, [195, 174, 255], 60)]}, getFillColor: f => [...f.properties.c, f.properties.a], getLineColor: f => [...f.properties.c, 150], getLineWidth: 1, lineWidthUnits: 'pixels', updateTriggers: {getFillColor: P.who, getLineColor: P.who}})];
  }

  /* ---------- web ---------- */
  function webView() {
    const hub = by.get(P.hub), all = around(P.hub), firm = all.filter(e => e.t.k !== 'att'), drawn = all.length <= 16 ? all : firm, listed = all.filter(e => !drawn.includes(e));
    const {W, H, l, t: ty, b: low} = room(), left = l ? l + 10 : 392, X = left + (W - left) / 2 - 10, top = l ? ty + 20 : 146, bot = l ? low - 26 : H - 146, Y = (top + bot) / 2;
    // whole groups go to the emptier side, so names of one kind stay together
    const gs = Object.keys(GROUP).map(g => [g, drawn.filter(e => e.o.g === g)]).filter(g => g[1].length).sort((a, b) => b[1].length - a[1].length), side = [[], []], n = [0, 0];
    for (const g of gs) { const s = n[0] <= n[1] ? 0 : 1; side[s].push(g); n[s] += g[1].length + 1.4; }
    let svg = '', names = '';
    const R = Math.min(84, H * .1), D0 = Math.max(130, Math.min(190, W * .115));
    side.forEach((list, s) => {
      const d = s ? 1 : -1, step = Math.min(46, (bot - top) / Math.max(1, n[s])), x = X + d * D0; let y = Y - n[s] * step / 2 + step * .5;
      for (const [g, es] of list) {
        names += `<div class="pwg ${s ? '' : 'l'}" style="${s ? `left:${x + 12}px` : `right:${W - x + 12}px`};top:${y}px">${GROUP[g]}</div>`; y += step;
        for (const e of es) { const st = stroke(e.t);
          svg += `<path d="M${X + d * R * .8} ${Y + (y - Y) * .16}C${X + d * D0 * .85} ${Y + (y - Y) * .4} ${x - d * D0 * .45} ${y} ${x} ${y}" ${css(st)} stroke-opacity="${live(e.t) && e.t.k === 'sit' ? .7 : 1}"/><circle cx="${x}" cy="${y}" r="4.5" fill="${live(e.t) ? e.t.k === 'run' || e.t.k === 'own' ? '#fff' : LIVE : PAST}"/>`;
          const sub = hub.t === 'b' && e.o.t === 'p' ? e.o.r : e.t.l;
          names += `<button class="pwn ${s ? '' : 'l'}${live(e.t) ? '' : ' off'}" style="${s ? `left:${x + 6}px;max-width:${W - x - 24}px` : `right:${W - x + 6}px;max-width:${x - left - 4}px`};top:${y}px;height:${Math.max(18, Math.min(30, step))}px" data-ties="${e.ts.map(t => t.i).join()}" title="${esc(e.o.n)}: ${esc(e.t.l)}"><b>${esc(e.o.n)}</b><span>${esc(sub)}</span></button>`; y += step; }
        y += step * .4;
      }
    });
    // bodies that two or more of these people also share
    const common = new Map(); if (hub.t === 'b') for (const e of firm) if (e.o.t === 'p') for (const f of around(e.o.id)) if (f.o.id !== P.hub && f.o.t === 'b' && f.t.k !== 'att') common.set(f.o.id, [...(common.get(f.o.id) || []), e.o]);
    const shared = [...common].filter(([, p]) => p.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([id, p]) => `<button class="pwrow go" data-hub="${id}"><span><b>${esc(by.get(id).n)}</b><small>${esc(p.slice(0, 3).map(x => x.n).join(', '))}${p.length > 3 ? ` +${p.length - 3}` : ''}</small></span></button>`).join('');
    const cnt = firm.filter(e => live(e.t)).length;
    return `<svg class="pwsvg">${svg}</svg>${names}<div class="pwhub" style="left:${X}px;top:${Y}px;width:${R * 2}px;height:${R * 2}px"><div><b${hub.n.length > 22 ? ' class="s"' : ''}>${esc(hub.n)}</b><small>${cnt} live ${cnt === 1 ? 'tie' : 'ties'}</small></div></div>
      <div class="pwleft"><label class="pwpick">${picker('hub', D.nodes.filter(n => !n.place))}</label><div class="pwkick">${esc(hub.r)}${hub.at && hub.t === 'b' ? ', ' + esc(hub.at) : ''}</div><h1 class="m">${esc(hub.q || hub.n)}</h1>
      <div class="pwscroll">${hub.note ? `<p class="pwnote">${esc(hub.note)}${hub.ns ? ` <span class="pws">${srcs([hub.ns])}</span>` : ''}</p>` : ''}${hub.pay ? `<h3>Who pays for it</h3><div class="pwpay"><i style="width:${hub.pay.p}%"></i></div><p class="pwnote">${esc(hub.pay.t)} <span class="pws">${srcs([hub.pay.s])}</span></p>` : ''}${sect('These people also share', shared)}${sect('Only attended', listed.map(e => row(e.o, e.ts)).join(''))}${sect('Documents', docs(hub.id))}</div>${LIMIT}</div>`;
  }

  /* ---------- connect two ---------- */
  // the shortest chain of real ties; attending the same event never counts, and stronger, live ties win between equals
  function chain(a, b) {
    const best = new Map([[a, {c: 0, path: []}]]), open = new Set([a]);
    while (open.size) {
      let u = null; for (const x of open) if (u === null || best.get(x).c < best.get(u).c) u = x; open.delete(u); if (u === b) return best.get(u).path;
      const cur = best.get(u);
      for (const e of around(u)) { const t = e.ts.filter(t => t.k !== 'att').sort((x, y) => cost(x) - cost(y))[0]; if (!t || e.o.place) continue; const c = cur.c + cost(t); if (!best.has(e.o.id) || c < best.get(e.o.id).c) { best.set(e.o.id, {c, path: [...cur.path, {t, from: u, to: e.o.id}]}); open.add(e.o.id); } }
    }
    return null;
  }
  const cost = t => 100 + (live(t) ? 0 : 6) + (t.to === '?' ? 4 : 0) + {high: 0, good: 4, mixed: 30}[t.rel] + RANK.indexOf(t.k) * 2;
  const num = (d, end) => { const [y, m] = d.split('-').map(Number); return m ? y + (m - (end ? 0 : 1)) / 12 : y + (end ? 1 : 0); };
  function overlap(ts) {
    if (ts.every(live)) return ['Yes', 'all of them are live today', null];
    if (ts.some(t => t.to === '?' || (!t.from && !live(t)))) return ['Not known', 'an end date is not on record', null];
    const ends = ts.filter(t => t.to).sort((x, y) => num(x.to, 1) - num(y.to, 1))[0], st = ts.filter(t => t.from).sort((x, y) => num(y.from) - num(x.from))[0];
    if (st && num(st.from) >= num(ends.to, 1)) return ['No', 'they were never all live at once', null];
    if (ts.some(t => !t.from)) return ['Not known', 'a start date is not on record', null];
    return ['Yes', `from ${when(st.from.slice(0, 7))} to ${when(ends.to.slice(0, 7))}`, [num(st.from), num(ends.to, 1)]];
  }
  function twoView() {
    const a = by.get(P.a), b = by.get(P.b), people = D.nodes.filter(n => n.t === 'p'), {W, H, l: x0, t: ty} = room();
    const head = `<div class="pwtwo"><label class="pwpick big">${flag(a)}${picker('a', people)}</label><span>and</span><label class="pwpick big">${flag(b)}${picker('b', people)}</label></div>`;
    if (a === b) return head + '<div class="pwnone"><h2>Pick two different people</h2></div>';
    const path = chain(P.a, P.b), ev = around(P.a).filter(e => e.ts.some(t => t.k === 'att') && adj.get(P.b).some(t => t.k === 'att' && other(t, P.b) === e.o)).map(e => e.o.n);
    const foot = `<p class="pwfoot">${ev.length ? `Left out: both have attended ${esc(ev.join(' and '))}. ` : ''}Shared events never count as a link. A chain is not proof that anyone influenced a decision, or that the two know each other.</p>`;
    if (!path || path.length > 6) return head + `<div class="pwnone"><h2>No chain found between them</h2><p>Nothing in this set links ${esc(a.n)} and ${esc(b.n)}. The set covers ${D.ties.length} checked ties, so a link may exist that is not in it.</p></div>` + foot;
    const n = path.length, ts = path.map(p => p.t), nodes = [a, ...path.map(p => by.get(p.to))], m = 100, gap = (W - x0 - 2 * m) / n, xs = nodes.map((_, i) => x0 + m + gap * i), low = H < 820, r = Math.min(low ? 44 : 56, gap * .22), R = Math.min(low ? 48 : 64, gap * .26), y = x0 ? ty + R + (low ? 6 : Math.round(H * .045)) : low ? 146 + R : Math.min(330, H * .29), drop = low ? 12 : 26;
    const ended = ts.filter(t => !live(t)).length, ov = overlap(ts);
    const weak = n > 2 || ov[0] !== 'Yes' || ts.some(t => t.rel === 'mixed') ? 'Weak' : ended ? 'Moderate' : 'Strong', col = {Weak: '#ffc94d', Moderate: '#b5e36a', Strong: '#6fe0a0'}[weak];
    let svg = '', h = '';
    path.forEach((p, i) => { const x1 = xs[i] + (i ? r : R), x2 = xs[i + 1] - (i === n - 1 ? R : r), c = (xs[i] + xs[i + 1]) / 2, st = stroke(p.t), cw = Math.min(290, gap - 14);
      svg += `<path d="M${x1} ${y}H${x2}" ${css(st)}/><path d="M${c} ${y}V${y + R + drop}" stroke="rgba(214,230,255,.28)" stroke-width="1"/><circle cx="${c}" cy="${y}" r="5.5" fill="#050b1d" stroke="${st[0]}" stroke-width="2.4"/>`;
      h += `<button class="pwlink" style="left:${c}px;top:${y + R + drop}px;width:${cw}px" data-ties="${p.t.i}"><b>${esc(KIND[p.t.k].n)}${live(p.t) ? '' : p.t.to === '?' ? ', may have ended' : ', ended'}</b><p>${esc(p.t.l)}</p><small>${esc(span(p.t))}</small>${rt(p.t.rel, 1)}</button>`; });
    nodes.forEach((o, i) => { const e = i === 0 || i === n, q = e ? R : r; h += `<button class="pwnode${e ? ' end' : ''}${o.n.length > 18 ? ' s' : ''}" style="left:${xs[i]}px;top:${y}px;width:${q * 2}px;height:${q * 2}px" data-hub="${o.id}" title="See the web around ${esc(o.n)}">${esc(o.n)}</button>`; });
    P.time = {path, ts, ended, ov, weak, col, n, ev};
    return `${head}<svg class="pwsvg">${svg}</svg>${h}${foot}<div id="pwTime"></div>`;
  }
  // when each tie was live: drawn once the cards are on the page, in the room they leave
  function timeline() {
    const {path, ts, ended, ov, weak, col, n} = P.time, {W, H, l: x0, b: low} = room(), top = Math.max(...[...box.querySelectorAll('.pwlink')].map(e => e.getBoundingClientRect().bottom)), end = x0 ? low - 14 : $('.pwfoot').getBoundingClientRect().top - 24; let svg = '', h = '';
    const nowY = num(D.checked.slice(0, 7), 1), known = ts.flatMap(t => [t.from && num(t.from), t.to && t.to !== '?' && num(t.to, 1)]).filter(Boolean), y0 = Math.floor(Math.max(nowY - 45, Math.min(nowY - 6, ...known.map(v => v - 1)))), y1 = Math.ceil(nowY), TX = x0 ? x0 + (W >= 2300 ? 330 : 250) : 330, TW = W - TX - 70, tx = v => TX + (Math.max(y0, v) - y0) / (y1 - y0) * TW;
    const free = end - top, rh = Math.max(11, Math.min(H > 1100 ? 46 : 32, (free - 62) / n)), T0 = Math.max(top + 44, top + 44 + (free - 62 - rh * n) * .4), bh = Math.min(H > 1100 ? 22 : 16, rh - 4), sp = [1, 2, 5, 10].find(v => (y1 - y0) / v <= 12);
    h += `<h3 class="pwq" style="top:${T0 - 38}px">Were these ties live at the same time? <em>${ov[0]}, ${ov[1]}</em></h3><div class="pwver" style="top:${T0 - 38}px"><span class="rt" style="--rc:${col}">${weak} chain</span> ${n === 1 ? 'A direct tie' : `${n} links apart`}${ended ? `, ${ended} ${ended === 1 ? 'has' : 'have'} ended or may have` : ', all live'}</div>`;
    for (let v = Math.ceil(y0 / sp) * sp; v <= y1; v += sp) { svg += `<path d="M${tx(v)} ${T0 - 8}V${T0 + rh * n}" stroke="rgba(214,230,255,.1)" stroke-width="1"/>`; h += `<span class="pwyr" style="left:${tx(v)}px;top:${T0 + rh * n + 3}px">${v}</span>`; }
    if (ov[2]) svg += `<rect x="${tx(ov[2][0])}" y="${T0 - 10}" width="${Math.max(3, tx(ov[2][1]) - tx(ov[2][0]))}" height="${rh * n + 8}" rx="7" fill="rgba(233,196,111,.16)" stroke="#e9c46f" stroke-width="1.5"/>`;
    svg += `<defs><linearGradient id="pwf0"><stop offset="0" stop-color="${LIVE}" stop-opacity="0"/><stop offset="1" stop-color="${LIVE}"/></linearGradient><linearGradient id="pwf1"><stop offset="0" stop-color="${PAST}"/><stop offset="1" stop-color="${PAST}" stop-opacity="0"/></linearGradient></defs>`;
    path.forEach((p, i) => { const t = p.t, yy = T0 + i * rh, f = t.from ? tx(num(t.from)) : tx(nowY) - TW * .14, e = live(t) ? tx(nowY) : t.to === '?' ? Math.min(tx(nowY), f + TW * .14) : tx(num(t.to, 1));
      if (!t.from && !live(t)) h += `<span class="pwnd" style="left:${TX}px;top:${yy + bh / 2}px">Dates not on record</span>`;
      else svg += `<rect x="${f}" y="${yy}" width="${Math.max(4, e - f)}" height="${bh}" rx="5" fill="${t.to === '?' ? 'url(#pwf1)' : !t.from ? 'url(#pwf0)' : live(t) ? LIVE : PAST}" fill-opacity=".85" stroke="none"/>`;
      h += `<span class="pwbl" style="right:${W - TX + 14}px;top:${yy + bh / 2}px">${esc(by.get(t.a).t === 'p' ? last(by.get(t.a)) : by.get(t.a).n)}, ${esc(by.get(t.b).t === 'p' ? last(by.get(t.b)) : by.get(t.b).n)}</span>`; });
    $('#pwTime').innerHTML = `<svg class="pwsvg">${svg}</svg>${h}`;
  }

  /* ---------- controls ---------- */
  const go = (o, keep) => { Object.assign(P, o); if (!keep) P.card = null; const ids = P.view === 'map' ? [P.who] : P.view === 'web' ? [P.hub] : [P.a, P.b]; P.ci = Math.max(0, D.changes.findIndex(c => c.ids.some(i => ids.includes(i)))); render(); };
  box.addEventListener('click', e => {
    const c = q => e.target.closest(q); let b; if (c('a')) return;
    if ((b = c('[data-pwv]'))) { const v = b.dataset.pwv, o = {view: v}; if (v === 'map' && P.view === 'web' && by.get(P.hub).lead) o.who = P.hub; go(o); }
    else if (c('[data-close]')) closeCard();
    else if ((b = c('[data-who]'))) go({who: b.dataset.who});
    else if ((b = c('[data-hub]'))) go({view: 'web', hub: b.dataset.hub});
    else if ((b = c('[data-change]'))) { const n = by.get(b.dataset.change); go(n.lead ? {view: 'map', who: n.id} : {view: 'web', hub: n.id}); }
    else if ((b = c('[data-step]'))) { P.ci = (P.ci + +b.dataset.step + D.changes.length) % D.changes.length; $('#pwBar').outerHTML = bar(); }
    else if ((b = c('[data-doc]'))) openDoc(+b.dataset.doc);
    else if ((b = c('[data-ties]')) && b.dataset.ties) openTies([...new Set(b.dataset.ties.split(',').map(Number))]);
  });
  box.addEventListener('change', e => { const k = e.target.dataset.pick; if (k) go({[k]: e.target.value}); });
  let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (on() && D) render(); }, 150); });
  /* ---------- Command view (command.js): it picks what is shown, nothing is saved, and the reader's own choice comes back after ---------- */
  let mine = null;
  // every leader, the best-connected bodies and people, and the pairs that do have a chain, so the wall never shows an empty answer
  function picks() {
    if (!D) return null; if (P.picks) return P.picks;
    const leads = D.nodes.filter(n => n.lead).map(n => n.id), people = D.nodes.filter(n => n.t === 'p' && !n.place).map(n => n.id), pairs = [], used = new Map();
    const hubs = D.nodes.filter(n => !n.place && !n.lead).map(n => [n.id, around(n.id).filter(e => e.t.k !== 'att').length]).filter(h => h[1] >= 5).sort((a, b) => b[1] - a[1]).map(h => h[0]);
    for (const a of leads) for (const b of people) { if (a === b || (leads.includes(b) && a > b)) continue; const c = chain(a, b); if (c && c.length > 1 && c.length <= 4) pairs.push({a, b, s: (leads.includes(b) ? 0 : 4) + c.length + c.filter(p => !live(p.t)).length}); }
    pairs.sort((x, y) => x.s - y.s);
    const out = pairs.filter(p => { const n = Math.max(used.get(p.a) || 0, used.get(p.b) || 0); if (n > 3) return false; for (const k of [p.a, p.b]) used.set(k, (used.get(k) || 0) + 1); return true; });
    return P.picks = {leads, hubs, pairs: out};
  }
  function show(o) { if (!mine) mine = {view: P.view, who: P.who, hub: P.hub, a: P.a, b: P.b}; Object.assign(P, o, {card: null}); if (D) { const ids = P.view === 'map' ? [P.who] : P.view === 'web' ? [P.hub] : [P.a, P.b]; P.ci = Math.max(0, D.changes.findIndex(c => c.ids.some(i => ids.includes(i)))); } }
  const restore = () => { if (mine) Object.assign(P, mine, {card: null, fit: null}); mine = null; };
  const spots = () => P.spots ? P.spots.map(s => s.ll) : [];
  // what Connect two says in words, for the side panel
  function said() { const a = by.get(P.a), b = by.get(P.b), t = P.time; if (!t) return ''; return `<div class="ch">How are they linked?</div><h1 class="cmh">${esc(a.n)} and ${esc(b.n)}</h1><p class="fm"><span class="rt" style="--rc:${t.col}">${t.weak} chain</span><span>${t.n} links apart</span></p>
    <p class="cmn">${t.ended ? `${t.ended} of the ${t.n} links ${t.ended === 1 ? 'has' : 'have'} ended or may have.` : 'All of these links are live.'}${t.ev.length ? ` Both have also attended ${esc(t.ev.join(' and '))}, which does not count as a link.` : ''}</p><p class="cmn">A chain is not proof that anyone influenced a decision, or that the two know each other.</p>`; }
  const reload = () => { if (!D) return; loading = null; P.picks = null; load(); };
  return {sync, layers, closeCard, load: () => D ? Promise.resolve() : (load(), loading), has: () => !!D, picks, show, restore, spots, said, reload};
};
})(window);
