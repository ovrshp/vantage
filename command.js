/* Command view: North Star on a wall screen, running by itself all day.
   app.js creates it once with CommandView({...}). It plays a list of scenes: the four maps, air and sea, the news, the economy and the
   power web. A scene has one or more steps; a step says what to load, where the camera goes and what the side panel says.
   Moving on always follows the same order: what is on the map fades, the camera flies, the new layers are built while nothing else moves,
   then they fade in. Scenes that need no map lie under a veil, so the map is never blank and never reloads. */
(function (root) {
'use strict';
const wait = ms => new Promise(r => setTimeout(r, ms));
const frame = () => new Promise(r => { const t = setTimeout(r, 200); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
const G = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const FADE = 380, FLY = 2800, LOOK = 90e3, ALERT = 45e3;
// stretches of sea worth watching: name and [south, west, north, east]. At most 100 square degrees each, the ship feed's limit
const SEAS = [['Persian Gulf and Hormuz', [23.5, 48, 30.5, 58.5]], ['Black Sea', [41, 27.5, 47, 41.5]], ['Florida Strait and Cuba', [19.5, -85.5, 27, -73.5]], ['Baltic Sea', [54, 10, 60, 25]],
  ['Red Sea', [11.5, 37, 20, 47.5]], ['Eastern Mediterranean', [31, 24, 37.5, 36.5]], ['Taiwan Strait', [20.5, 115.5, 27, 125.5]], ['English Channel and North Sea', [49.5, -5.5, 56, 6]], ['South China Sea', [8, 109.5, 17.5, 119.5]]];
const WORLD = [-58, -128, 72, 158];
const ECON = ['gdp', 'cpi', 'debt', 'bal', 'unemp', 'trust'];

root.CommandView = function (A) {
  const {$, S, M, esc} = A, body = document.body, top = $('#cmdTop'), stage = $('#cmdStage'), strip = $('#cmdScenes');
  const C = {on: false, i: -1, step: 0, turn: {}, run: 0, moving: false, paused: false, look: 0, end: 0, len: 1, mine: null, spot: null, sea: null, news: [], html: '', lock: null, stale: false};
  const nth = (L, n) => L[((n % L.length) + L.length) % L.length], gl = () => M.map && M.map.gl;

  /* ---------- the side panel's parts ---------- */
  const row = r => `<button class="cr" data-open="${r.id}"><span class="fm">${r.meta}</span><b>${esc(A.wireSnip(r.t, 120))}</b></button>`;
  const figs = L => `<div class="fk">${L.map(([v, l]) => `<div><b>${esc(v.toLocaleString())}</b><span>${esc(l)}</span></div>`).join('')}</div>`;
  const size = t => t.length > 90 ? ' s' : t.length > 58 ? ' m' : '';
  function story(kick, head, rest, more, foot = '') {
    if (!head) return `<div class="ch">${esc(kick)}</div><p class="cmn">Nothing new to show yet.</p>`;
    return `<div class="ch">${esc(kick)}</div><h1 class="cmh${size(head.t)}"><button data-open="${head.id}">${esc(A.wireSnip(head.t, 140))}</button></h1><p class="fm">${head.meta}</p>${foot}${rest.length ? `<div class="ch">${esc(more)}</div>` : ''}<div class="crs">${rest.map(row).join('')}</div>`;
  }
  const theatre = (t, name) => () => { const F = A.theatreFront(t); return story(name, F.head, F.rest, 'What just happened', F.week ? `<div class="cwk"><div class="ch">${esc(F.weekLbl)}</div>${figs(F.week)}</div>` : ''); };
  const worldSide = () => { const L = A.topFront(9); return story('Top of the day', L[0], L.slice(1), 'Also today'); };

  function skySide() {
    const [name, b] = C.sea, ac = A.sky.mil(b), sh = A.sky.ships(b), tr = A.sky.trade(b);
    const list = (h, L) => L.length ? `<div class="ch">${h}</div><div class="crs">${L.map(([n, s]) => `<div class="cr"><b>${esc(n)}</b><span class="fm">${esc(s)}</span></div>`).join('')}</div>` : '';
    return `<div class="ch">Air and sea, live</div><h1 class="cmh">${esc(name)}</h1>${figs([[ac.length, 'Military aircraft'], [sh.length, 'Navy, coast guard'], ...(tr.length ? [[tr.length, 'Merchant ships']] : [])])}
      ${list('Military aircraft', ac.map(A.sky.ac).slice(0, 4).map(a => [a.n, [a.call, a.alt, a.cc].filter(Boolean).join(', ')]))}${list('Navy and coast guard', sh.map(A.sky.ship).slice(0, 4).map(s => [s.n, [s.kind, s.cc].filter(Boolean).join(', ')]))}
      <p class="cmn end">Only craft that broadcast appear. Not for navigation. Aircraft: adsb.lol (ODbL). Ships: Open Waters AIS and AISHub.</p>`;
  }
  function econSide() {
    const E = A.econ, k = S.emet, m = E.M[k], y = E.year(), at = c => E.at(c, k, y);
    const big = E.codes().map(c => ({c, usd: E.at(c, 'usd', y) ?? E.at(c, 'usd', y - 1) ?? 0, v: at(c)})).filter(r => r.v != null && r.usd).sort((a, b) => b.usd - a.usd).slice(0, 12);
    return `<div class="ch">Economy</div><h1 class="cmh m">${esc(m.long)}</h1><p class="fm"><span>${m.cat ? 'A credibility check, not a verdict' : `${esc(m.unit)}, ${y}${E.stat(y) ? ', ' + esc(E.stat(y)) : ''}`}</span></p><div class="ch">The largest economies</div>
      <div class="crs tight">${big.map(r => `<div class="cer"><img src="flags/${r.c.toLowerCase()}.svg" alt="" data-err="hide"><b>${esc(E.name(r.c))}</b><em style="color:${m.cat ? nth(Object.values(E.badge), r.v).c : `rgb(${E.ink(m.stops, r.v)})`}">${m.fmt(r.v)}</em></div>`).join('')}</div>
      <p class="cmn end">${m.cat ? 'Night lights, V-Dem and World Bank against reported growth.' : `IMF World Economic Outlook${E.weo() ? ', ' + esc(E.weo()) : ''}. World Bank where the IMF has no series.`}</p>`;
  }
  const newsSide = () => `<div class="ch">The biggest stories</div><div class="crs">${C.news.map((o, i) => `<div class="cr nw${i === C.step ? ' on' : ''}"><span class="fm"><span class="fe">${esc(o.lead.name)}</span><time>${esc(A.whenTxt(o.at))}</time></span><b>${esc(A.wireSnip(o.t, 110))}</b></div>`).join('')}</div>`;
  const alertSide = a => () => `<div class="ch">Bombshell</div><p class="cmd big">${esc(a.d || a.t)}</p><div class="ch">Also today</div><div class="crs">${A.topFront(7).filter(r => r.t !== a.t).map(row).join('')}</div>`;   // the bar over the map carries the headline

  /* ---------- the scenes ---------- */
  const flag = c => `<span class="flag ${c}"></span>`;
  // steps(n) is asked each time the scene comes round, n counting up, so a scene can show something else every time
  const SC = [
    {id: 'ua', n: 'Ukraine', ic: flag('ua'), steps: () => [{ms: 40e3, t: 'ua', cam: [45.7, 30.6, 51.9, 40.2], side: theatre('ua', 'Ukraine')}]},
    {id: 'iran', n: 'Iran', ic: flag('ir'), steps: () => [{ms: 35e3, t: 'iran', cam: [22.8, 43.5, 39.8, 62.5], side: theatre('iran', 'Iran and the Gulf')}]},
    {id: 'cuba', n: 'Cuba', ic: flag('cu'), steps: () => [{ms: 35e3, t: 'cuba', cam: [19.3, -85.4, 26.4, -73.6], side: theatre('cuba', 'Cuba crisis')}]},
    {id: 'world', n: 'World', ic: G('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>'), steps: () => [{ms: 40e3, t: 'world', cam: WORLD, side: worldSide}]},
    {id: 'sky', n: 'Air and sea', ic: G('<path d="M4 13.5 12 11l8 2.5-2.2 6H6.2zM7 12V7.5h10V12M10.5 7.5V4h3v3.5"/>'), ok: () => A.sky.on() && SEAS.some(seen),
      steps: n => { const L = SEAS.filter(seen); C.sea = nth(L.length ? L : SEAS, n); return [{ms: 40e3, t: 'world', cam: C.sea[1], side: skySide, live: true}]; }},
    {id: 'news', n: 'News', ic: G('<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-3 2M7.5 9h6M7.5 12.5h6M7.5 16h4"/>'), veil: true, ok: () => A.newsTab().ready() && A.newsTab().wall(1).length > 0,
      steps: () => { C.news = A.newsTab().wall(7); return C.news.slice(0, 4).map(o => ({ms: 13e3, t: 'world', side: newsSide, stage: () => A.newsTab().wallCard(o), story: o})); }},
    {id: 'econ', n: 'Economy', ic: G('<path d="M4 19h16M7 16v-5M12 16V6M17 16v-8"/>'), ok: () => A.econ.on(),
      steps: n => [0, 1].map(k => ({ms: 22e3, t: 'world', lens: 'econ', cam: WORLD, side: econSide, set: () => { S.emet = nth(ECON, n * 2 + k); S.eyear = null; }}))},
    {id: 'power', n: 'Power', ic: G('<circle cx="12" cy="12" r="2.6"/><circle cx="4.5" cy="6" r="1.8"/><circle cx="19.5" cy="5" r="1.8"/><circle cx="19" cy="19" r="1.8"/><circle cx="5" cy="19" r="1.8"/><path d="m10 10.4-4.1-3.3M14 10.3l4.1-4M13.8 14l3.8 3.7M10.2 14l-3.8 3.7"/>'), quiet: true, ok: () => A.POWER.has(),
      steps: n => { const P = A.POWER.picks(), pair = P.pairs.length && nth(P.pairs, n), pw = (o, x) => ({ms: 24e3, t: 'world', lens: 'power', set: () => A.POWER.show(o), side: () => '', ...x});
        return [pw({view: 'map', who: nth(P.leads, n)}, {cam: 'power'}), pw({view: 'web', hub: nth(P.hubs, n)}, {veil: true}), ...(pair ? [pw({view: 'two', a: pair.a, b: pair.b}, {veil: true, side: A.POWER.said})] : [])]; }},
  ];
  const seen = ([, b]) => A.sky.mil(b).length + A.sky.ships(b).length > 0;
  // while an alert is up, only scenes with a free map come round, so nothing sits under it
  const can = s => (!s.ok || s.ok()) && !(A.bomb.up() && (s.veil || s.quiet));

  /* ---------- where things are ---------- */
  function layout() {
    const s = top.getBoundingClientRect(); body.style.setProperty('--ct', Math.round(s.top) + 'px'); body.style.setProperty('--cb', Math.round(innerHeight - s.bottom) + 'px');
  }
  function camera(b) {
    const s = $('#cmdSide').getBoundingClientRect(), base = $('#base').getBoundingClientRect(), pad = {left: s.right + 24, right: 34, top: s.top + 6, bottom: innerHeight - (base.top || innerHeight - 180) + 14};
    let pts = b; if (b === 'power') { const L = A.POWER.spots(); if (!L.length) return null; const x = L.map(p => p[0]), y = L.map(p => p[1]); pts = [Math.min(...y), Math.min(...x), Math.max(...y), Math.max(...x)]; Object.assign(pad, {left: s.right + 150, right: 150, top: s.top + 60, bottom: pad.bottom + 50}); }
    try { return gl().cameraForBounds([[pts[1], pts[0]], [pts[3], pts[2]]], {padding: pad, maxZoom: b === 'power' ? 4 : 12}) || null; } catch (_) { return null; }
  }
  const still = async (max, stale) => { const t = Date.now(); while (Date.now() - t < max && !stale()) { if (gl().areTilesLoaded()) return; await wait(80); } };
  function fly(cam) {
    const m = gl(), c = m.getCenter(), p = m.project(cam.center), far = Math.hypot(p.x - m.project(c).x, p.y - m.project(c).y) > 12 || Math.abs(m.getZoom() - cam.zoom) > .04;
    if (!far) return Promise.resolve();
    if (document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) { m.jumpTo(cam); return Promise.resolve(); }
    return new Promise(res => { const done = () => { clearTimeout(t); m.off('moveend', done); res(); }, t = setTimeout(done, FLY + 1500); m.on('moveend', done); m.flyTo({center: cam.center, zoom: cam.zoom, duration: FLY, curve: 1.25, essential: true}); });
  }
  // the pictures the next scene opens on are fetched while this one is showing, so the camera never lands on a blurred map
  const warmed = new Set();
  function warm(s, soon) {
    if (S.basemap !== 'sat' || !s || !s.cam || s.cam === 'power') return; const cam = camera(s.cam); if (!cam) return;
    const z = Math.max(0, Math.min(14, Math.round(cam.zoom + 1))), n = 2 ** z, k = 2 ** (cam.zoom + 1) * 256, c = cam.center, ln = c.lng ?? c[0], la = (c.lat ?? c[1]) * Math.PI / 180, cx = (ln + 180) / 360, cy = .5 - Math.log(Math.tan(Math.PI / 4 + la / 2)) / (2 * Math.PI), dx = innerWidth / k / 2, dy = innerHeight / k / 2, L = [];
    for (let x = Math.floor((cx - dx) * n); x <= (cx + dx) * n; x++) for (let y = Math.max(0, Math.floor((cy - dy) * n)); y <= Math.min(n - 1, (cy + dy) * n); y++) L.push(BASEMAP.SAT.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y));
    const todo = L.filter(u => !warmed.has(u)).slice(0, 320); todo.forEach(u => warmed.add(u));
    return Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while (todo.length && C.on) { const u = todo.shift(); await fetch(u, {priority: soon ? 'high' : 'low'}).then(r => r.blob()).catch(() => warmed.delete(u)); } }));
  }

  /* ---------- moving from one scene to the next ---------- */
  function put(html) {
    if (C.html === html) return; C.html = html; top.innerHTML = html;
    // only whole rows: nobody scrolls a wall screen
    const end = top.getBoundingClientRect().bottom, foot = top.querySelector('.end'), low = end - (foot ? foot.offsetHeight + 10 : 0);
    for (const e of top.querySelectorAll('.crs>*')) if (e.getBoundingClientRect().bottom > low + 1) e.hidden = true;
    for (const g of top.querySelectorAll('.crs')) if (![...g.children].some(e => !e.hidden)) { g.hidden = true; if (g.previousElementSibling && g.previousElementSibling.matches('.ch')) g.previousElementSibling.hidden = true; }
  }
  // one broken scene must never freeze the wall: it is skipped, and the next one starts clean
  async function play(s, id, first) {
    try { await turn(s, id, first); } catch (e) { console.error(e); M.hold(false); C.moving = false; C.still = Date.now(); C.len = 3000; C.end = Date.now() + 3000; body.classList.remove('cut', 'cutk'); }
  }
  async function turn(s, id, first) {
    const run = ++C.run, stale = () => run !== C.run || !C.on, was = body.dataset.scene, hadVeil = body.classList.contains('veil'), veil = !!s.veil;
    C.moving = true; C.now = s; body.classList.add('cut'); body.classList.toggle('cutk', was !== id);
    if (!first) await Promise.all([wait(FADE), veil ? 0 : Promise.race([warm(s, true), wait(1600)])]); if (stale()) return;
    M.hold(true); body.dataset.scene = id; C.id = id;
    if (s.set) s.set();
    const lens = s.lens || 'events';
    if (S.theatre !== s.t) { S.lens = lens; A.setTheatre(s.t, false); } else A.closeDetail();
    if (s.t === 'world') A.setLens(lens);
    if (s.pick) S.selected = s.pick;
    body.classList.toggle('veil', veil);
    stage.innerHTML = s.stage ? s.stage() : ''; stage.hidden = !s.stage;
    put(s.side()); mark(); A.renderKPI(); await frame(); await frame(); if (stale()) return;
    const cam = !veil && s.cam && camera(s.cam);
    if (cam) {
      // from under the veil the camera is simply put in place; the veil lifts once the map is sharp
      if (hadVeil || first) { body.classList.add('veil'); gl().jumpTo(cam); await still(first ? 5000 : 2500, stale); } else { await fly(cam); if (!stale()) await still(1200, stale); }
      if (stale()) return;
    }
    M.hold(false); if (stale()) return;
    if (!veil) { const t = Date.now(); await frame(); while (!M.settled() && Date.now() - t < 1500) await wait(60); if (stale()) return; body.classList.remove('veil'); }
    A.POWER.sync(); await frame(); if (stale()) return;
    body.classList.remove('cut', 'cutk'); C.moving = false; C.still = Date.now(); C.len = s.ms; C.end = Date.now() + s.ms; mark();
    if (C.stale && !document.fullscreenElement && !A.bomb.up()) { location.reload(); return; }
    setTimeout(() => { if (!stale()) warm(peek()); }, 1500);
    if (first) setTimeout(() => warm({cam: WORLD}), 4000);   // the world view is where most moves start or end
  }
  let steps = [];
  function go(i, step = 0, first) {
    const s = SC[i]; C.spot = null;
    if (i !== C.i || !step) { C.turn[s.id] = (C.turn[s.id] ?? -1) + 1; steps = s.steps(C.turn[s.id]); step = 0; }
    C.i = i; C.step = step; return play({veil: s.veil, ...steps[step]}, s.id, first);
  }
  const after = (i, d = 1) => { for (let k = 1; k <= SC.length; k++) { const j = (i + d * k + SC.length * k) % SC.length; if (can(SC[j])) return j; } return 3; };
  function peek() { const i = after(C.i), s = SC[i]; if (s.id === 'sky') { const L = SEAS.filter(seen); return {cam: nth(L.length ? L : SEAS, (C.turn.sky ?? -1) + 1)[1]}; } if (['news', 'power'].includes(s.id)) return null; return steps[C.step + 1] || s.steps(0)[0]; }
  function next(d = 1) {
    C.look = 0;
    if (C.spot) { const q = A.bomb.list(); if (d > 0 && C.spot.i + 1 < q.length) return spot(C.spot.i + 1); return go(can(SC[C.spot.back]) ? C.spot.back : after(C.spot.back)); }
    const st = C.step + d; if (d > 0 && st < steps.length && can(SC[C.i])) return go(C.i, st);
    return go(after(C.i, d));
  }

  /* ---------- a bombshell: the wall goes to it, stays a while, then picks up where it was. The bar itself stays for 5 minutes ---------- */
  function spot(i, first) {
    const a = A.bomb.list()[i]; if (!a) return next();
    const back = C.spot ? C.spot.back : Math.max(0, C.i), it = A.bomb.item(a), p = a.loc; C.spot = {i, back}; A.bomb.show(i);
    return play({ms: ALERT, t: 'world', cam: p ? [p.lat - 4.5, p.lng - 8, p.lat + 4.5, p.lng + 8] : WORLD, side: alertSide(a), pick: it && it.placed ? it.id : null}, 'world', first);
  }
  function alert() { if (C.on && C.i >= 0 && !C.paused && Date.now() > C.look) spot(0); }

  /* ---------- the strip of scenes, the clocks and the ticker ---------- */
  strip.innerHTML = SC.map((s, i) => `<button data-sc="${i}">${s.ic}<span>${s.n}</span><i></i></button>`).join('');
  const pills = [...strip.children];
  function mark() {
    const held = C.paused || Date.now() < C.look;
    pills.forEach((b, i) => { const on = !C.spot && i === C.i; b.classList.toggle('on', on); b.setAttribute('aria-current', on); b.disabled = !!(SC[i].ok && !SC[i].ok());
      const all = steps.reduce((n, s) => n + s.ms, 0) || 1, done = steps.slice(0, C.step).reduce((n, s) => n + s.ms, 0) + (C.moving ? 0 : C.len - Math.max(0, C.end - Date.now()));
      b.lastElementChild.style.transform = `scaleX(${on ? Math.min(1, done / all).toFixed(3) : 0})`; });
    const p = $('#cmdPause'), l = C.paused ? 'Play' : held ? `Goes on in ${Math.ceil((C.look - Date.now()) / 1000)} s` : 'Pause'; if (p.textContent !== l) p.textContent = l; p.classList.toggle('on', held);
    $('#cmdNew').hidden = !C.stale;
  }
  function clocks() {
    const d = new Date(), hm = tz => d.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: tz});
    const h = `<div class="clk main"><b>${hm('America/Toronto')}</b><span>${d.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Toronto'})}, Toronto</span></div><div class="clks">${[['Kyiv', 'Europe/Kyiv'], ['London', 'Europe/London'], ['UTC', 'UTC']].map(([n, tz]) => `<div><b>${hm(tz)}</b><span>${n}</span></div>`).join('')}</div>`;
    const el = $('#cmdClocks'); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
  }
  // new headlines join the ticker when it comes round, so the line never jumps
  const track = $('#cmdTrack'); let line = '', showing = '';
  function ticker(now) {
    const mk = A.markets().map(m => `<span class="tk mk ${m.chg > 0 ? 'up' : m.chg < 0 ? 'down' : ''}">${esc(m.n)} <b>${m.v >= 1000 ? Math.round(m.v).toLocaleString() : m.v.toFixed(m.v < 10 ? 4 : 2)}</b> ${m.chg != null ? (m.chg > 0 ? '▲' : '▼') + Math.abs(m.chg).toFixed(2) + '%' : ''}</span>`).join('');
    line = A.topItems(Date.now() - 2 * 864e5, 24).map(o => `<span class="tk" data-open="${o.x.id}"><i style="background:${o.col}"></i>${esc(A.itemTitle(o.x))}</span>`).join('') + mk;
    if (now || !showing) swap();
  }
  function swap() { if (line === showing || !line) return; showing = line; track.innerHTML = line + line; track.style.animationDuration = Math.max(60, track.scrollWidth / 2 / 70) + 's'; }
  track.addEventListener('animationiteration', swap);

  function tick() {
    if (!C.on) return; clocks(); mark();
    if (document.hidden) { C.end += 1000; return; }   // nobody is watching: the scene waits
    if (C.moving) return;
    const t = Date.now(), secs = Math.round(t / 1000);
    if (C.now && secs % (C.now.live ? 5 : 30) === 0) { put(C.now.side()); if (C.now.live) A.renderKPI(); }
    if (secs % 60 === 0) ticker();
    if (C.paused || t < C.look) { C.end = Math.max(C.end, t + 1500); return; }
    if (C.look) { next(); return; }
    if (t >= C.end) next();
  }

  /* ---------- on and off ---------- */
  const KEEP = ['theatre', 'lens', 'lensPrev', 'emet', 'eyear', 'pane', 'when', 'custom', 'naFilter', 'cuFilter', 'cuPlace', 'newsPlace', 'q'];
  async function screenOn() { try { if (C.on && !C.lock && !document.hidden && navigator.wakeLock) { C.lock = await navigator.wakeLock.request('screen'); C.lock.addEventListener('release', () => { C.lock = null; }); } } catch (_) { C.lock = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) screenOn(); });
  let bounds = null;
  async function toggle(on) {
    if (on === C.on || (on && !A.ready())) return;
    try { localStorage.setItem('vantage.cmd', on ? '1' : ''); } catch (_) {}
    clearInterval(C.tick); C.on = on; C.run++; C.spot = null; C.look = 0; C.paused = false;
    if (on) {
      A.closeDetail(); C.mine = Object.fromEntries(KEEP.map(k => [k, S[k]])); body.classList.remove('bare', 'tall'); body.classList.add('cmd', 'cut', 'idle');
      if (S.theatre === 'news') A.setTheatre('world', false);
      Object.assign(S, {when: 'last7', q: '', naFilter: 'all', cuFilter: 'all', cuPlace: null, newsPlace: null});
      A.loadAllSources(); A.newsTab().load(); A.econ.load(); A.POWER.load(); A.syncText(); wide(true); layout(); clocks(); ticker(true); screenOn();
      const fs = document.documentElement; if (!document.fullscreenElement && fs.requestFullscreen) { try { await fs.requestFullscreen(); } catch (_) { C.wantFull = true; } }
      M.map.resize(); layout(); if (!C.on) return;
      const from = C.mine.theatre === 'world' && C.mine.lens !== 'events' ? C.mine.lens : C.mine.theatre, at = SC.findIndex(s => s.id === from && (!s.ok || s.ok())), i = at < 0 ? 0 : at; C.i = -1; steps = [];
      C.tick = setInterval(tick, 1000); if (A.bomb.up()) { C.i = i; await spot(0, true); } else await go(i, 0, true);
      check();
    } else {
      body.classList.remove('cmd', 'cut', 'cutk', 'veil', 'idle'); delete body.dataset.scene; stage.innerHTML = ''; stage.hidden = true; C.html = ''; C.moving = false; C.i = -1;
      M.hold(false); A.closeDetail(); A.POWER.restore(); Object.assign(S, C.mine); wide(false);
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) {}
      try { await C.lock?.release(); } catch (_) {} C.lock = null;
      M.map.resize(); const {theatre, lens, pane, emet} = C.mine; A.setTheatre(theatre); A.setLens(lens); if (lens !== 'econ' || theatre !== 'world') A.setPane(pane); S.emet = emet; A.bomb.show(0); A.renderKPI();
    }
  }
  // the world may repeat sideways on a wall: Europe and both oceans fit beside the panel
  function wide(on) { const m = gl(); if (on) { bounds = bounds || m.getMaxBounds(); m.setMaxBounds(null); m.setRenderWorldCopies(true); } else { m.setRenderWorldCopies(false); m.setMaxBounds(bounds); } }

  /* ---------- hands on: a click or a scroll holds the scene, the mouse brings the controls back ---------- */
  let idleT = 0;
  const wake = () => { if (!C.on) return; body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (C.on) body.classList.add('idle'); }, 5000); };
  addEventListener('pointermove', wake); addEventListener('pointerdown', wake);
  const hold = e => { if (!C.on || C.moving || !e.target.closest('#map,#detail,#rail,#cmdSide,#power,#base,#cmdTicker')) return; C.look = Date.now() + LOOK; mark(); };
  addEventListener('pointerdown', hold); addEventListener('wheel', hold, {passive: true});
  addEventListener('pointerdown', () => { if (C.on && C.wantFull && !document.fullscreenElement) { C.wantFull = false; document.documentElement.requestFullscreen().catch(() => {}); } });
  strip.addEventListener('click', e => { const b = e.target.closest('[data-sc]'); if (b) { C.look = 0; go(+b.dataset.sc); } });
  $('#cmdPause').onclick = () => { if (Date.now() < C.look) { C.look = 0; C.end = Date.now() + 5000; } else { C.paused = !C.paused; C.end = Date.now() + (C.paused ? 0 : 8000); } mark(); };
  $('#cmdExit').onclick = () => toggle(false);
  $('#cmdNew').onclick = () => location.reload();
  stage.addEventListener('click', e => { const o = C.now && C.now.story; if (e.target.closest('[data-wall]') && o) toggle(false).then(() => { A.setTheatre('news', false); A.newsTab().open(o.x); }); });
  function key(e) { if (e.key === ' ') $('#cmdPause').click(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') next(-1); else return false; return true; }
  let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!C.on || C.i < 0) return; layout(); C.html = ''; if (C.spot) spot(C.spot.i); else if (C.now) play(C.now, C.id); }, 250); });

  /* ---------- looking after itself ---------- */
  // a newer version of the app: a wall that is not in browser full screen reloads between scenes; one that is keeps its full screen and offers a button
  const mineV = (document.querySelector('script[src*="app.js?v="]') || {src: ''}).src.split('v=')[1];
  async function check() { if (!C.on || !mineV) return; try { const t = await (await fetch('index.html?' + Date.now(), {cache: 'no-store'})).text(), v = (t.match(/app\.js\?v=(\d+)/) || [])[1]; if (v && v !== mineV) { C.stale = true; mark(); } } catch (_) {} }
  setInterval(check, 30 * 6e4);
  // the graphics card can drop the map after sleep or a driver reset: start again, at most every ten minutes
  document.addEventListener('webglcontextlost', () => { if (!C.on) return; setTimeout(() => { let t = 0; try { t = +sessionStorage.getItem('northstar.gl') || 0; if (Date.now() - t < 6e5) return; sessionStorage.setItem('northstar.gl', Date.now()); } catch (_) {} location.reload(); }, 4000); }, true);

  /* ---------- key figures for the scenes that are not one of the four maps ---------- */
  function kpi(card, group) {
    if (body.dataset.scene === 'sky' && C.sea) { const m = A.sky.mil(null).length, n = A.sky.ships(null).length, w = A.sky.warns(), f = A.sky.notes();
      return group('Broadcasting worldwide', [card({l: 'Military aircraft', dot: '#ffb02e', v: m.toLocaleString(), s: 'live'}), card({l: 'Navy and coast guard', dot: '#6db3ff', v: n.toLocaleString(), s: 'last 24 h'})]) + group('Airspace', [f != null ? card({l: 'Areas closed', dot: '#ff6b5e', v: f, s: 'by the FAA'}) : '', w != null ? card({l: 'Conflict-zone warnings', dot: '#ffb02e', v: w, s: 'EASA, to airlines'}) : ''].filter(Boolean)); }
    if (body.dataset.scene === 'econ' && A.econ.on()) { const E = A.econ, m = E.M[S.emet], y = E.year(), vs = E.codes().map(c => E.at(c, S.emet, y)).filter(v => v != null), md = E.median(vs);
      return group(`${m.long}, ${m.cat ? 'rated countries' : y}`, [m.cat ? card({l: 'Strong doubts', v: vs.filter(v => v === 2).length}) : card({l: 'Median country', v: md != null ? m.fmt(md) : '–'}), ...E.extra[S.emet](vs).map(([v, l]) => card({l, v}))]) + A.marketGroup(); }
    return '';
  }
  return {toggle, alert, key, kpi, sky: () => C.sea && {name: C.sea[0], box: C.sea[1]}, busy: () => C.on && (C.moving || Date.now() - C.still < 1500), state: C};
};
})(window);
