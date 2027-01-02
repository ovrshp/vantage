/* Wars (World tab, the "Wars" lens): one war at a time, each a volunteer's Google My Map with its own layers, colours and icons.
   app.js creates it once with WarsLens({...}). Data: data/wars.json (tools/build_wars.py, every round). To add a war: an entry in
   WARS there and one in TEXT here. Rules in docs/HANDOFF.md, "Wars". */
(function (root) {
'use strict';
/* what each war is, in two lines, checked by hand against the links. `re` finds its headlines. */
const TEXT = {
  yemen: {n: 'Yemen', cam: [15.2, 46.6, 6.7], flag: ['ye'], re: /\byemen|houthi|\bsan[a']?a'?a\b|\btaiz\b|hodeid|hudayda|\baden\b|ansar allah|marib/i, at: '2026-12-28',
    t: 'Full-scale war again since mid-2026. The Houthis hold Sanaa, the north-west and the Red Sea coast; the Saudi-backed government holds Aden, the south and the east. Taiz is under siege.',
    src: [['House of Commons Library', 'https://commonslibrary.parliament.uk/research-briefings/cbp-10427'], ['Al Jazeera', 'https://www.aljazeera.com/news/2026/12/28/yemeni-government-forces-advance-in-taiz-lahij-whats-the-latest']]},
  ethiopia: {n: 'Ethiopia & Eritrea', cam: [12.1, 39.4, 6.5], flag: ['et', 'er'], re: /ethiopia|eritrea|tigray|\btplf\b|\bfano\b|amhara|addis ababa|asmara/i, at: '2026-12-29',
    t: 'Mostly a civil war: the Ethiopian army against the TPLF in Tigray and Fano militias in Amhara. Ethiopia and Eritrea have cut ties and the risk of war is rising, but the two are not in open war.',
    src: [['Critical Threats', 'https://www.criticalthreats.org/briefs/ethiopia-war-security-review/december-29-2026'], ['IntelliNews', 'https://www.intellinews.com/ethiopia-and-eritrea-head-into-2027-with-the-risk-of-war-rising']]},
  haiti: {n: 'Haiti', cam: [18.63, -72.33, 10.6], flag: ['ht', 'sv'], re: /\bhaiti|port-au-prince|viv ansanm|salvadoran (troops|soldiers|forces)|mawozo/i, at: '2026-12-03',
    t: 'Haitian police and about 2,500 Salvadoran soldiers against the gangs that hold much of the capital. El Salvador says it is there by agreement with Haiti’s government, so this is not a war between the two countries.',
    src: [['CSIS', 'https://www.csis.org/analysis/can-bukeles-show-force-bring-peace-haiti'], ['France 24', 'https://www.france24.com/en/americas/20261203-salvadoran-soldiers-in-haiti-a-pr-stunt-for-bukele-or-actual-progress-on-the-ground']]},
};
const STALE = 30, ID0 = -7000000;
const km = n => n >= 1000 ? `${(Math.round(n / 1000) * 1000).toLocaleString('en-CA')} km²` : n >= 10 ? `${Math.round(n).toLocaleString('en-CA')} km²` : `${n.toFixed(1)} km²`;
/* the Yemen map names its areas like "PLC/Islah-Marib": who, then where */
const WHO = {PLC: 'Government (PLC)', Islah: 'Islah party', SGF: 'Southern Giants forces', SPC: 'Houthi council (SPC)', Ansarallah: 'Ansar Allah', Ansrallah: 'Ansar Allah'};
function areaName(war, a, layer) {
  if (war === 'ethiopia' && /^(gov|eri)$/.test(a.g)) return {n: layer, sub: a.n};   // the map only has the armies' initials
  if (war !== 'yemen') return {n: a.n || layer, sub: a.n && a.n !== layer ? layer : ''};
  const m = a.n.match(/^([^-]+)-\s*(.+)$/);
  return m ? {n: layer, sub: [m[2], m[1].split('/').map(w => WHO[w] || w).filter(w => !/^(Ansar Allah|Southern (Resistance|forces))$/.test(w)).join(', ')].filter(Boolean).join(' · ')} : {n: layer, sub: ''};
}

function WarsLens(A) {
  const {S, esc, escU, ago, fmtDate, ready, draw, zoom, hex} = A, W = {list: null, failed: false, p: null, cur: null};
  try { W.cur = localStorage.getItem('northstar.war'); } catch (_) {}
  if (!TEXT[W.cur]) W.cur = 'yemen';
  const now = () => (W.list || []).find(w => w.k === W.cur);
  const key = (w, g) => `war_${w}_${g}`, on = (w, g) => S.layers[key(w, g)] !== false;

  function load(again) {
    if (again) W.p = null;
    return W.p = W.p || A.fetchData('wars.json').then(r => r.json()).then(j => {
      for (const x of W.all || []) A.byId.delete(x.id);
      let id = ID0; W.all = []; W.failed = false;
      W.list = j.wars.filter(w => TEXT[w.k]).map(w => {
        const L = Object.fromEntries(w.layers.map(l => [l.k, l]));
        for (const l of w.layers) if (l.off && S.layers[key(w.k, l.k)] === undefined) S.layers[key(w.k, l.k)] = false;
        const mk = (x, t) => { const nm = t === 'area' ? areaName(w.k, x, L[x.g].n) : {n: x.n, sub: L[x.g].n}, o = {...x, id: id--, kind: 'war', wt: t, w, nm, raw: x.n, n: nm.n, hay: (x.n + ' ' + nm.n + ' ' + (x.d || '')).toLowerCase()};
          for (const c of ['col', 'lc']) if (x[c] && !/^#[0-9a-f]{6}$/i.test(x[c])) o[c] = '#888888';
          const at = x.at || x.p[0][x.p[0].length >> 1]; o.lng = at[0]; o.lat = at[1]; W.all.push(o); A.byId.set(o.id, o); return o; };
        const o = {...w, L, areas: w.areas.map(a => mk(a, 'area')), lines: w.lines.map(a => mk(a, 'line')), points: w.points.map(a => mk(a, 'pt'))};
        o.fill = o.areas.flatMap(a => a.p.map(p => ({id: a.id, a, p}))); o.path = o.lines.flatMap(a => a.p.map(p => ({id: a.id, a, p})));
        // one label per name: on Yemen's map the sides, elsewhere the group each area belongs to
        const big = new Map(); for (const a of o.areas) { if (a.g === 'out' || a.g === 'mix') continue; const was = big.get(a.n); if (!was || a.km > was.km) big.set(a.n, a); }
        o.tags = [...big.values()].map(a => { const xs = a.p.flatMap(p => p[0].map(c => c[0])); return {p: a.at, t: a.n.replace(/ \((Ansar Allah|PLC|EDF|al-Qaeda)\)/, '').replace(/ and allies$/, ''), r: a.km, w: Math.max(...xs) - Math.min(...xs), g: a.g}; });
        return o;
      });
      A.changed();
    }).catch(() => { W.p = null; W.failed = true; A.changed(); });
  }

  /* ---------- map ---------- */
  const band = z => z < 7 ? 0 : z < 8 ? 1 : z < 9.5 ? 2 : z < 11.5 ? 3 : 4;
  function layers(sel) {
    const w = now(); if (!w) return [];
    const z = zoom(), b = band(z), k = w.k, out = [], vis = x => on(k, x.g), sig = w.layers.filter(l => on(k, l.k)).map(l => l.k).join(), tip = {getFillColor: sel, getLineColor: sel, getLineWidth: sel};
    const areas = {getPolygon: d => d.p, getLineColor: d => d.id === sel ? [255, 255, 255, 255] : hex(d.a.lc), getLineWidth: d => d.id === sel ? 3 : Math.max(.6, Math.min(3, d.a.w)), lineWidthUnits: 'pixels', lineJointRounded: true, updateTriggers: tip};
    // the country outline lies under everything and has no fill to hide the ground with
    const base = w.fill.filter(d => d.a.g === 'out' && vis(d.a)), rest = w.fill.filter(d => d.a.g !== 'out' && vis(d.a));
    if (base.length) out.push(new deck.PolygonLayer({id: 'war-out-' + k, data: base, ...areas, filled: false, getLineColor: [255, 255, 255, 190], getLineWidth: 1.6}));
    out.push(new deck.PolygonLayer({id: 'war-areas-' + k + sig, data: rest, pickable: true, ...areas, getFillColor: d => hex(d.a.col, Math.round(Math.min(.8, d.a.a + (d.id === sel ? .25 : 0)) * 255))}));
    const ln = w.path.filter(d => vis(d.a));
    if (ln.length) out.push(new deck.PathLayer({id: 'war-lines-' + k + sig, data: ln, pickable: true, getPath: d => d.p, getColor: d => d.id === sel ? [255, 255, 255, 255] : hex(d.a.col), getWidth: d => d.id === sel ? 4 : Math.max(1, d.a.w), widthUnits: 'pixels', widthMinPixels: 1, capRounded: true, jointRounded: true, updateTriggers: {getColor: sel, getWidth: sel}}));
    // towns and hills come in as you zoom, the capitals of each province first; a search or a click shows its own at any zoom
    const small = d => d.g === 'old' ? z >= 9 : ['town', 'site'].includes(d.g) ? /^96[01]$/.test(d.s) || z >= 8 : true;
    const pts = w.points.filter(d => d.id === sel || (vis(d) && d.ic != null && small(d)));
    const big = d => /^(1899)$/.test(d.s) ? [26, 28, 30, 34, 36][b] : ['town', 'old'].includes(d.g) ? [13, 15, 16, 18, 20][b] : d.g === 'site' ? [12, 14, 16, 22, 26][b] : [20, 23, 26, 30, 32][b];
    out.push(new deck.IconLayer({id: 'war-pts-' + k, data: pts.filter(d => d.ic != null), pickable: true, sizeUnits: 'pixels', alphaCutoff: .05, getPosition: d => [d.lng, d.lat],
      getIcon: d => { const i = w.icons[d.ic]; return {id: k + d.ic, url: i[0], width: i[1], height: i[2], anchorY: d.s === '1899' ? i[2] : i[2] / 2}; },
      getSize: d => big(d) * (d.id === sel ? 1.4 : 1), updateTriggers: {getSize: [b, sel]}}));
    const px = 256 * 2 ** z / 360, L = w.tags.filter(t => on(k, t.g) && t.w * px > Math.max(46, t.t.length * 5)).map(t => ({p: t.p, t: t.t, r: 1e9 + t.r}));
    if (z >= 8) { const v = A.viewBox(); for (const d of pts) if (d.id !== sel && d.g !== 'rep' && (!v || (d.lat > v[0] && d.lat < v[2] && d.lng > v[1] && d.lng < v[3]))) L.push({p: [d.lng, d.lat], t: d.n.length > 34 ? d.n.slice(0, 32) + '…' : d.n, r: d.s === '960' ? 9 : d.s === '961' ? 8 : d.g === 'town' ? 5 : 3, dy: 20}); }
    if (L.length) out.push(A.labelLayer('war-names', A.roomFor(L, z)));
    return out;
  }
  const pick = o => o.a || o;
  const tip = o => { const x = pick(o); return x.nm && {n: x.n, kind: 'live', sub: [x.nm.sub, x.date ? fmtDate(x.date) : ''].filter(Boolean).join(' · ')}; };
  const box = a => { const c = a.wt === 'area' ? a.p.flatMap(p => p[0]) : a.p.flat(), x = c.map(p => p[0]), y = c.map(p => p[1]); return [[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]]; };
  const cam = () => { const [la, ln, z] = TEXT[W.cur].cam; if (!A.isPhone()) return [la, ln, z];
    const q = z - 1.25; return [la - innerHeight * .27 * 360 / (256 * 2 ** q) * Math.cos(la * Math.PI / 180), ln, q]; };   // the sheet covers the lower half

  /* ---------- the panel ---------- */
  const days = w => w.edited ? Math.floor((Date.now() - new Date(w.edited)) / 864e5) : null;
  const day = iso => new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
  function credit(w) {
    const d = days(w), old = d > STALE;
    return `<div class="warsrc${old ? ' old' : ''}">${old ? `<b>This map was last changed ${d} days ago, on ${day(w.edited)}. The front has moved since.</b>` : w.edited ? `Map last changed ${ago(w.edited)}. ` : ''}<a href="${escU(w.src)}" target="_blank" rel="noopener noreferrer">${esc(w.title)}</a>${w.by ? ', by ' + esc(w.by) : ', author not named'}</div>`;
  }
  const picker = () => `<div class="chips" id="warPick" role="group" aria-label="Which war">${Object.entries(TEXT).map(([k, t]) => `<button data-war="${k}" class="${k === W.cur ? 'on' : ''}" aria-pressed="${k === W.cur}">${t.n}</button>`).join('')}</div>`;
  const row = (x, sub) => `<button class="warrow${x.id === S.selected ? ' sel' : ''}" data-warid="${x.id}">${x.wt === 'pt' && x.ic != null ? `<img src="${x.w.icons[x.ic][0]}" alt="">` : `<i style="--c:${x.col || '#888'};--l:${x.lc || x.col || '#888'};--a:${Math.round((x.a || .6) * 100)}%"></i>`}<span><b>${esc(x.n)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
  // who holds what: one line per name, its areas added up
  function holders(w) {
    const by = new Map();
    for (const a of w.areas) { if (['out', 'sud', 'mix'].includes(a.g)) continue; const k = w.k === 'ethiopia' ? a.g : a.g + a.n, o = by.get(k) || {x: a, km: 0}; o.km += a.km; if (a.km > o.x.km) o.x = a; by.set(k, o); }
    return [...by.values()].sort((a, b) => b.km - a.km);
  }
  function render(box) {
    const w = now(), t = TEXT[W.cur], q = S.q.trim().toLowerCase();
    if (!w) return box.innerHTML = `<div class="empty">${W.failed ? 'This map could not be loaded.<br><button class="more" id="warRetry">Try again</button>' : 'Loading the map…'}</div>`;
    if (q) { const L = W.all.filter(x => x.hay.includes(q)); return box.innerHTML = L.length ? `<div class="warl">${L.slice(0, 80).map(x => row(x, [TEXT[x.w.k].n, x.nm.sub].filter(Boolean).join(' · '))).join('')}</div>` : '<div class="empty">Nothing on the war maps matches.</div>'; }
    const H = holders(w), rep = w.points.filter(p => p.g === 'rep').sort((a, b) => (b.date || '').localeCompare(a.date || '')), news = A.headlines(t.re);
    box.innerHTML = `<div class="warhd"><h3>${t.flag.map(f => `<img src="flags/${f}.svg" alt="" data-err="rm">`).join('')}${esc(t.n)}</h3><p>${esc(t.t)}</p><small>${t.src.map(([n, u]) => `<a href="${escU(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`).join(', ')} · as of ${day(t.at + 'T12:00:00')}</small></div>`
      + credit(w)
      + `<div class="warsec">${w.k === 'haiti' ? 'Gangs and areas' : 'Who holds what'}<span>as drawn on the map</span></div><div class="warl">${H.map(o => row(o.x, km(o.km))).join('')}</div>`
      + (rep.length ? `<div class="warsec">Reports and places</div><div class="warl">${rep.map(p => row(p, p.date ? fmtDate(p.date) : 'No date on the map')).join('')}</div>` : '')
      + (news.length ? `<div class="warsec">Latest headlines</div>${A.feedRows(news)}` : '');
  }
  const swatch = (w, l) => { const a = w.areas.find(x => x.g === l.k), i = w.points.find(x => x.g === l.k && x.ic != null), n = w.lines.find(x => x.g === l.k), c = [...new Set(w.areas.filter(x => x.g === l.k).map(x => x.col))].slice(0, 4);
    if (l.k === 'out') c[0] = '#ffffff';
    return a ? `<span class="pinsw"><span class="zsw">${c.map(h => `<i style="background:${h}"></i>`).join('')}</span></span>` : i ? `<img class="pinsw" src="${w.icons[i.ic][0]}" alt="">` : `<span class="pinsw"><i class="lsw" style="background:${n ? n.col : '#888'}"></i></span>`; };
  function switches() {
    const w = now(); if (!w) return '';
    const ct = l => [w.areas, w.lines, w.points].reduce((s, L) => s + L.filter(x => x.g === l.k).length, 0);
    return A.section('war', TEXT[w.k].n, w.layers.map(l => A.row(key(w.k, l.k), esc(l.n), swatch(w, l), ct(l).toLocaleString('en-CA'), '')).join('') + `<div class="lnote">The layers, colours and icons of the source map. ${w.k === 'yemen' ? 'Most towns and hills appear as you zoom in.' : ''}</div>` + credit(w));
  }

  /* ---------- the card ---------- */
  function detail(x) {
    const w = x.w, old = days(w) > STALE, img = (x.img || []).map(s => `<img src="${escU(s)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm">`).join('');
    const sym = x.wt === 'pt' && x.ic != null ? `<img class="dsym" src="${w.icons[x.ic][0]}" alt="">` : `<span class="zbig" style="background:${x.col || '#888'}"></span>`;
    const same = x.wt === 'area' ? w.areas.filter(a => a.g === x.g && a.n === x.n) : [], size = same.reduce((s, a) => s + a.km, 0);
    return {tag: TEXT[w.k].n, col: x.col ? `color-mix(in srgb, ${x.col} 50%, #fff)` : '#79d8ee', hero: `<div class="dhero">${sym}<div><div class="dmon">${esc(x.n)}</div><div class="dwk">${esc([x.nm.sub, x.date ? fmtDate(x.date) : ''].filter(Boolean).join(' · '))}</div></div></div>`, body: x.d || '',
      bars: (x.wt === 'area' ? `<div class="kv"><div><span>This area</span><b>about ${km(x.km)}</b></div>${same.length > 1 ? `<div><span>All ${same.length} areas</span><b>about ${km(size)}</b></div>` : ''}</div>` : '')
        + A.rel('mixed', `Drawn by hand by one volunteer${old ? `, last changed ${day(w.edited)}` : ''}. Not checked independently.`) + (x.l || []).map((u, i) => A.srcCard(u, i > 0)).join('') + (img ? `<div class="dimgs">${img}</div>` : '') + A.cta(w.src, 'Open the source map', w.by || 'Google My Maps')};
  }
  function choose(k, fly = true) {
    if (!TEXT[k]) return; W.cur = k; try { localStorage.setItem('northstar.war', k); } catch (_) {}
    A.switched(); if (fly && ready()) A.jump(...cam());
  }
  return {load, layers, tip, pick, box, cam, picker, render, switches, detail, choose, on: k => S.layers[k] !== false, cur: () => W.cur, title: () => TEXT[W.cur].n, show: x => { if (x.w.k !== W.cur) choose(x.w.k, false); }};
}
root.WarsLens = WarsLens; root.WARS_TEXT = TEXT;
if (typeof module !== 'undefined') module.exports = {TEXT, areaName, km};
})(typeof window !== 'undefined' ? window : globalThis);
