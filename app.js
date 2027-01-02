/* North Star — geomonitor (2D, faithful copy of the source My Map) */
(() => {
'use strict';
const CFG = window.VANTAGE_CONFIG || {};
let D = window.GEO_DATA;   // replaced by loadFront when a newer copy is out
const ICONS = window.GEO_ICONS || {};
const FRESH = {v: {}, src: {}, got: {}, at: null, ok: false, read: 0, full: Date.now()}; FRESH.p = freshRead();   // see "fresh data" near the end
const $ = s => document.querySelector(s);
// the app font (same stack as --sans in app.css), for text drawn on canvas and by deck.gl
const FONT = 'Geist,"Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// links and images from outside sources: only http(s) (or our own files) ever reach an href/src
const safeUrl = u => { try { const x = new URL(String(u || ''), location.href); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch (_) { return '#'; } };
const escU = u => esc(safeUrl(u));
// colours that arrive in data (party colours) must be plain hex before they reach a style attribute
const cleanColours = o => { if (Array.isArray(o)) o.forEach(cleanColours); else if (o && typeof o === 'object') for (const k in o) { if (/^colou?r$/i.test(k) && o[k] != null) { if (!/^#[0-9a-f]{3,8}$/i.test(String(o[k]))) o[k] = null; } else cleanColours(o[k]); } return o; };
// broken images hide or remove themselves (no inline handlers, so a strict content policy holds)
document.addEventListener('error', e => { const t = e.target; if (!(t instanceof HTMLImageElement)) return; const m = t.dataset.err || (t.hasAttribute('data-hide-on-error') ? 'rm' : ''); if (m === 'hide') t.style.visibility = 'hidden'; else if (m === 'rm') t.remove(); }, true);
const DAY = 864e5;
const CAT_LABEL = {strike: 'Strike', ground: 'Ground action', other: 'Report'};
const STRIKE_LABEL = {drone: 'Drone strike', missile: 'Missile strike', bomb: 'Glide bomb', artillery: 'Artillery', blast: 'Strike'};
// the self-proclaimed republics held since 2014 get their flag in the detail panel (flags/dpr.svg, flags/lpr.svg)
const ZFLAG = new Set(['dpr', 'lpr']);
const ZONE_G = {
  ru: {lbl: 'Russian-controlled', desc: 'Ground Russian forces have taken since the full-scale invasion of February 2022.'},
  occ2014: {lbl: 'Occupied since 2014', desc: 'Held by Russia or Russian-backed forces since 2014, before the full-scale invasion: Crimea and the self-proclaimed DPR and LPR.'},
  ua: {lbl: 'Ukrainian-controlled', desc: 'Ground the source map marks as held by Ukrainian forces, including recaptured areas.'},
  contested: {lbl: 'Contested / infiltration', desc: 'Grey zones, infiltration areas and disputed claims, such as Russian MoD claims that DeepState does not confirm.'},
  site: {lbl: 'Sites & facilities', desc: 'Outlines of specific facilities, such as bases and power plants.'},
  adv_ru: {lbl: 'Russian advances 2026', desc: 'Ground Russia has taken during 2026, from the Ukraine Control Map.'},
  adv_ua: {lbl: 'Ukrainian counterattacks 2026', desc: 'Ground Ukraine has retaken during 2026, from the Ukraine Control Map.'},
};

if (!D) { bootError('Map data is missing. Make sure the data folder sits next to index.html.'); return; }

/* ---------- data ---------- */
const isoNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
let todayISO = isoNow();   // moves on at midnight, see dayTurn
const dayNum = iso => Math.round(Date.UTC(+iso.slice(0,4), +iso.slice(5,7)-1, +iso.slice(8,10)) / DAY);
const isoOf = n => new Date(n * DAY).toISOString().slice(0, 10);
const prepEv = e => ({...e, kind: 'event', dn: e.date ? dayNum(e.date) : null, hay: (e.n + ' ' + (e.d || '')).toLowerCase()});
// one pin per event: the same report entered several times within 2 km, or both source maps marking the same spot on the same day
const readEvents = () => {
  const L = [...D.events, ...(D.geos || [])].map(prepEv), km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos(a.lat * Math.PI / 180));
  const out = SameStory.mergePoints(L, e => e.date ? e.date + e.cat : null, (a, b) => { const d = km(a, b); return (d < .1 && a.src !== b.src) || (d < 2 && (a.l || []).some(u => (b.l || []).includes(u))); }, e => (e.src === 'uacm' ? 1e3 : 0) + (e.n || '').length);
  for (const [x, lead] of out) { lead.l = [...new Set([...(lead.l || []), ...(x.l || [])])]; lead.img = [...new Set([...(lead.img || []), ...(x.img || [])])]; lead.hay += ' ' + x.hay; }
  return L.filter(e => !out.has(e));
};
let events = readEvents();
const SRC = {main: {name: D.meta.title, url: D.meta.source}, uacm: {name: 'Ukraine Control Map (@UAControlMap)', url: 'https://www.google.com/maps/d/viewer?mid=1xPxgT8LtUjuspSOGHJc2VzA5O5jWMTE'}};
const SIDE = {ru: 'On a Russian-held position', ua: 'On a Ukrainian-held position'};
let units, places, lines, zones;
function readFront() {
  units = D.units.map(u => ({...u, kind: 'unit', hay: u.n.toLowerCase()}));
  places = D.infra.filter(i => !i.line).map(i => ({...i, kind: 'infra', hay: (i.n + ' ' + i.type).toLowerCase()}));
  lines = D.infra.filter(i => i.line);
  zones = D.areas.map(a => { let sx = 0, sy = 0; for (const [x, y] of a.c) { sx += x; sy += y; } return {...a, kind: 'zone', lng: sx / a.c.length, lat: sy / a.c.length}; });
}
readFront();
const byId = new Map([...events, ...units, ...places, ...zones].map(x => [x.id, x]));

/* ---------- state ---------- */
const S = {
  theatre: 'ua', asyMode: 'wb', basemap: (() => { try { return localStorage.getItem('northstar.basemap') || 'sat'; } catch (_) { return 'sat'; } })(), q: '', when: 'week', custom: [null, null], selected: null, feedLimit: 120, list: [],
  layers: {strike: true, ground: true, other: true, unit: true, infra: true, z_ru: true, z_occ2014: true, z_ua: true, z_contested: true, z_site: true, z_adv_ru: true, z_adv_ua: true, forts: false, lines: true, belt: true, front: true, geo: true, archive: false, unit2: true, asylum: false, wx: false, borders: true, fires: false, air: false, mil: false, gps: false, net: false, n_disclose: true, n_afpost: true, w_inc: true, w_wire: true, w_news: true, w_cab: false, w_pla: false, w_sau: false, us_pow: false, us_grid: false, us_pipe: false, us_mil: false, i_sites: true, i_infra: false, i_pipes: false, i_mines: true, cu_strike: true, cu_pins: true, cu_faa: true, cu_sites: true, cu_map: true, sea: false, ships: true, nota: false, bases: false},
};
try { const s = JSON.parse(localStorage.getItem('vantage.layers.v6') || 'null'); if (s) Object.assign(S.layers, s); S.theatre = localStorage.getItem('vantage.theatre') || 'ua'; } catch (_) {}
S.layers.asylum = S.theatre === 'uk';
if (['eu', 'na'].includes(S.theatre)) S.theatre = 'world';
if (S.theatre === 'sea') S.theatre = 'iran';
for (const k of ['w_inc', 'w_wire', 'w_news', 'i_sites', 'i_mines']) if (S.layers[k] === undefined) S.layers[k] = true;
// countries are plain and clickable by default; colouring is a switch (one-time reset of the old default)
try { if (!localStorage.getItem('vantage.ctryv2')) { S.layers.w_ctry = false; localStorage.setItem('vantage.ctryv2', '1'); } } catch (_) { S.layers.w_ctry = false; }
// planes, ships, airspace and bases came in switched on for everyone once; after that the switches are the reader's own
try { if (!localStorage.getItem('northstar.sky1')) { for (const k of ['mil', 'sea', 'ships', 'nota', 'bases']) S.layers[k] = true; localStorage.setItem('northstar.sky1', '1'); } } catch (_) {}
// the left side shows either the front page (latest headline, "nopanel") or the panel (feed, countries, layers)
const isPhone = () => innerWidth <= 900;
document.body.classList.toggle('nopanel', (() => { try { return isPhone() || localStorage.getItem('northstar.panel') !== '1'; } catch (_) { return true; } })());
function setPanel(open) {
  document.body.classList.toggle('nopanel', !open); document.body.classList.remove('tall', 'bare');
  if (!isPhone() && !wall()) try { localStorage.setItem('northstar.panel', open ? '1' : ''); } catch (_) {}
}

// Command view (command.js) runs its own scenes; while it is on, nothing it switches is saved as the reader's own choice
const wall = () => document.body.classList.contains('cmd');
const wallScene = () => wall() ? document.body.dataset.scene || '' : '';
function dayRange() {
  const t = dayNum(todayISO), d = new Date(), dow = (d.getDay() + 6) % 7;
  switch (S.when) {
    case 'today': return [t, t];
    case 'yesterday': return [t - 1, t - 1];
    case 'year': return [dayNum(`${todayISO.slice(0, 4)}-01-01`), t];
    case 'week': return [t - dow, t];
    case 'month': return [t - d.getDate() + 1, t];
    case 'last7': return [t - 6, t];   // Command view: a Monday is not an empty map
    case 'custom': return [S.custom[0] ? dayNum(S.custom[0]) : -Infinity, S.custom[1] ? dayNum(S.custom[1]) : Infinity];
    default: return null;
  }
}
function filtered() {
  if (S.theatre !== 'ua') return {ev: [], un: [], pl: []};
  const L = S.layers, q = S.q, r = dayRange();
  return {
    ev: events.filter(e => L[e.cat] && (e.src !== 'uacm' || L.geo) && (!e.arch || L.archive) && (!q || e.hay.includes(q)) && (!r || (e.dn !== null && e.dn >= r[0] && e.dn <= r[1]))),
    un: units.filter(u => (u.id >= 1e7 ? L.unit2 : L.unit) && (!q || u.hay.includes(q))),
    pl: L.infra ? places.filter(p => !q || p.hay.includes(q)) : [],
  };
}

/* ---------- icons (the source map's own images) ---------- */
const iconSize = (ic, h) => { const s = (D.meta.icons || {})[ic] || [64, 64]; return [Math.round(s[0] / s[1] * h), h]; };
const iconUri = ic => ICONS[ic] || '';
// My Maps draws stock pins anchored at their tip, custom images centred
const isPin = x => x.kind === 'event' || (x.kind === 'infra' && x.type === 'Site');

/* ---------- Google loader: only for the 3D close-up, and only when it is opened (the map itself is basemap.js) ---------- */
function loadGoogle() {
  if (window.google && google.maps && google.maps.importLibrary) return google.maps.importLibrary('maps');
  if (!CFG.GOOGLE_MAPS_KEY) return Promise.reject(new Error('No Google Maps key in config.js'));
  ((g)=>{var h,a,k,p="The Google Maps JavaScript API",c="google",l="importLibrary",q="__ib__",m=document,b=window;b=b[c]||(b[c]={});var d=b.maps||(b.maps={}),r=new Set,e=new URLSearchParams,u=()=>h||(h=new Promise(async(f,n)=>{await (a=m.createElement("script"));e.set("libraries",[...r]+"");for(k in g)e.set(k.replace(/[A-Z]/g,t=>"_"+t[0].toLowerCase()),g[k]);e.set("callback",c+".maps."+q);a.src=`https://maps.${c}apis.com/maps/api/js?`+e;d[q]=f;a.onerror=()=>h=n(Error(p+" could not load."));a.nonce=m.querySelector("script[nonce]")?.nonce||"";m.head.append(a)}));d[l]?console.warn(p+" only loads once. Ignoring:",g):d[l]=(f,...n)=>r.add(f)&&u().then(()=>d[l](f,...n))})({key: CFG.GOOGLE_MAPS_KEY, v: 'weekly'});
  window.gm_authFailure = () => { $('#view3d').hidden = true; toast('The 3D view has reached its Google limit for today.'); };
  return google.maps.importLibrary('maps');
}

/* ---------- report markers: one clear visual language for attacks & happenings ---------- */
const GLYPH = {
  missile: '<path d="M14.5 3.5c3-1 5.5-.5 6 0s1 3 0 6l-7 7-6-6 7-7z"/><path d="M7.5 10.5 4 11l-1 3 4.5-1M13.5 16.5 13 20l-3 1 1-4.5M6 18l-2 2"/>',
  drone: '<circle cx="5.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><path d="M7.5 7.5l3 3M16.5 7.5l-3 3M7.5 16.5l3-3M16.5 16.5l-3-3"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>',
  bomb: '<circle cx="11" cy="14" r="7"/><path d="M16 9l2.5-2.5M18 4.5l1.5-1.5M20.5 7.5 22 6M19 2v1.5"/>',
  artillery: '<path d="M4 20h16M6 20l2-6h8l2 6M9 14l7-9 2 1.5-6 7.5"/>',
  blast: '<path d="M12 2l2 6 6-3-3 6 5 3-6 1 1 7-5-5-5 5 1-7-6-1 5-3-3-6 6 3z"/>',
  flag: '<path d="M5 22V3M5 4h12l-2.5 4L17 12H5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
const REP = {strike: {c: '#ff3b30', lbl: 'Strike'}, ground: {c: '#ffb020', lbl: 'Ground action'}, other: {c: '#2f9bff', lbl: 'Report'}};
const glyphOf = e => e.cat === 'strike' ? (e.st || 'blast') : e.cat === 'ground' ? 'flag' : 'eye';
const SVG_CACHE = new Map();
const svgUri = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
// first-map reports: teardrop pin
function pinUri(cat, glyph, sel) {
  const k = 'p' + cat + glyph + (sel ? 1 : 0); if (SVG_CACHE.has(k)) return SVG_CACHE.get(k);
  const c = REP[cat].c;
  const u = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="96" viewBox="0 0 30 40"><defs><filter id="s" x="-40%" y="-20%" width="180%" height="160%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.3" flood-color="#000" flood-opacity=".6"/></filter><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path filter="url(#s)" d="M15 38.6c-1.2-3-11.6-11.8-11.6-22.1C3.4 9.6 8.6 3.4 15 3.4s11.6 6.2 11.6 13.1c0 10.3-10.4 19.1-11.6 22.1z" fill="${c}" stroke="#fff" stroke-width="${sel ? 2.4 : 1.6}"/><path d="M15 4.6c-5.7 0-10.4 5.4-10.4 11.6 0 1 .1 1.9.3 2.8h20.2c.2-.9.3-1.8.3-2.8C25.4 10 20.7 4.6 15 4.6z" fill="url(#g)"/><g transform="translate(8.3 9.3) scale(.56)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${GLYPH[glyph]}</g></svg>`);
  SVG_CACHE.set(k, u); return u;
}
// second-map geolocations: round badge, ring shows whose position (red: Russian-held, blue: Ukrainian-held)
function badgeUri(cat, glyph, side, sel) {
  const k = 'b' + cat + glyph + side + (sel ? 1 : 0); if (SVG_CACHE.has(k)) return SVG_CACHE.get(k);
  const c = REP[cat].c, ring = side === 'ru' ? '#c62828' : side === 'ua' ? '#1565c0' : '#ffffff';
  const u = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000" flood-opacity=".6"/></filter></defs><circle filter="url(#s)" cx="16" cy="16" r="13" fill="${ring}"/><circle cx="16" cy="16" r="10.2" fill="${c}" stroke="#fff" stroke-width="${sel ? 2.2 : 1.4}"/><g transform="translate(10 10) scale(.5)" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${GLYPH[glyph]}</g></svg>`);
  SVG_CACHE.set(k, u); return u;
}

/* ---------- fortress belt (Ukraine's Donetsk defensive line) ---------- */
const BELT = [
  {id: -1, n: 'Sloviansk', lat: 48.8517, lng: 37.6047}, {id: -2, n: 'Kramatorsk', lat: 48.7389, lng: 37.5844},
  {id: -3, n: 'Druzhkivka', lat: 48.6303, lng: 37.5560}, {id: -4, n: 'Kostiantynivka', lat: 48.5277, lng: 37.7069},
].map(b => ({...b, kind: 'belt'}));
for (const b of BELT) byId.set(b.id, b);
const GOLD = [255, 205, 96];

/* ---------- map: MapLibre basemap (basemap.js) + deck.gl (WebGL) for every feature ---------- */
// soft radial glow, tinted per category (white sprite used as a mask)
const GLOW = svgUri('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".18" stop-color="#fff" stop-opacity=".55"/><stop offset=".45" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="64" cy="64" r="64" fill="url(#g)"/></svg>');
const hex = (h, a = 255) => { const n = parseInt((h || '#888888').slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, a]; };
/* text on the map: solid little plates, and only those that have room. Labels are tried in order of importance and one that
   would touch a label already placed is left out until you zoom in. d: [{p: [lng, lat], t: text, r: rank, dy, must}] */
const worldPx = ([lng, lat], z) => { const k = 256 * 2 ** z, y = Math.sin(lat * Math.PI / 180); return [(lng + 180) / 360 * k, (.5 - Math.log((1 + y) / (1 - y)) / (4 * Math.PI)) * k]; };
function roomFor(labels, z, size = 13) {
  const put = [];
  for (const d of labels.slice().sort((a, b) => (b.must || 0) - (a.must || 0) || b.r - a.r)) {
    const ln = d.t.split('\n'), w = Math.max(...ln.map(t => t.length)) * size * .58 + 18, h = ln.length * size * 1.25 + 10, [x, y] = worldPx(d.p, z), cy = y + (d.dy || 0);
    if (!put.some(q => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - cy) < (q.h + h) / 2)) put.push({x, y: cy, w, h, d});
  }
  return put.map(q => q.d);
}
const labelLayer = (id, data, col = [255, 255, 255, 255]) => new deck.TextLayer({id, data, getPosition: d => d.p, getText: d => d.t, getPixelOffset: d => [0, d.dy || 0], getSize: 13, lineHeight: 1.25, getColor: col, fontWeight: 600,
  fontFamily: FONT, characterSet: 'auto', fontSettings: {fontSize: 48, buffer: 6}, background: true, getBackgroundColor: [13, 19, 34, 235], backgroundPadding: [9, 4], backgroundBorderRadius: 10, updateTriggers: {getText: data.map(d => d.t).join('|')}});
const M = {
  async init() {
    const host = $('#map'); host.innerHTML = '<div id="gmap" style="width:100%;height:100%"></div>';
    this.map = new BASEMAP.Map($('#gmap'), {lat: 48.5, lng: 36.6, zoom: 7});
    await this.map.styled;
    this.overlay = new deck.MapboxOverlay({interleaved: false, layers: [],
      getCursor: ({isHovering}) => isHovering ? 'pointer' : 'grab',
      onClick: info => { if (info.object && info.layer && /^war-/.test(info.layer.id)) { const x = WARS.pick(info.object); if (x.id != null) select(x.id, false); return; } if (info.object && info.layer && info.layer.id === 'brief-pins') { if (info.object.id != null) select(info.object.id, false); return; } if (info.object && info.layer && /^cuba-/.test(info.layer.id)) { if (info.layer.id === 'cuba-pins') setCubaPlace(info.object.k); else select(info.object.id, true); return; } if (info.object && info.layer && /^(geo-fill|reg-fill|quakes|bwt)$/.test(info.layer.id)) { const x = geoPick(info.layer.id, info.object); if (x) { if (x.kind === 'ctry' && S.theatre === 'world' && S.pane !== 'countries' && !S.layers.w_ctry && !econOn()) { S.selected = x.id; renderDetail(x); M.draw(); return; } select(x.id); } return; } if (info.object && info.layer && /^(fires|aircraft|net-dots|gps-cells|sea-ships|base-pins|as-.*|li-.*|cam-.*)$/.test(info.layer.id)) { openLive(info.layer.id, info.object); return; } if (info.object && info.layer && /^ref-/.test(info.layer.id)) { openRef(info.layer.id, info.object); return; } if (info.object && info.layer && info.layer.id === 'news-dots') { setNewsPlace(info.object.k === S.newsPlace ? null : info.object.k); return; } if (info.object && info.object.properties && info.object.properties.id) select(info.object.properties.id, true); else if (info.object && info.object.id !== undefined) select(info.object.id, !['zone'].includes((byId.get(info.object.id) || {}).kind)); else if (info.object && info.layer && info.layer.id === 'front') toast(info.object.n + ': ' + (info.object.d || '')); },
      onHover: info => { if (info.object && info.layer && /^war-/.test(info.layer.id)) { const t = WARS.tip(info.object); if (t) showTip(t, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.layer && info.layer.id === 'brief-pins') return; if (info.object && info.layer && /^cuba-/.test(info.layer.id)) { showTip(cubaTip(info.layer.id, info.object), {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.object && info.layer && /^(geo-fill|reg-fill|quakes|bwt)$/.test(info.layer.id)) { if (info.layer.id === 'geo-fill' && !S.layers.w_ctry && !econOn()) { const x = geoPick(info.layer.id, info.object); if (x) showTip({n: x.n, kind: 'live', sub: DEM.d && DEM.d.data[x.code] ? 'Click for economy, population and government' : 'Click for the economy'}, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } const t = geoTip(info.layer.id, info.object); if (t) showTip(t, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.object && info.layer && /^(fires|aircraft|net-dots|gps-cells|sea-ships|base-pins|as-.*|li-.*|cam-.*)$/.test(info.layer.id)) { showTip(liveTip(info.layer.id, info.object), {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.object && info.layer && /^ref-/.test(info.layer.id)) { const r = refObj(info.layer.id, info.object); if (r) showTip({n: r.n, kind: 'live', sub: [r.tag, r.sub].filter(Boolean).join(' · ')}, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.object && info.layer && info.layer.id === 'news-dots') { showTip({n: info.object.names.length > 1 ? info.object.names.slice(0, 4).join(', ') : info.object.names[0], kind: 'newsplace', cnt: info.object.n}, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); return; } if (info.object && info.object.properties && info.object.properties.id) showTip(byId.get(info.object.properties.id), {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); else if (info.object) showTip(info.object, {clientX: info.x + this.offset().x, clientY: info.y + this.offset().y}); else hideTip(); },
    });
    this.map.gl.addControl(this.overlay);
    fetch('data/borders.json').then(r => r.json()).then(b => { this.borders = b; this.draw(); }).catch(() => {});
    this.zoom = 7;
    this.map.on('moveend', () => { if (S.layers.air || S.layers.gps) LIVE.pollNear(); if (S.layers.sea) setTimeout(seaPoll, 1200); });
    this.map.on('zoom', () => { const z = this.map.getZoom(), oz = this.zoom; this.zoom = z; if (Math.round(oz * 2) !== Math.round(z * 2) || this.band(oz) !== this.band(z) || [3, 3.5, 4, 4.4, 4.5, 4.6, 5, 6, 6.5, 7, 7.5, 8.5, 9].some(t => (oz >= t) !== (z >= t))) this.draw(); $('#btn3d').hidden = z < 10.5; });
  },
  offset() { const r = $('#gmap').getBoundingClientRect(); return {x: r.left, y: r.top}; },
  band(z) { return z < 6 ? 0 : z < 7.5 ? 1 : z < 9 ? 2 : z < 11 ? 3 : 4; },
  data: {pts: []},
  setPoints({ev, un, pl}) { this.data.all = [...pl, ...un].filter(x => x.ic); this.data.reps = ev.filter(e => e.src !== 'uacm'); this.data.geos = ev.filter(e => e.src === 'uacm'); this.draw(); },
  async loadForts() {
    if (this.forts) return;
    toast('Loading fortification lines…', 0);
    try { await loadScript('data/fortifications.js'); } catch (e) { toast('Could not load fortification lines.'); return; }
    this.forts = [];
    for (const g of window.GEO_FORTS || []) { const c = hex(g.col), w = +g.w || 1.2; for (const l of g.lines) this.forts.push({p: l, c, w}); }
    toast(this.zoom < 8.5 ? 'Fortification lines appear when you zoom in closer.' : '');
    this.draw();
  },
  // Command view empties the map's own layers while the camera flies, so nothing is rebuilt mid-move
  hold(on) { if (!this.overlay || this.held === on) return; this.held = on; if (on) this.overlay.setProps({layers: []}); else this.draw(); },
  settled() { const m = this.overlay && this.overlay._deck && this.overlay._deck.layerManager; return !m || m.getLayers().every(l => l.isLoaded); },
  draw() {
    if (!this.overlay || this.held) return;
    this.naming = false;
    if (wallScene() === 'brief') { this.overlay.setProps({layers: reelLayers(this.band(this.zoom))}); this.nameCountries(false); return; }
    const b = this.band(this.zoom), sel = S.selected, L = S.layers;
    const sizeOf = d => { const base = d.kind === 'event' || d.type === 'Site' ? [18, 24, 28, 32, 34][b] : d.kind === 'unit' ? (d.id >= 1e7 ? [14, 14, 18, 24, 30][b] : [14, 22, 28, 34, 40][b]) : [12, 18, 22, 26, 30][b]; return d.id === sel ? base * 1.45 : base; };
    const UA = S.theatre === 'ua';
    const layers = UA ? [
      new deck.PolygonLayer({id: 'zones', data: zones.filter(z => L['z_' + z.g]), getPolygon: d => d.c, pickable: true,
        getFillColor: d => hex(d.col, Math.round((d.id === sel ? Math.min(.75, d.a + .25) : d.a) * 255)),
        getLineColor: d => d.id === sel ? [255, 255, 255, 255] : hex(d.col), getLineWidth: d => d.id === sel ? 3 : 1.2, lineWidthUnits: 'pixels',
        updateTriggers: {getFillColor: sel, getLineColor: sel, getLineWidth: sel}}),
      L.lines && new deck.PathLayer({id: 'infra-lines', data: lines, getPath: d => d.line, getColor: d => hex(d.col), getWidth: d => +d.w || 1.2, widthUnits: 'pixels'}),
      L.forts && this.forts && this.zoom >= 8.5 && new deck.PathLayer({id: 'forts', data: this.forts, getPath: d => d.p, getColor: d => d.c, getWidth: d => d.w, widthUnits: 'pixels', capRounded: true, jointRounded: true}),
      L.belt && new deck.PathLayer({id: 'belt-line', data: [{p: BELT.map(c => [c.lng, c.lat])}], getPath: d => d.p, getColor: [...GOLD, 200], getWidth: 2, widthUnits: 'pixels',
        getDashArray: [6, 5], dashJustified: true, extensions: [new deck.PathStyleExtension({dash: true})]}),
      L.belt && new deck.ScatterplotLayer({id: 'belt-glow', data: BELT, getPosition: d => [d.lng, d.lat], getRadius: 9000, radiusMinPixels: 18,
        getFillColor: [...GOLD, 28], stroked: false}),
      L.belt && new deck.ScatterplotLayer({id: 'belt-ring', data: BELT, getPosition: d => [d.lng, d.lat], getRadius: 6500, radiusMinPixels: 12, pickable: true,
        filled: true, getFillColor: d => d.id === sel ? [...GOLD, 70] : [...GOLD, 22], stroked: true, getLineColor: [...GOLD, 255], getLineWidth: d => d.id === sel ? 3.5 : 2.2, lineWidthUnits: 'pixels',
        updateTriggers: {getFillColor: sel, getLineWidth: sel}}),
      L.belt && this.zoom >= 6.5 && labelLayer('belt-label', roomFor(BELT.map((d, i) => ({p: [d.lng, d.lat], t: d.n, r: -i, dy: -28, must: d.id === sel})), this.zoom), [...GOLD, 255]),
      L.front && new deck.PathLayer({id: 'front-glow', data: D.front || [], getPath: d => d.c, getColor: [255, 70, 60, 70], getWidth: 9, widthUnits: 'pixels', capRounded: true, jointRounded: true}),
      L.front && new deck.PathLayer({id: 'front', data: D.front || [], getPath: d => d.c, getColor: [255, 72, 58, 255], getWidth: 2.6, widthUnits: 'pixels', capRounded: true, jointRounded: true, pickable: true}),
      new deck.IconLayer({id: 'icons', data: (this.data.all || []).filter(d => !(d.kind === 'unit' && d.id >= 1e7) || b >= 2 || S.q), pickable: true, sizeUnits: 'pixels', alphaCutoff: .05,
        getPosition: d => [d.lng, d.lat],
        getIcon: d => { const s = (D.meta.icons || {})[d.ic] || [64, 64]; return {id: 'i' + d.ic, url: iconUri(d.ic), width: s[0], height: s[1], anchorY: d.type === 'Site' ? s[1] : s[1] / 2}; },
        getSize: sizeOf, updateTriggers: {getSize: [b, sel]}}),
      // recent happenings (last 3 days) get a soft halo so new activity stands out
      new deck.IconLayer({id: 'recent-halo', data: [...(this.data.reps || []), ...(this.data.geos || [])].filter(e => e.dn !== null && e.dn >= dayNum(todayISO) - 2),
        getPosition: d => [d.lng, d.lat], sizeUnits: 'pixels', getIcon: () => ({id: 'glow', url: GLOW, width: 128, height: 128, mask: true}),
        getSize: d => [44, 54, 64, 74, 84][b] * (d.dn >= dayNum(todayISO) - 1 ? 1 : .75), getColor: d => hex(REP[d.cat].c, d.dn >= dayNum(todayISO) - 1 ? 210 : 140), updateTriggers: {getSize: b}}),
      new deck.IconLayer({id: 'geos', data: this.data.geos || [], pickable: true, sizeUnits: 'pixels',
        getPosition: d => [d.lng, d.lat], getIcon: d => ({id: 'b' + d.cat + glyphOf(d) + d.side + (d.id === sel ? 1 : 0), url: badgeUri(d.cat, glyphOf(d), d.side, d.id === sel), width: 64, height: 64}),
        getSize: d => d.id === sel ? 30 : [11, 14, 17, 21, 24][b], updateTriggers: {getIcon: sel, getSize: [b, sel]}}),
      new deck.IconLayer({id: 'reports', data: this.data.reps || [], pickable: true, sizeUnits: 'pixels',
        getPosition: d => [d.lng, d.lat], getIcon: d => ({id: 'p' + d.cat + glyphOf(d) + (d.id === sel ? 1 : 0), url: pinUri(d.cat, glyphOf(d), d.id === sel), width: 72, height: 96, anchorY: 96}),
        getSize: d => d.id === sel ? 46 : [20, 25, 30, 34, 36][b], updateTriggers: {getIcon: sel, getSize: [b, sel]}}),
    ] : [];
    if (S.theatre === 'uk' && ASY.fc && S.layers.asylum) layers.push(this.asyLayer(sel));
    layers.push(...refLayers(sel));
    if (S.theatre === 'world' && S.layers.w_wire && WIRE.items) {
      const Wd = wireOnMap();
      layers.push(new deck.IconLayer({id: 'wire-pins', data: Wd, pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat],
        getIcon: () => ({id: 'wire', url: WIRE_ICON, width: 64, height: 64}), getSize: d => d.id === sel ? 34 : 24, updateTriggers: {getSize: sel}}));
    }
    if (INC.items && (S.theatre === 'iran' || (S.theatre === 'world' && S.layers.w_inc))) {
      const D_ = incFiltered(S.theatre === 'iran' ? 'ir' : 'w'), T0 = dayNum(todayISO);
      layers.push(new deck.IconLayer({id: 'inc-halo', data: D_.filter(a => a.dn != null && a.dn >= T0 - 2), getPosition: d => [d.lng, d.lat], sizeUnits: 'pixels',
        getIcon: () => ({id: 'glow', url: GLOW, width: 128, height: 128, mask: true}), getSize: d => d.dn >= T0 - 1 ? 46 : 34, getColor: d => hex(incT(d).hex, d.dn >= T0 - 1 ? 200 : 130)}));
      const withIc = INC.ic ? D_.filter(d => (d._ic = d._ic !== undefined ? d._ic : s2Icon(d.s === 'dto' ? 'usk' : d.s, d.s === 'dto' ? 'ChemicalWeaponsAttack' : d.tr))) : [], noIc = INC.ic ? D_.filter(d => !d._ic) : D_, zf = this.zoom < 5 ? .62 : this.zoom < 7 ? .8 : 1;
      // a soft colour disc under each symbol tells apart types that share one (S2 uses the same symbol for US and Iranian strikes)
      if (withIc.length) layers.push(new deck.ScatterplotLayer({id: 'inc-under', data: withIc, getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: d => Math.max(7, Math.min(17, d._ic[1] * zf * .5)), getFillColor: d => hex(incT(d).hex, 120), stroked: false, updateTriggers: {getRadius: zf}}));
      if (withIc.length) layers.push(new deck.IconLayer({id: 'inc-icons', data: withIc, pickable: true, sizeUnits: 'pixels', alphaCutoff: .05, getPosition: d => [d.lng, d.lat],
        getIcon: d => s2Def(d._ic[0]), getSize: d => Math.max(13, Math.min(34, d._ic[1] * zf)) * (d.id === sel ? 1.45 : 1), updateTriggers: {getSize: [sel, zf]}}));
      if (withIc.some(d => d.id === sel)) layers.push(new deck.ScatterplotLayer({id: 'inc-selring', data: withIc.filter(d => d.id === sel), getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 22, filled: false, stroked: true, getLineColor: [255, 255, 255, 235], getLineWidth: 2, lineWidthUnits: 'pixels'}));
      layers.push(new deck.ScatterplotLayer({id: 'inc-dots', data: noIc, pickable: true, getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels',
        getRadius: d => d.id === sel ? 9 : d.k ? Math.min(8, 4.5 + Math.sqrt(d.k)) : 4.5, getFillColor: d => hex(incT(d).hex, 240), stroked: true,
        getLineColor: d => d.id === sel ? [255, 255, 255, 255] : [255, 255, 255, 190], getLineWidth: d => d.id === sel ? 2.6 : 1.1, lineWidthUnits: 'pixels', updateTriggers: {getRadius: sel, getLineColor: sel, getLineWidth: sel}}));
    }
    if (S.theatre === 'world' && S.layers.w_news && NEWS.places) {
      buildNewsPlaces(); const P = newsPins(), act = S.newsPlace;
      layers.push(new deck.IconLayer({id: 'news-dots', data: P, pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat],
        getIcon: d => newsPinIcon(d.n, d.k === act), getSize: d => newsPinIcon(d.n, d.k === act).height / NP_SCALE, updateTriggers: {getIcon: act, getSize: act}}));
    }
    if (S.theatre === 'cuba') layers.push(...cubaLayers(sel));
    layers.push(...geoLayers(sel));
    layers.push(...liveLayers(sel, b)); renderDock();
    { const sx = sel != null ? byId.get(sel) : null;
      if (sx && Number.isFinite(sx.lat) && !['ctry', 'fed', 'region', 'zone', 'wirerep', 'brief', 'asylum', 'net', 'gps', 'notam', 'base'].includes(sx.kind) && !(sx.kind === 'war' && sx.wt !== 'pt') && !((sx.kind === 'news' || sx.kind === 'wire' || isCu(sx)) && !sx.placed)) {
        layers.push(new deck.ScatterplotLayer({id: 'sel-glow', data: [sx], getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 30, getFillColor: [233, 196, 111, 46], stroked: false}));
        layers.push(new deck.ScatterplotLayer({id: 'sel-ring', data: [sx], getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 21, filled: false, stroked: true, getLineColor: [248, 222, 160, 255], getLineWidth: 2.4, lineWidthUnits: 'pixels'}));
        layers.push(new deck.ScatterplotLayer({id: 'sel-ring2', data: [sx], getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 26, filled: false, stroked: true, getLineColor: [248, 222, 160, 90], getLineWidth: 1, lineWidthUnits: 'pixels'}));
      } }
    if (powerOn()) layers.splice(0, layers.length, ...POWER.layers());
    else if (warsOn()) layers.splice(0, layers.length, ...WARS.layers(sel), ...layers.filter(l => l && /^(fires|aircraft|net-|gps-|sea-|as-|base-|lv-|sel-)/.test(l.id)));
    // Command view's Air and sea scene: only craft, airspace and bases
    else if (wallScene() === 'sky') layers.splice(0, layers.length, ...layers.filter(l => l && /^(aircraft|sea-|as-|base-|lv-|sel-)/.test(l.id)));
    // its World scene leaves them to that one, so the headlines stay readable
    else if (wallScene() === 'world') layers.splice(0, layers.length, ...layers.filter(l => l && !/^(aircraft|sea-|as-|lv-|li-)/.test(l.id)));
    // and its Economy scene: only the coloured countries
    else if (wallScene() === 'econ') layers.splice(0, layers.length, ...layers.filter(l => l && /^(geo-|ctry|lead|econ)/.test(l.id)));
    // areas under places, places under what happened, so a pin always takes its own click
    { const pr = l => !l ? 9 : l.id === 'geo-veil' ? 0 : l.id === 'geo-fill' ? 1 : /^geo-sel/.test(l.id) ? 2 : /^war-(out|areas|lines)/.test(l.id) ? 2.2 : /^(as-|li-area)/.test(l.id) ? 2.4 : /^cam-/.test(l.id) ? 2.45 : l.id === 'li-pins' ? 2.5 : l.id === 'base-pins' ? 2.6 : 3; layers.sort((a, b) => pr(a) - pr(b)); }
    if (S.layers.borders && this.borders) {
      const bl = [
        new deck.PathLayer({id: 'borders-shadow', data: this.borders, getPath: d => d, getColor: [6, 8, 11, S.theatre === 'world' ? 70 : 150], getWidth: S.theatre === 'world' ? 2 : 3.4, widthUnits: 'pixels', jointRounded: true, capRounded: true}),
        new deck.PathLayer({id: 'borders', data: this.borders, getPath: d => d, getColor: [255, 255, 255, S.theatre === 'world' ? 120 : 215], getWidth: S.theatre === 'world' ? .8 : 1.3, widthUnits: 'pixels', jointRounded: true, capRounded: true}),
      ];
      const at = layers.findIndex(l => l && /^(zones|asylum|geo-sel|geo-fill|reg-fill)$/.test(l.id));
      layers.splice(at >= 0 ? at + 1 : 0, 0, ...bl);
    }
    // the economy lens keeps the news and incidents visible but steps them back behind the country colours
    if (econOn()) for (let i = 0; i < layers.length; i++) { const l = layers[i]; if (l && /^(news-dots|wire-pins|inc-|ref-|bwt$|aircraft|sea-|as-|base-|lv-)/.test(l.id)) layers[i] = l.clone({opacity: .2}); }
    // satellite pictures are toned down to deep navy so the reports stand out; less so close in, where the picture itself matters
    if (S.basemap === 'sat') layers.unshift(new deck.SolidPolygonLayer({id: 'shade', data: (wall() ? [-540, -450, -360, -270, -180, -90, 0, 90, 180, 270, 360, 450] : [-180, -90, 0, 90]).map(x => [[x, -85], [x + 90, -85], [x + 90, 85], [x, 85]]), getPolygon: d => d, getFillColor: [3, 9, 27, [128, 118, 104, 84, 56][b]], updateTriggers: {getFillColor: b}}));
    this.overlay.setProps({layers: layers.filter(Boolean)});
    this.nameCountries(this.naming);
  },
  asyLayer(sel) {
    return new deck.GeoJsonLayer({id: 'asylum', data: ASY.fc, pickable: true, stroked: true, filled: true,
      getFillColor: f => f.properties.id === sel ? [255, 255, 255, 120] : ASY.color(asyRate(byId.get(f.properties.id))), getLineColor: f => f.properties.id === sel ? [255, 255, 255, 255] : [255, 255, 255, 70],
      getLineWidth: f => f.properties.id === sel ? 2.5 : .6, lineWidthUnits: 'pixels', updateTriggers: {getFillColor: [sel, S.asyMode], getLineColor: sel, getLineWidth: sel}});
  },
  renderStatic() { if (S.layers.forts) this.loadForts(); this.draw(); },
  restyle() { this.draw(); },
  render(f) { this.setPoints(f); },
  flyTo(x) { if (x.kind === 'war' && x.wt !== 'pt') { const wide = innerWidth > 1200; this.map.gl.fitBounds(WARS.box(x), {padding: isPhone() ? {top: 110, left: 30, right: 30, bottom: innerHeight * .5} : {top: 120, bottom: 130, left: 470, right: wide ? 470 : 60}, maxZoom: 12, duration: 1200}); return; } if (isCu(x)) { if (!x.placed && x.kind !== 'cufaa') return; this.map.panTo({lat: x.lat, lng: x.lng}); const z = {custrike: cuMapPins() ? 15.5 : 13, cupin: 16, cusite: 10, cufaa: 6.5, cuba: 8.5}[x.kind]; if (x.kind === 'cufaa' || this.map.getZoom() < z - .3) setTimeout(() => this.map.setZoom(z), 320); return; } if (x.kind === 'brief' || x.kind === 'wirerep' || ((x.kind === 'wire' || x.kind === 'news') && !x.placed)) return; if (['ctry', 'fed', 'region', 'quake', 'bwt'].includes(x.kind)) { this.map.panTo({lat: x.lat, lng: x.lng}); const z = x.kind === 'quake' ? 6 : x.kind === 'bwt' ? 9 : ['RU', 'US', 'CA'].includes(x.code) || x.kind === 'fed' ? 3.4 : x.kind === 'region' ? 5 : 5.2; if (Math.abs(this.map.getZoom() - z) > 1.2) setTimeout(() => this.map.setZoom(z), 300); return; } this.map.panTo({lat: x.lat, lng: x.lng}); const zin = z => { if (this.map.getZoom() < z - .3) setTimeout(() => this.map.setZoom(z), 320); }; if (x.kind === 'wire' || x.kind === 'news') { zin(8.5); return; } if (x.kind === 'inc') { zin(8.5); return; } if (x.kind === 'ref') { zin(['cable', 'tx', 'pipe', 'mine'].includes(x.rk) ? 6.5 : 9.5); return; } if (x.kind === 'fire') { zin(9.5); return; } const z = x.kind === 'asylum' ? 8 : 11; if (this.map.getZoom() < z - 1) setTimeout(() => this.map.setZoom(z), 300); },
  // the left column covers part of the map, so the view is centred in what is left of it
  jump(lat, lng, zoom) { this.map.jumpTo({lat, lng, zoom}, !isPhone() && !document.body.classList.contains('bare') ? -210 : 0); },
  setBasemap(b) { this.map.setLook({sat: 'sat', map: 'map'}[b] || 'dark'); document.body.dataset.basemap = b; this.draw(); },
  // while our own country labels are on the map, the basemap's country names step aside so the two never print over each other
  nameCountries(on) { if (!this.map || !!on === !!this.ownNames) return; this.ownNames = !!on; this.map.setCountryNames(!on); },
};

/* ---------- 3D close-up (Google photorealistic 3D) ---------- */
async function open3D() {
  const c = M.map.getCenter(), box = $('#view3d');
  box.hidden = false; box.querySelector('.v3dmap').innerHTML = '';
  try {
    await loadGoogle();
    const lib = await google.maps.importLibrary('maps3d'), {PinElement} = await google.maps.importLibrary('marker');
    const m = new lib.Map3DElement({center: {lat: c.lat, lng: c.lng, altitude: 0}, range: 4500, tilt: 62, heading: 0, mode: 'HYBRID', defaultUIDisabled: true});
    box.querySelector('.v3dmap').append(m);
    const near = S.list.filter(e => Math.abs(e.lat - c.lat) < .25 && Math.abs(e.lng - c.lng) < .35).slice(0, 150);
    const C = {strike: '#ff5d4f', ground: '#f7b844', other: '#2f8fe0'};
    for (const e of near) {
      const mk = new lib.Marker3DInteractiveElement({position: {lat: e.lat, lng: e.lng}, altitudeMode: 'CLAMP_TO_GROUND', title: e.n});
      mk.append(new PinElement({background: C[e.cat], borderColor: '#fff', glyphColor: '#fff', scale: .9}));
      mk.addEventListener('gmp-click', () => select(e.id));
      m.append(mk);
    }
    setTimeout(() => m.flyCameraAround?.({camera: {center: {lat: c.lat, lng: c.lng, altitude: 0}, range: 4500, tilt: 62, heading: 0}, durationMillis: 40000, rounds: 1}), 1200);
  } catch (err) { box.hidden = true; toast('3D view is not available for this key.'); }
}
$('#btn3d').onclick = open3D;
$('#close3d').onclick = () => { $('#view3d').hidden = true; $('#view3d .v3dmap').innerHTML = ''; };

/* ---------- refresh ---------- */
let raf = 0, ready = false;
function refresh(now) {
  if (!now) { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => refresh(true)); return; }
  const f = filtered();
  S.list = [...f.ev].sort((a, b) => (b.dn ?? -1) - (a.dn ?? -1) || b.id - a.id);
  if (ready) M.render(f);
  renderTheatre(f); homeRender();
}
function renderTheatre(f) {
  if (S.theatre === 'uk') { renderUK(); return; }
  if (S.theatre === 'news') { newsTab().render(); return; }
  if (S.theatre === 'world') { renderWorld(); return; }
  if (S.theatre === 'iran') { renderIran(); return; }
  if (S.theatre === 'cuba') { renderCuba(); return; }
  if (S.theatre === 'eu') { renderEU(); return; }
  if (S.theatre === 'na') { renderNA(); return; }
  setStats([[f.ev.length, 'Reports'], [f.ev.filter(e => e.cat === 'strike').length, 'Strikes'], [f.ev.filter(e => e.cat === 'ground').length, 'Ground']]);
  $('#feedTitle').textContent = 'Reports';
  renderFeed();
}

// three headline counts for the figures views (UK census, economy lens), shown on the front page
function setStats(a) {
  S.stats = a.filter(([, l]) => l).map(([v, l]) => [typeof v === 'number' ? Math.round(v).toLocaleString() : v, l]);
  if (typeof kpiSoon === 'function') kpiSoon();
}
function renderUK() {
  $('#feedTitle').textContent = 'Councils';
  if (!ASY.fc) { $('#feed').innerHTML = '<div class="empty">Loading Census 2021 figures…</div>'; setStats([['–', 'White British'], ['–', 'Under 50%'], ['–', 'Councils']]); return; }
  const all = ASY.list, q = S.q, L = q ? all.filter(z => z.hay.includes(q)) : all;
  const pop = all.reduce((s, z) => s + z.pop, 0), wbn = all.reduce((s, z) => s + (z.g['White British'] || 0), 0);
  setStats([[(wbn / pop * 100).toFixed(1) + '%', 'White British (E&W)'], [all.filter(z => z.wb < 50).length, 'Councils under 50%'], [all.length, 'Councils']]);
  $('#feedCount').textContent = 'Lowest White British share first';
  $('#feed').innerHTML = L.slice(0, S.feedLimit).map(z => `<button class="item council${z.id === S.selected ? ' sel' : ''}" data-id="${z.id}"><span class="wd rank"><b>${all.indexOf(z) + 1}</b></span><span><span class="t">${esc(z.n)}</span><span class="m"><span class="c-asy">${z.wb.toFixed(1)}% White British</span><span>·</span><span>${Math.round(z.pop).toLocaleString()} residents</span></span><i class="cbar" style="width:${Math.min(100, z.wb)}%;background:rgb(${ASY.color(z.wb).slice(0, 3).join(',')})"></i></span></button>`).join('')
    + (L.length > S.feedLimit ? '<button class="more" id="moreBtn">Show more</button>' : '') || '<div class="empty">No councils match.</div>';
}

/* ---------- weather: Open-Meteo forecasts (free, no key) ---------- */
const WMO = {0: ['Clear', '☀'], 1: ['Mainly clear', '🌤'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁'], 45: ['Fog', '🌫'], 48: ['Freezing fog', '🌫'], 51: ['Light drizzle', '🌦'], 53: ['Drizzle', '🌦'], 55: ['Heavy drizzle', '🌧'],
  56: ['Freezing drizzle', '🌧'], 57: ['Freezing drizzle', '🌧'], 61: ['Light rain', '🌦'], 63: ['Rain', '🌧'], 65: ['Heavy rain', '🌧'], 66: ['Freezing rain', '🌧'], 67: ['Freezing rain', '🌧'],
  71: ['Light snow', '🌨'], 73: ['Snow', '🌨'], 75: ['Heavy snow', '❄'], 77: ['Snow grains', '🌨'], 80: ['Rain showers', '🌦'], 81: ['Rain showers', '🌧'], 82: ['Violent showers', '⛈'],
  85: ['Snow showers', '🌨'], 86: ['Snow showers', '❄'], 95: ['Thunderstorm', '⛈'], 96: ['Thunderstorm, hail', '⛈'], 99: ['Thunderstorm, hail', '⛈']};
async function showForecast(lat, lng) {
  const id = -900000; S.selected = null;
  const base = {id, kind: 'wx', lat, lng, n: 'Weather'};
  byId.set(id, base); renderDetail({...base, loading: true});
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,visibility,precipitation&hourly=temperature_2m,precipitation_probability,weather_code&forecast_hours=24&timezone=auto&wind_speed_unit=kmh`;
    const w = await (await fetch(u)).json();
    let place = '';
    try { const g = await (await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`)).json(); place = [g.city || g.locality, g.countryName].filter(Boolean).join(', '); } catch (_) {}
    renderDetail({...base, w, place});
  } catch (e) { renderDetail({...base, err: true}); }
}

/* ---------- live overlays: fires (NASA FIRMS), aircraft (adsb.lol via relay), GPS interference, internet outages (IODA) ---------- */
const RELAY = 'https://vantage-relay.peppethefroggo.workers.dev';
// Pavle, 2 Jan 2027: no wildfires "for the time being". The satellites see heat, not its cause, so the heat layer stays only in the two war tabs, where it is a trace of strikes.
// To bring wildfires back: true here, in incidents/adapters/nws.js and in tools/headline.py.
const WILDFIRES = false, heatTab = () => WILDFIRES || S.theatre === 'ua' || S.theatre === 'iran';
const LIVE = {fires: null, near: new Map(), mil: new Map(), net: null, countries: null, timers: {}};
const isMil = a => (a.dbFlags & 1) === 1;
LIVE.pollNear = async function () {
  if (!ready) return;
  const [lat, lng] = viewCentre();
  const key = lat.toFixed(1) + lng.toFixed(1);
  if (this._lastNear && this._lastNear.key === key && Date.now() - this._lastNear.t < 9000) return;
  this._lastNear = {key, t: Date.now()};
  try {
    const j = await getJSON(`${RELAY}/v2/lat/${lat.toFixed(3)}/lon/${lng.toFixed(3)}/dist/250`);
    this.near = acList(j); setLive('air', 'ok'); setLive('gps', 'ok'); M.draw(); acRefresh();
  } catch (e) { this._lastNear = null; setLive('air', 'err'); }
};
LIVE.pollMil = async function () {
  try { const j = await getJSON(`${RELAY}/v2/mil`); this.mil = acList(j); setLive('mil', 'ok'); M.draw(); acRefresh(); kpiSoon(); }
  catch (e) { setLive('mil', 'err'); }
};
// fetch JSON, retrying once on a hiccup
async function getJSON(u) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { if (i) throw e; await new Promise(r => setTimeout(r, 1500)); }
  }
}
LIVE.state = {};
function setLive(k, st) { LIVE.state[k] = st; renderDock(); }
const kfmt = n => n >= 1e4 ? Math.round(n / 1e3) + 'k' : n >= 1e3 ? (n / 1e3).toFixed(1).replace('.0', '') + 'k' : String(n);
function renderDock() {
  const cnt = {fires: LIVE.fires && LIVE.fires.length, air: LIVE.near.size, mil: LIVE.mil.size, gps: S.layers.gps ? gpsCells().filter(c => c.pct > 2).length : 0, net: LIVE.net && LIVE.net.length, sea: SEA.at ? navyIn().length : null, nota: SKY.notes ? notesNow().length + warnsNow().length : null};
  const why = {err: 'Feed unreachable, retrying automatically', load: 'Loading…'};
  document.querySelectorAll('#dock button[data-k]').forEach(b => {
    const k = b.dataset.k, on = !!S.layers[k], st = on ? (LIVE.state[k] || 'ok') : '';
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.dataset.st = st;
    const c = b.querySelector('.dc'); if (c) c.textContent = on && st === 'ok' && cnt[k] != null ? kfmt(cnt[k] || 0) : '';
    if (!b.dataset.t0) b.dataset.t0 = b.title;
    b.title = b.dataset.t0 + (why[st] ? ' · ' + why[st] : '');
  });
}
async function liveToggle(k) {
  if (S.layers[k] && k !== 'borders') setLive(k, 'load'); else renderDock();
  const on = S.layers[k], T = LIVE.timers;
  skyToggle(k);
  if (k === 'fires' && on && !LIVE.fires) { try { await loadData('fires.js'); LIVE.fires = (window.GEO_FIRES || {}).pts || []; } catch (e) { LIVE.fires = null; setLive('fires', 'err'); } }
  if (k === 'fires' && LIVE.fires) setLive('fires', 'ok');
  if (k === 'gps' && S.layers.gps) setLive('gps', 'ok');
  if (k === 'air' || k === 'gps') { clearInterval(T.near); if (S.layers.air || S.layers.gps) { LIVE._lastNear = null; LIVE.pollNear(); T.near = setInterval(() => LIVE.pollNear(), 12000); } else LIVE.near = new Map(); }
  if (k === 'mil' || k === 'gps') { clearInterval(T.mil); if (S.layers.mil || S.layers.gps) { LIVE.pollMil(); T.mil = setInterval(() => LIVE.pollMil(), 30000); } else LIVE.mil = new Map(); }
  if (k === 'net' && on && !LIVE.net) {
    try {
      if (!LIVE.countries) LIVE.countries = await (await fetch('data/countries.json')).json();
      const now = Math.floor(Date.now() / 1000);
      const j = await (await fetch(`https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?from=${now - 86400}&until=${now}&entityType=country&limit=500`)).json();
      const by = new Map();
      for (const e of j.data || []) {
        if (e.datasource === 'merit-nt') continue; const cc = (e.location || '').split('/')[1], pos = LIVE.countries[cc]; if (!pos) continue;
        const o = by.get(cc) || {cc, name: e.location_name, lat: pos[0], lng: pos[1], score: 0, ev: []};
        o.score = Math.max(o.score, e.score || 0); o.ev.push(e); by.set(cc, o);
      }
      LIVE.net = [...by.values()].sort((a, b) => b.score - a.score).slice(0, 30);
    } catch (e) { LIVE.net = null; setLive('net', 'err'); }
  }
  if (k === 'net' && LIVE.net) setLive('net', 'ok');
  if (k === 'net' && S.layers.net && !LIVE.timers.net) LIVE.timers.net = setInterval(() => { if (S.layers.net) { LIVE.net = null; liveToggle('net'); } }, 15 * 6e4);
  if (ready) M.draw();
}
function gpsCells() {
  const cells = new Map();
  for (const a of [...LIVE.near.values(), ...LIVE.mil.values()]) {
        const k = Math.floor(a.lat) + ':' + Math.floor(a.lon), c = cells.get(k) || {lat: Math.floor(a.lat), lng: Math.floor(a.lon), n: 0, bad: 0};
    if (a.nic == null) continue; c.n++; if (a.nic < 7) c.bad++; cells.set(k, c);
  }
  return [...cells.values()].filter(c => c.n >= 3).map(c => ({...c, pct: c.bad / c.n * 100}));
}
function liveLayers(sel, b) {
  const L = S.layers, out = [];
  if (L.gps) out.push(new deck.PolygonLayer({id: 'gps-cells', data: gpsCells(), pickable: true, getPolygon: c => [[c.lng, c.lat], [c.lng + 1, c.lat], [c.lng + 1, c.lat + 1], [c.lng, c.lat + 1]],
    getFillColor: c => c.pct > 10 ? [255, 59, 48, 110] : c.pct > 2 ? [255, 196, 0, 95] : [52, 199, 89, 60], getLineColor: [255, 255, 255, 60], getLineWidth: .6, lineWidthUnits: 'pixels'}));
  if (L.net && LIVE.net) out.push(new deck.ScatterplotLayer({id: 'net-dots', data: LIVE.net, pickable: true, getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels',
    getRadius: d => 8 + Math.min(22, Math.log10(1 + d.score) * 3.2), getFillColor: [175, 82, 222, 150], stroked: true, getLineColor: [230, 200, 255, 255], getLineWidth: 1.6, lineWidthUnits: 'pixels'}));
  if (L.fires && LIVE.fires && heatTab()) {
    const now = Date.now();
    out.push(new deck.ScatterplotLayer({id: 'fires', data: LIVE.fires, pickable: true, getPosition: p => [p[1], p[0]], radiusUnits: 'pixels',
      getRadius: p => Math.min(14, 2.5 + Math.sqrt(p[2]) * .7) * (b >= 3 ? 1.3 : 1),
      getFillColor: p => (now - new Date(p[4])) < 12 * 3600e3 ? [255, 214, 10, 235] : [255, 120, 30, 190], stroked: true, getLineColor: [40, 10, 0, 200], getLineWidth: .8, lineWidthUnits: 'pixels'}));
  }
  out.push(...skyLayers(sel));
  return out;
}
function liveTip(id, o) {
  if (id === 'fires') return {n: 'Heat detected', kind: 'live', sub: `${new Date(o[4]).toUTCString().slice(5, 22)} UTC · ${o[2]} MW`};
  if (SKY_ID.test(id)) return skyTip(id, o);
  if (id === 'aircraft') return {n: acName(o), kind: 'live', sub: [acRole(o), acCall(o), acAlt(o)].join(' · ')};
  if (id === 'net-dots') return {n: o.name, kind: 'live', sub: `Internet outage · ${o.ev.length} signal${o.ev.length > 1 ? 's' : ''}`};
  return {n: 'GPS interference', kind: 'live', sub: `${Math.round(o.pct)}% of ${o.n} aircraft degraded`};
}
function openLive(id, o) {
  if (id === 'li-sum') { hideTip(); M.map.gl.flyTo({center: o.p, zoom: 10.2, duration: 1600}); return; }
  let x; SKY.follow = false; LIVE.sel = SEA.sel = null; hideTip();
  if (SKY_ID.test(id)) x = skyOpen(id, o);
  if (id === 'fires') x = {id: -800001, kind: 'fire', lat: o[0], lng: o[1], frp: o[2], conf: o[3], at: o[4], sat: o[5], dn_: o[6]};
  if (id === 'aircraft') { LIVE.sel = o.hex; x = {id: -800002, kind: 'ac', lat: o.lat, lng: o.lon, a: o, typed: !!SKY.types, owned: !!SKY.owner.get(o.hex), n: acName(o)}; }
  if (id === 'net-dots') x = {id: -800003, kind: 'net', lat: o.lat, lng: o.lng, o};
  if (id === 'gps-cells') x = {id: -800004, kind: 'gps', lat: o.lat + .5, lng: o.lng + .5, o};
  byId.set(x.id, x); S.selected = x.id; renderDetail(x); if (ready) { M.draw(); if (x.kind === 'fire') M.flyTo(x); else if (!['notam', 'base', 'ship', 'ac', 'li', 'cam'].includes(x.kind)) M.map.panTo({lat: x.lat, lng: x.lng}); }
}

/* ---------- air, sea, airspace and forces ----------
   Aircraft: adsb.lol through the relay (military worldwide, all traffic near the map centre). Ships: Open Waters AIS, asked straight from
   the browser and never stored, as its terms require. Airspace: data/airspace.json and data/sua.json (tools/build_airspace.py).
   Bases: data/bases.json (tools/build_bases.py). Nothing here depends on which map library is underneath. */
const oneOf = (p, k) => typeof p[k] === 'function' ? p[k]() : p[k];
// what the map shows, as [south, west, north, east], and its centre as [lat, lng]
function viewBox() {
  const b = M.map && M.map.getBounds && M.map.getBounds(); if (!b) return null;
  if (!b.getSouthWest) return [b.south, b.west, b.north, b.east];
  const a = b.getSouthWest(), c = b.getNorthEast(); return [oneOf(a, 'lat'), oneOf(a, 'lng'), oneOf(c, 'lat'), oneOf(c, 'lng')];
}
function viewCentre() { const c = M.map.getCenter(); return [Math.max(-85, Math.min(85, oneOf(c, 'lat'))), ((oneOf(c, 'lng') + 540) % 360 + 360) % 360 - 180]; }
const inBox = (b, lat, lng) => lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3];
const SKY_ID = /^(sea-ships|base-pins|as-|li-|cam-)/;
const SKY = {types: null, owner: new Map(), photo: new Map(), notes: null, sua: null, bases: null, follow: false};
const countryName = c => c ? ctryName(c) || c : '';

/* aircraft: a silhouette for each kind, so a helicopter never looks like a tanker */
const AC_SHAPE = {
  heli: '<circle cx="12" cy="9" r="7.6" fill="C" fill-opacity=".2" stroke="none"/><path d="M4.9 2.6 6 1.5l6 6.1 6-6.1 1.1 1.1L13.4 9l5.7 6.4-1.1 1.1-6-6.1-6 6.1-1.1-1.1L10.6 9z"/><path d="M12 4.2c1.7 0 2.7 1.9 2.7 4.6 0 2.4-.7 4.3-1.8 5l-.3 6h2v1.6H9.4v-1.6h2l-.3-6c-1.1-.7-1.8-2.6-1.8-5 0-2.7 1-4.6 2.7-4.6z"/>',
  jet: '<path d="M12 1.2c.5 0 .9.8 1.1 1.8l.7 4.2 1 3 6 5.6v2.1l-5.8-1.3-.5 2.3 2.3 2v1.4l-4-.9-.8.9-.8-.9-4 .9v-1.4l2.3-2-.5-2.3-5.8 1.3v-2.1l6-5.6 1-3 .7-4.2c.2-1 .6-1.8 1.1-1.8z"/>',
  big: '<path d="M12 1c1 0 1.6 1.1 1.6 2.4v4.9l3 1.9V8.8h1.6v2.4l4.3 2.7v2.2l-8.9-2.6v4.9l2.9 2.1v1.7L12 21.2l-4.5 1v-1.7l2.9-2.1v-4.9l-8.9 2.6v-2.2l4.3-2.7V8.8h1.6v1.4l3-1.9V3.4C10.4 2.1 11 1 12 1z"/>',
  prop: '<path d="M12 1.6c.9 0 1.5 1 1.5 2.3v3.3h2.2V5.6h1.5v1.6h5.3v2.7l-9 1.1v6.4l3.1 1.3v1.8H7.4v-1.8l3.1-1.3V11l-9-1.1V7.2h5.3V5.6h1.5v1.6h2.2V3.9c0-1.3.6-2.3 1.5-2.3z"/>',
  small: '<path d="M12 1.5c.8 0 1.3.8 1.3 1.8v6.1l8.2 4.6v2.2l-8.2-2.4v4.6l2.4 1.8V22L12 20.9 8.3 22v-1.8l2.4-1.8v-4.6l-8.2 2.4V14l8.2-4.6V3.3c0-1 .5-1.8 1.3-1.8z"/>',
  drone: '<path d="M12 3.2c.8 0 1.2.8 1.2 1.8v3.9l10.3 1v1.5l-10.3.7v5.2l2.9 2.8v1.2L12 20.1l-4.1 1.2v-1.2l2.9-2.8v-5.2L.5 11.4V9.9l10.3-1V5c0-1 .4-1.8 1.2-1.8z"/>',
};
const AC_ICON = {};
function acIcon(shape, mil) {
  const k = shape + (mil ? 'M' : 'C'); if (AC_ICON[k]) return AC_ICON[k];
  const c = mil ? '#ffb02e' : '#bfe3ff';
  return AC_ICON[k] = {id: 'ac' + k, width: 72, height: 72, url: svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24"><g fill="${c}" stroke="#06080b" stroke-width=".8" stroke-linejoin="round">${AC_SHAPE[shape].replace('"C"', `"${c}"`)}</g></svg>`)};
}
const acType = a => (SKY.types && SKY.types[a.t]) || null;
const acShape = a => { const T = acType(a), c = a.category; return (T && AC_SHAPE[T[2]] && T[2]) || (c === 'A7' ? 'heli' : c === 'B6' ? 'drone' : /^A[345]$/.test(c || '') ? 'big' : 'small'); };
const acRole = a => { const T = acType(a); return T ? T[1] : {heli: 'Helicopter', drone: 'Drone', big: 'Large aircraft'}[acShape(a)] || (isMil(a) ? 'Military aircraft' : 'Aircraft'); };
// some types have a civil and a US military name: "767-200 / KC-46"
const acName = a => { const T = acType(a), p = T ? T[0].split(' / ') : []; return T ? (p[1] && isMil(a) && hexCountry(a.hex) === 'US' ? p[1] : p[0]) : a.t || acRole(a); };
const acPic = a => { const T = acType(a); return T && (!T[0].includes(' / ') || acShape(a) !== 'big' || isMil(a)) ? T[3] : ''; };
const flightOf = a => (a.flight || '').replace(/@/g, '').trim(), acCall = a => flightOf(a) || a.r || a.hex.toUpperCase();
const acAlt = a => a.alt_baro === 'ground' ? 'On the ground' : a.alt_baro != null ? a.alt_baro.toLocaleString() + ' ft' : a.alt_geom != null ? a.alt_geom.toLocaleString() + ' ft' : 'Not sent';
// ground stations and airport vehicles use the same signal; they are not aircraft
const acList = j => { const t = Date.now(); return new Map((j.ac || []).filter(a => a.lat != null && a.t !== 'TWR' && a.t !== 'GND' && !/^C/.test(a.category || '')).map(a => { a._at = t - (a.seen_pos || 0) * 1000; trail('a' + a.hex, a.lon, a.lat, a._at); return [a.hex, a]; })); };
function loadTypes() { if (!SKY.typesP) SKY.typesP = fetch('data/aircraft-types.json?' + Math.floor(Date.now() / 864e5)).then(r => r.json()).then(j => { SKY.types = j; if (ready) M.draw(); acRefresh(); }).catch(() => { SKY.typesP = null; }); }
// both feeds together, each aircraft once, the fresher position
function acOnMap() {
  const m = new Map(), add = (a, on) => { const o = m.get(a.hex); if (on && (!o || a._at > o._at)) m.set(a.hex, a); };
  for (const a of LIVE.near.values()) add(a, S.layers.air || (S.layers.mil && isMil(a)));
  for (const a of LIVE.mil.values()) add(a, S.layers.mil);
  if (SKY.one && SKY.one.hex === LIVE.sel) add(SKY.one, true);
  return [...m.values()];
}
const acFind = h => [LIVE.near.get(h), LIVE.mil.get(h), SKY.one && SKY.one.hex === h ? SKY.one : null].filter(Boolean).sort((a, b) => b._at - a._at)[0] || null;

/* the path flown or sailed since this page was opened */
const TRAIL = new Map();
function trail(k, lng, lat, at) {
  const t = TRAIL.get(k), l = t && t.p[t.p.length - 1];
  if (!t) { TRAIL.set(k, {k, p: [[lng, lat]], at}); return; }
  if (at <= t.at) return; t.at = at;
  if (Math.abs(l[0] - lng) > 90) { t.p = [[lng, lat]]; return; }
  if (Math.abs(l[0] - lng) + Math.abs(l[1] - lat) > .002) { t.p.push([lng, lat]); if (t.p.length > 500) t.p.shift(); }
}
setInterval(() => { const old = Date.now() - 45 * 6e4; for (const [k, t] of TRAIL) if (t.at < old && k !== 'a' + LIVE.sel && k !== 's' + SEA.sel) TRAIL.delete(k); }, 5 * 6e4);

// country of registration, from the block the 24-bit address belongs to (ICAO Annex 10)
const HEX_CC = [['0AC000', '0ACFFF', 'CO'], ['0B0000', '0B0FFF', 'CU'], ['0D0000', '0D7FFF', 'MX'], ['0D8000', '0DFFFF', 'VE'], ['100000', '1FFFFF', 'RU'], ['300000', '33FFFF', 'IT'], ['340000', '37FFFF', 'ES'], ['380000', '3BFFFF', 'FR'], ['3C0000', '3FFFFF', 'DE'],
  ['400000', '43FFFF', 'GB'], ['440000', '447FFF', 'AT'], ['448000', '44FFFF', 'BE'], ['458000', '45FFFF', 'DK'], ['460000', '467FFF', 'FI'], ['468000', '46FFFF', 'GR'], ['470000', '477FFF', 'HU'], ['478000', '47FFFF', 'NO'], ['480000', '487FFF', 'NL'], ['488000', '48FFFF', 'PL'], ['490000', '497FFF', 'PT'], ['498000', '49FFFF', 'CZ'],
  ['4A0000', '4A7FFF', 'RO'], ['4A8000', '4AFFFF', 'SE'], ['4B0000', '4B7FFF', 'CH'], ['4B8000', '4BFFFF', 'TR'], ['508000', '50FFFF', 'UA'], ['706000', '706FFF', 'KW'], ['710000', '717FFF', 'SA'], ['718000', '71FFFF', 'KR'], ['730000', '737FFF', 'IR'], ['738000', '73FFFF', 'IL'], ['780000', '7BFFFF', 'CN'], ['7C0000', '7FFFFF', 'AU'],
  ['800000', '83FFFF', 'IN'], ['840000', '87FFFF', 'JP'], ['896000', '896FFF', 'AE'], ['A00000', 'AFFFFF', 'US'], ['C00000', 'C3FFFF', 'CA'], ['C80000', 'C87FFF', 'NZ'], ['E00000', 'E3FFFF', 'AR'], ['E40000', 'E7FFFF', 'BR']].map(([a, b, c]) => [parseInt(a, 16), parseInt(b, 16), c]);
const hexCountry = h => { const n = /^[0-9a-f]{6}$/i.test(h) ? parseInt(h, 16) : -1, r = HEX_CC.find(x => n >= x[0] && n <= x[1]); return r ? r[2] : ''; };
// who flies it. Asked only for military and airliner-sized aircraft: a small private plane's owner is a person, and stays out
async function acOwner(a) {
  if (SKY.owner.has(a.hex) || !(isMil(a) || acShape(a) === 'big') || !/^[0-9a-f]{6}$/i.test(a.hex)) return;
  SKY.owner.set(a.hex, null);
  try { const r = await fetch('https://api.adsbdb.com/v0/aircraft/' + a.hex), j = r.ok ? await r.json() : null, o = j && j.response && j.response.aircraft; if (o && o.registered_owner) { SKY.owner.set(a.hex, o); acRefresh(); } } catch (_) { SKY.owner.delete(a.hex); }
}
// a picture of the type or place from Wikipedia, always with its photographer and licence
async function wikiPhoto(title) {
  if (!title || SKY.photo.has(title)) return; SKY.photo.set(title, null);
  const q = p => fetch('https://en.wikipedia.org/w/api.php?origin=*&format=json&formatversion=2&action=query&redirects=1&' + p).then(r => r.json());
  try {
    const f = (await q('prop=pageimages&piprop=name&pilicense=free&titles=' + encodeURIComponent(title))).query.pages[0].pageimage; if (!f || /\.svg$/i.test(f)) return;
    const i = (await q('prop=imageinfo&iiprop=url|extmetadata&iiextmetadatafilter=Artist|LicenseShortName&iiurlwidth=640&titles=' + encodeURIComponent('File:' + f))).query.pages[0].imageinfo[0], md = i.extmetadata || {};
    const txt = h => { const d = new DOMParser().parseFromString(h || '', 'text/html'); return d.body.textContent.replace(/\s+/g, ' ').trim().slice(0, 70); };
    SKY.photo.set(title, {src: i.thumburl || i.url, page: i.descriptionurl, by: txt(md.Artist && md.Artist.value), lic: txt(md.LicenseShortName && md.LicenseShortName.value)});
    const el = $('#lvPhoto'); if (el && el.dataset.t === title) el.innerHTML = photoHTML(title);
  } catch (_) { SKY.photo.delete(title); }
}
const photoHTML = t => { const p = SKY.photo.get(t); return p ? `<img class="newsimg" src="${escU(p.src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm"><div class="srcl"><a href="${escU(p.page)}" target="_blank" rel="noopener noreferrer">${S.selected === -800002 ? 'Photo of the type' : 'Photo'}: ${esc([p.by, p.lic].filter(Boolean).join(', ') || 'Wikimedia Commons')}</a></div>` : ''; };
const photoBox = t => { if (!t) return ''; wikiPhoto(t); return `<div id="lvPhoto" data-t="${esc(t)}">${photoHTML(t)}</div>`; };
const DIRS8 = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const headTxt = d => d == null ? '' : `heading ${DIRS8[Math.round(d / 45) % 8]}, ${Math.round(d)}°`;
const lastHeard = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 90 ? `${s} seconds ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
const lvCta = (u, b, s) => `<a class="cta" href="${escU(u)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>${esc(b)}</b><small>${esc(s)}</small></span>${ARROW}</a>`;
const kvRow = (k, v) => v ? `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>` : '';
const followBtn = () => `<button class="lvfollow${SKY.follow ? ' on' : ''}" data-follow aria-pressed="${SKY.follow}">${SKY.follow ? 'Following on the map' : 'Follow on the map'}</button>`;
// the parts that change while the panel is open
function acNumbers(a) {
  const old = Date.now() - a._at > 9e4, up = a.baro_rate || a.geom_rate || 0, alarm = a.emergency && a.emergency !== 'none' ? a.emergency : {7500: 'hijack', 7600: 'radio failure', 7700: 'general emergency'}[a.squawk];
  return `${alarm ? `<div class="lvalarm">Emergency code: ${esc(alarm)}</div>` : ''}<div class="wxgrid"><div><span>Height</span><b>${esc(acAlt(a))}</b><small>${Math.abs(up) > 150 ? `${up > 0 ? 'climbing' : 'descending'} ${Math.abs(up).toLocaleString()} ft/min` : a.alt_baro === 'ground' ? '' : 'level'}</small></div>
    <div><span>Speed</span><b>${a.gs != null ? Math.round(a.gs * 1.852).toLocaleString() + ' km/h' : 'Not sent'}</b><small>${a.gs != null ? Math.round(a.gs) + ' knots' : ''}</small></div>
    <div><span>Direction</span><b>${a.track != null ? Math.round(a.track) + '°' : '–'}</b><small>${a.track != null ? DIRS8[Math.round(a.track / 45) % 8] : ''}</small></div></div>
    <div class="lvheard${old ? ' old' : ''}"><i></i>${old ? 'Signal lost. Last heard ' : 'Live. Last heard '}${lastHeard(a._at)}</div>`;
}
function acDetail(x) {
  const a = x.a, O = SKY.owner.get(a.hex), mil = isMil(a), cc = hexCountry(a.hex); acOwner(a);
  return {tag: mil ? (acShape(a) === 'heli' ? 'Military helicopter' : 'Military aircraft') : acShape(a) === 'heli' ? 'Helicopter' : 'Aircraft',
    hero: `<div class="dhero"><img id="acImg" src="${acIcon(acShape(a), mil).url}" width="48" height="48" alt="" style="transform:rotate(${Number(a.track) || 0}deg)"><div><div class="dmon">${esc(acName(a))}</div><div class="dwk">${esc(acRole(a))}</div></div></div>`,
    bars: `<div id="acLive">${acNumbers(a)}</div>${followBtn()}${photoBox(acPic(a))}
      <div class="kv">${kvRow('Call sign', flightOf(a))}${kvRow('Operator', O && O.registered_owner)}${kvRow('Registered in', countryName(cc))}${kvRow('Registration', a.r)}${kvRow('Transponder code', a.squawk)}${kvRow('Aircraft address', a.hex.toUpperCase())}</div>`
      + lvCta('https://globe.adsb.lol/?icao=' + a.hex, 'Full track', 'adsb.lol') + `<div class="srcl">Position <a href="https://www.adsb.lol/" target="_blank" rel="noopener noreferrer">adsb.lol</a>, open data (ODbL)${O ? ' · operator adsbdb.com' : ''}</div>`};
}
// new positions arrive every few seconds: update the open panel in place instead of rebuilding it
function acRefresh() {
  if (!LIVE.sel || S.selected !== -800002) return;
  const x = byId.get(-800002), a = acFind(LIVE.sel); if (!x || !$('#acLive')) return;
  const typed = SKY.types && !x.typed, own = SKY.owner.get(LIVE.sel) && !x.owned;
  if (a) { x.a = a; x.lat = a.lat; x.lng = a.lon; }
  if (typed || own) { x.typed = !!SKY.types; x.owned = !!SKY.owner.get(LIVE.sel); renderDetail(x); }
  else { $('#acLive').innerHTML = acNumbers(x.a); const im = $('#acImg'); if (im) im.style.transform = `rotate(${Number(x.a.track) || 0}deg)`; }
  if (a && SKY.follow && ready) M.map.panTo({lat: a.lat, lng: a.lon});
}
// while an aircraft is open, ask for just the sky around it every 10 seconds
LIVE.pollSel = async function () {
  const x = byId.get(-800002); if (!LIVE.sel || S.selected !== -800002 || document.hidden || !x) return;
  try {
    const h = LIVE.sel, j = await (await fetch(`${RELAY}/v2/lat/${x.lat.toFixed(3)}/lon/${x.lng.toFixed(3)}/dist/250`)).json(), a = acList(j).get(h);
    if (a && LIVE.sel === h) { SKY.one = a; M.draw(); }
  } catch (_) {}
  acRefresh();
};
setInterval(() => { if (ready) LIVE.pollSel(); }, 10000);
setInterval(() => { if (LIVE.sel && S.selected === -800002 && !document.hidden) { const x = byId.get(-800002), el = $('#acLive'); if (x && el) el.innerHTML = acNumbers(x.a); } }, 5000);

/* ships: Open Waters AIS. One question at a time, at least 4 s apart (its limit is 20 a minute), and only while the page is visible */
const SEA = {ships: new Map(), sel: null, q: [], done: {}, busy: false, wait: 0, at: 0};
const SEA_NAVY = '35,51,55,58', SEA_TRADE = Array.from({length: 30}, (_, i) => 60 + i).join(',');
const SEA_HOME = {cuba: [[18.5, -86, 26.5, -73.5], [26.5, -86, 31.5, -74]], iran: [[23, 47.5, 30.5, 60.5], [11, 39, 20, 50]], ua: [[40.9, 27.4, 47.3, 42]], uk: [[49.5, -7, 56, 3]]};
const SEA_WORLD = [[18.5, -86, 26.5, -73.5], [23, 47.5, 30.5, 60.5], [40.9, 27.4, 47.3, 42], [34, -78, 42, -66], [26.5, -82, 34, -72], [31, -121, 38, -116], [18, -161, 23, -154], [49.5, -7, 56, 3], [53.5, 9, 60, 24], [35, -7, 44, 4], [33, 10, 41, 22], [31, 23, 41, 33], [11, 39, 20, 50], [31, 129, 36, 141], [20, 115, 28, 127], [10, 114, 18, 122], [12, 143, 15, 146], [0, 102, 6, 106]];
function seaAsk() {   // decide what to ask for next
  const now = Date.now(), add = (b, trade, every) => { const k = b.map(v => v.toFixed(1)).join() + (trade ? 't' : 'n'); if (!(now - (SEA.done[k] || 0) < every) && !SEA.q.some(q => q.k === k)) SEA.q.push({k, b, trade}); };
  SEA.q = [];
  const v = viewBox(), z = M.zoom;
  if (v && v[3] > v[1] && z >= 5) {   // the view itself, snapped to half degrees so small moves don't ask again
    const f = [Math.floor(v[0] * 2) / 2, Math.floor(v[1] * 2) / 2, Math.ceil(v[2] * 2) / 2, Math.ceil(v[3] * 2) / 2];
    if ((f[2] - f[0]) * (f[3] - f[1]) <= 100) { add(f, false, 9e4); if (S.layers.ships) add(f, true, 9e4); }
  }
  if (wallScene() === 'sky' && CMDV.sky()) add(CMDV.sky().box, false, 12e4);
  for (const b of SEA_HOME[S.theatre] || []) { add(b, false, 18e4); if (S.layers.ships && ['cuba', 'iran'].includes(S.theatre)) add(b, true, 18e4); }
  if (wallScene() === 'sky' && CMDV.sky()) add(CMDV.sky().box, true, 12e4);
  if (S.theatre === 'world') for (const b of SEA_WORLD) add(b, false, 6e5);
}
async function seaPoll() {
  if (!ready || !S.layers.sea || SEA.busy || document.hidden || S.theatre === 'news' || Date.now() < SEA.wait || Date.now() - (SEA.last || 0) < 3500) return;
  seaAsk(); const q = SEA.q.shift(); if (!q) return;
  SEA.busy = true; SEA.last = Date.now();
  try {
    const r = await fetch(`https://ais.openwaters.io/v1/vessels?bbox=${q.b.join()}&type=${q.trade ? SEA_TRADE : SEA_NAVY}&max_age=${q.trade ? 1800 : 86400}`);
    if (r.status === 429) { SEA.wait = Date.now() + 45000; throw new Error('busy'); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    for (const f of (await r.json()).features || []) {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates; if (!c || !p.mmsi || p.source === 'aisstream') continue;   // aisstream gives no right to reuse
      // lifeboats, fireboats and harbour launches are not what this layer is for
      if (p.type < 60 && ((p.type === 51 && !/^(US)?CGC? ?|COAST ?GUARD/i.test(p.name || '')) || /FIRE|FDNY|LIFEBOAT|\bAUX\b/i.test(p.name || '') || (p.length && p.length < 15))) continue;
      const at = Date.parse(p.position_at) || 0, o = SEA.ships.get(p.mmsi); if (o && o.at > at) continue;
      SEA.ships.set(p.mmsi, {...p, lng: c[0], lat: c[1], at, trade: p.type >= 60}); trail('s' + p.mmsi, c[0], c[1], at);
    }
    SEA.done[q.k] = SEA.at = Date.now(); setLive('sea', 'ok'); M.draw(); shipRefresh(); kpiSoon();
  } catch (e) { SEA.done[q.k] = Date.now() - 6e4; if (!SEA.at || Date.now() - SEA.at > 5 * 6e4) setLive('sea', 'err'); }
  SEA.busy = false;
}
setInterval(seaPoll, 4000);
const SHIP_COL = {navy: '#6db3ff', guard: '#f4f7fb', tanker: '#ff9fae', cargo: '#9fb4cc', pax: '#a7f3d0'};
const shipKind = s => s.type === 35 ? 'navy' : !s.trade ? 'guard' : s.type >= 80 ? 'tanker' : s.type >= 70 ? 'cargo' : 'pax';
const shipLbl = s => (!s.trade && s.flag === 'US' && /^(US)?CGC? /i.test(s.name || '') ? 'US Coast Guard ship' : 0) || ({35: 'Navy ship', 51: 'Coast guard ship', 55: 'Coast guard or police ship', 58: 'Hospital ship'}[s.type] || {tanker: 'Tanker', cargo: 'Cargo ship', pax: 'Passenger ship'}[shipKind(s)]);
const SHIP_ICON = {};
function shipIcon(k, moving) {
  const id = 'sh' + k + (moving ? 1 : 0); if (SHIP_ICON[id]) return SHIP_ICON[id];
  const c = SHIP_COL[k], p = moving ? '<path d="M12 1.6c2.6 2.7 4 5.9 4 9.6v9.2c0 1.1-.8 1.9-1.9 1.9H9.9c-1.1 0-1.9-.8-1.9-1.9v-9.2c0-3.7 1.4-6.9 4-9.6z"/>' : '<rect x="7" y="7" width="10" height="10" rx="2.6" transform="rotate(45 12 12)"/>';
  return SHIP_ICON[id] = {id, width: 72, height: 72, url: svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24"><g fill="${c}" stroke="#06080b" stroke-width="1.1" stroke-linejoin="round">${p}</g>${k === 'navy' && moving ? '<path d="M10 11h4v2.4h-4zM11.2 15.2h1.6v3.4h-1.6z" fill="#0b1f3c"/>' : ''}</svg>`)};
}
const shipFresh = s => Date.now() - s.at < (s.trade ? 45 * 6e4 : 24 * 36e5);
function shipsOnMap() { if (!S.layers.sea) return []; const z = M.zoom; return [...SEA.ships.values()].filter(s => shipFresh(s) && (!s.trade || s.mmsi === SEA.sel || (S.layers.ships && z >= 4.6))); }
const shipMoving = s => (s.sog || 0) > .6;
const shipName = s => (s.name || '').trim() || 'Name not sent';
const NAV_ST = {0: 'Under way', 1: 'At anchor', 2: 'Not under command', 3: 'Limited manoeuvring', 4: 'Limited by depth', 5: 'Moored', 6: 'Aground', 7: 'Fishing', 8: 'Under sail'};
const CU_PORT = {MAR: 'Mariel', HAV: 'Havana', CFG: 'Cienfuegos', SCU: 'Santiago de Cuba'};
// crews type the destination by hand, so only plain cases are read as Cuba
const toCuba = s => { const d = (s.destination || '').toUpperCase(), m = d.match(/(?:^|>|\bTO )\s*CU[ -]?([A-Z]{3})\b/); return m ? CU_PORT[m[1]] || 'Cuba' : (d.match(/\b(MARIEL|HAVANA|HABANA|CIENFUEGOS|SANTIAGO DE CUBA|MATANZAS)\b/) || [])[1] || ''; };
function shipNumbers(s) {
  const old = Date.now() - s.at > 36e5;
  return `<div class="wxgrid"><div><span>Speed</span><b>${s.sog != null ? (s.sog * 1.852).toFixed(0) + ' km/h' : 'Not sent'}</b><small>${s.sog != null ? s.sog.toFixed(1) + ' knots' : ''}</small></div>
    <div><span>Direction</span><b>${shipMoving(s) && s.cog != null ? Math.round(s.cog) + '°' : '–'}</b><small>${shipMoving(s) && s.cog != null ? DIRS8[Math.round(s.cog / 45) % 8] : 'not moving'}</small></div>
    <div><span>Length</span><b>${s.length ? s.length + ' m' : '–'}</b><small>${s.beam ? s.beam + ' m wide' : ''}</small></div></div>
    <div class="lvheard${old ? ' old' : ''}"><i></i>Last heard ${lastHeard(s.at)}</div>`;
}
function shipDetail(x) {
  const s = x.s, k = shipKind(s), cu = toCuba(s);
  return {tag: shipLbl(s), col: SHIP_COL[k], hero: `<div class="dhero"><img src="${shipIcon(k, true).url}" width="44" height="44" alt="" style="transform:rotate(${Number(s.heading ?? s.cog) || 0}deg)"><div><div class="dmon">${esc(shipName(s))}</div><div class="dwk">${esc([shipLbl(s), s.flag ? countryName(s.flag) + ' flag' : ''].filter(Boolean).join(' · '))}</div></div></div>`,
    bars: `<div id="shLive">${shipNumbers(s)}</div>${followBtn()}<div class="kv">${kvRow('Status', NAV_ST[s.nav_status])}${kvRow('Destination, typed by the crew', s.destination)}${cu ? kvRow('Reads as', cu + (cu === 'Cuba' ? '' : ', Cuba')) : ''}${kvRow('Draught', s.draught ? s.draught + ' m' : '')}${kvRow('Call sign', s.callsign)}${kvRow('IMO number', s.imo ? String(s.imo) : '')}${kvRow('MMSI', String(s.mmsi))}</div>`
      + relHTML('good', 'Broadcast by the ship itself. Crews can switch it off or enter wrong details, and warships often do. Not for navigation.')
      + lvCta('https://www.marinetraffic.com/en/ais/details/ships/mmsi:' + s.mmsi, 'Look up this ship', 'marinetraffic.com')
      + `<div class="srcl">Position <a href="https://openwaters.io/ais/" target="_blank" rel="noopener noreferrer">Open Waters AIS</a>, <a href="https://www.aishub.net" target="_blank" rel="noopener noreferrer">AISHub</a></div>`};
}
function shipRefresh() {
  if (!SEA.sel || S.selected !== -800005) return;
  const x = byId.get(-800005), s = SEA.ships.get(SEA.sel), el = $('#shLive'); if (!x || !s || !el) return;
  x.s = s; x.lat = s.lat; x.lng = s.lng; el.innerHTML = shipNumbers(s); if (SKY.follow && ready) M.map.panTo({lat: s.lat, lng: s.lng});
}
// follow ends as soon as the map is moved by hand
$('#map').addEventListener('pointerdown', () => { if (SKY.follow) { SKY.follow = false; const b = $('[data-follow]'); if (b) b.outerHTML = followBtn(); } }, true);
$('#dBody').addEventListener('click', e => { const b = e.target.closest('[data-follow]'); if (!b) return; SKY.follow = !SKY.follow; b.outerHTML = followBtn(); const x = byId.get(S.selected); if (SKY.follow && ready && x) M.map.panTo({lat: x.lat, lng: x.lng}); });

/* airspace: closures and warnings. Drone-only limits (up to 400 ft) are left out */
const NOTE_COL = '#ff6b5e', WARN_COL = '#ffb02e';
const loadJ = (f, k) => fetchData(f).then(r => r.json()).then(j => { SKY[k] = j; if (ready) M.draw(); return j; });
function loadNotes() { return loadJ('airspace.json', 'notes').then(() => { SKY.air = SKY.airDot = SKY.czPaths = null; setLive('nota', 'ok'); kpiSoon(); }).catch(() => setLive('nota', 'err')); }
const suaP = () => { if (!SKY.suaP) SKY.suaP = loadJ('sua.json', 'sua').catch(() => { SKY.suaP = null; }); };
const loadBases = () => { if (!SKY.basesP) SKY.basesP = loadJ('bases.json', 'bases').catch(() => { SKY.basesP = null; }); };
const lowOnly = n => { const m = (n.hi || '').match(/^([\d,]+) ft above ground/); return !!m && +m[1].replace(/,/g, '') <= 400; };
const noteOn = n => (!n.from || Date.parse(n.from) < Date.now()) && (!n.to || Date.parse(n.to.length > 10 ? n.to : n.to + 'T23:59:59Z') > Date.now());
const notesNow = () => ((SKY.notes && SKY.notes.tfr) || []).filter(n => !lowOnly(n) && (!n.to || Date.parse(n.to) > Date.now()));
const warnsNow = () => ((SKY.notes && SKY.notes.czib) || []).filter(noteOn);
const NOTE_TY = {SECURITY: 'Security closure', VIP: 'VIP closure', HAZARDS: 'Hazard closure', 'SPACE OPERATIONS': 'Space launch closure'};
const SUA_TY = {W: 'Military warning area', R: 'Restricted area', P: 'Prohibited area', D: 'Danger area', A: 'Alert area'};
const ringMid = r => { let a = 90, b = 180, c = -90, d = -180; for (const [x, y] of r) { a = Math.min(a, y); b = Math.min(b, x); c = Math.max(c, y); d = Math.max(d, x); } return [(b + d) / 2, (a + c) / 2]; };
function airLayers(sel) {
  const out = [], z = M.zoom, on = S.selected === -800006 ? (byId.get(-800006) || {}).key : null, dash = {getDashArray: [5, 4], dashJustified: true, extensions: [new deck.PathStyleExtension({dash: true})]};
  if (SKY.notes && !SKY.air) SKY.air = {n: notesNow().flatMap(n => n.p.map(p => ({n, p})))};
  if (GEO.cp && warnsNow().length) {   // whole-country warnings: a dashed outline, so the country itself stays clickable
    if (!SKY.czPaths) { const by = new Map(warnsNow().flatMap(n => n.c.map(c => [c, n]))); SKY.czPaths = GEO.cp.filter(f => by.has(f.code)).map(f => ({n: by.get(f.code), p: f.rings[0]})); }
    out.push(new deck.PathLayer({id: 'as-warn', data: SKY.czPaths, pickable: true, getPath: d => d.p, getColor: d => hex(WARN_COL, d.n.n === on ? 255 : z < 4 ? 105 : 170), getWidth: d => d.n.n === on ? 3 : z < 4 ? 1.1 : 1.5, widthUnits: 'pixels', updateTriggers: {getColor: [on, z < 4], getWidth: [on, z < 4]}, ...dash}));
  }
  if (z >= 5) {
    suaP();
    if (SKY.sua) { const W = SKY.suaW || (SKY.suaW = SKY.sua.filter(a => a.ty === 'W').flatMap(n => n.p.map(p => ({n, p})))), R = SKY.suaR || (SKY.suaR = SKY.sua.filter(a => a.ty === 'R' || a.ty === 'P').flatMap(n => n.p.map(p => ({n, p}))));
      out.push(new deck.PathLayer({id: 'as-sua-w', data: W, pickable: true, getPath: d => d.p, getColor: d => hex(WARN_COL, d.n.n === on ? 255 : 80), getWidth: d => d.n.n === on ? 2.6 : 1, widthUnits: 'pixels', updateTriggers: {getColor: on, getWidth: on}, ...dash}));
      if (z >= 6) out.push(new deck.PathLayer({id: 'as-sua-r', data: R, pickable: true, getPath: d => d.p, getColor: d => hex(NOTE_COL, d.n.n === on ? 255 : 95), getWidth: d => d.n.n === on ? 2.6 : 1, widthUnits: 'pixels', updateTriggers: {getColor: on, getWidth: on}, ...dash})); }
  }
  if (SKY.air) {
    if (z >= 4) out.push(new deck.PolygonLayer({id: 'as-tfr', data: SKY.air.n, pickable: true, getPolygon: d => d.p, getFillColor: d => hex(NOTE_COL, d.n.n === on ? 70 : noteOn(d.n) ? 34 : 14), getLineColor: d => hex(NOTE_COL, noteOn(d.n) ? 235 : 130), getLineWidth: d => d.n.n === on ? 2.6 : 1.5, lineWidthUnits: 'pixels', updateTriggers: {getFillColor: on, getLineWidth: on}}));
    // too small to see from here: a dot marks the spot
    if (z >= 4 && z < 7.5) out.push(new deck.ScatterplotLayer({id: 'as-tfr-dot', data: SKY.airDot || (SKY.airDot = notesNow().map(n => ({n, p: ringMid(n.p[0])}))), pickable: true, getPosition: d => d.p, radiusUnits: 'pixels', getRadius: 4, getFillColor: hex(NOTE_COL, 230), stroked: true, getLineColor: [8, 10, 14, 220], getLineWidth: 1, lineWidthUnits: 'pixels'}));
  }
  return out;
}
const utc = s => { const d = new Date(s); return isNaN(d) ? '' : s.length > 10 ? cuWhen(s) : fmtDate(s); };
const feet = (v, u) => !v || v === '0' ? '' : u === 'FL' ? 'flight level ' + v : /^\d+$/.test(v) ? (+v).toLocaleString() + ' ft' : v;
function noteDetail(x) {
  const n = x.n_, head = (col, a, b) => `<div class="dhero"><span class="zbig" style="background:${col}"></span><div><div class="dmon">${esc(a)}</div><div class="dwk">${esc(b)}</div></div></div>`;
  if (x.w === 'tfr') return {tag: 'Airspace closure', col: NOTE_COL, hero: head(NOTE_COL, n.city || n.t, `${NOTE_TY[n.ty] || 'Closure'} · ${noteOn(n) ? 'in force' : 'starts later'}`),
    bars: `<div class="kv">${kvRow(n.from ? 'From' : 'In force since', utc(n.from || n.issued))}${kvRow('Until', n.to ? utc(n.to) : 'No end date')}${kvRow('Height', [n.lo, n.hi].filter(Boolean).join(' to '))}${kvRow('Notice', 'FAA ' + n.n)}</div>` + relHTML('high', `Official FAA notice. Checked ${ago(SKY.notes.at.tfr)}.`) + lvCta(n.u, 'Read the notice', 'tfr.faa.gov')};
  if (x.w === 'warn') return {tag: 'Airspace warning', col: WARN_COL, hero: head(WARN_COL, n.t.replace(/^Airspace of (the )?/i, ''), `Conflict-zone warning to airlines, valid to ${fmtDate(n.to)}`), body: n.rec,
    bars: `<div class="kv">${kvRow('First issued', fmtDate(n.from))}${kvRow('Bulletin', n.n)}</div><p class="ddesc"><small>${esc(n.area)}</small></p>` + relHTML('high', `Official EASA bulletin. The outline is the country, not the exact airspace. Checked ${ago(SKY.notes.at.czib)}.`) + lvCta(n.u, 'Read the bulletin', 'European Union Aviation Safety Agency') + '<div class="srcl">Source: EASA</div>'};
  return {tag: SUA_TY[n.ty], col: n.ty === 'W' ? WARN_COL : NOTE_COL, hero: head(n.ty === 'W' ? WARN_COL : NOTE_COL, n.n, `${SUA_TY[n.ty]}${n.at ? ' · ' + n.at : ''}`),
    bars: `<div class="kv">${kvRow('Up to', feet(n.hi, n.hu))}${kvRow('Used', (n.when || '').toLowerCase())}${kvRow('Controlled by', n.who)}</div>` + relHTML('high', 'Permanent FAA training airspace. Being drawn here does not mean it is in use now.') + lvCta('https://sua.faa.gov/', 'Check if it is active', 'sua.faa.gov')};
}

/* bases: naval stations and air bases, each at its published position */
const BASE_ICON = {};
const baseIcon = (ty, on, c = '#9cc4ff') => BASE_ICON[ty + on + c] || (BASE_ICON[ty + on + c] = {id: 'base' + ty + on + c, width: 64, height: 64, url: svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24"><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="#12254a" fill-opacity=".94" stroke="${on ? '#f8dea0' : c}" stroke-width="1.5"/>${ty === 'naval'
  ? '<path d="M12 7.6V18.4M8.8 10.4h6.4M6.4 13.4c.3 3 2.6 5 5.6 5s5.3-2 5.6-5" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="6.2" r="1.5" fill="none" stroke="#fff" stroke-width="1.5"/>'
  : '<path d="M12 4.6c.6 0 1 .6 1 1.4v4l5.6 3.2v1.6L13 13.2v3.1l1.7 1.3v1.2L12 18l-2.7.8v-1.2l1.7-1.3v-3.1l-5.6 1.6v-1.6L11 10V6c0-.8.4-1.4 1-1.4z" fill="#fff"/>'}</svg>`)});
// on the Cuba tab blue means US, so a Cuban base takes Cuba's colour there
const baseCol = b => S.theatre === 'cuba' && b.c === 'CU' ? CU_SIDE.cu[1] : undefined;
// the Cuba tab has its own hand-checked sites; don't mark the same base twice
const basesHere = () => (SKY.bases || []).filter(b => !(S.theatre === 'cuba' && CUBA.sites && S.layers.cu_sites && CUBA.sites.some(s => Math.abs(s.lat - b.lat) < .08 && Math.abs(s.lng - b.lng) < .08)));
function baseLayers() {
  if (M.zoom < 4.4 || !SKY.bases) return [];
  const on = S.selected === -800007 ? (byId.get(-800007) || {}).key : null, D_ = basesHere();
  return [new deck.IconLayer({id: 'base-pins', data: D_, pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat], getIcon: d => baseIcon(d.ty === 'naval' ? 'naval' : 'air', d.n === on ? 1 : 0, baseCol(d)), getSize: M.zoom < 6 ? 16 : 22, updateTriggers: {getIcon: on, getSize: M.zoom < 6}}),
    M.zoom >= 6.5 && labelLayer('base-names', roomFor(D_.map(d => ({p: [d.lng, d.lat], t: d.n, r: d.ty === 'naval' ? 1 : 0, dy: 23, must: d.n === on})), M.zoom), [214, 230, 255, 255])];
}
function nearNow(x, km = 40) {
  const p = [...new Map([...LIVE.mil, ...[...LIVE.near].filter(([, a]) => isMil(a))]).values()].filter(a => kmBetween(x, {lat: a.lat, lng: a.lon}) < km).length, s = [...SEA.ships.values()].filter(v => !v.trade && shipFresh(v) && kmBetween(x, v) < km).length;
  return `<div class="dsec">Broadcasting within ${km} km</div><div class="wxgrid two"><div><span>Military aircraft</span><b>${S.layers.mil ? p : '–'}</b></div><div><span>Navy and coast guard ships</span><b>${S.layers.sea ? s : '–'}</b></div></div>`;
}
function baseDetail(x) {
  const b = x.b;
  return {tag: {naval: 'Naval base', air: 'Air base', joint: 'Joint base'}[b.ty] || 'Base', col: '#9cc4ff', hero: `<div class="dhero"><img class="dsym" src="${baseIcon(b.ty === 'naval' ? 'naval' : 'air', 0, baseCol(b)).url}" alt=""><div><div class="dmon">${esc(b.n)}</div><div class="dwk">${esc(countryName(b.c))}</div></div></div>`, body: b.d,
    bars: photoBox(decodeURIComponent((b.u.split('/wiki/')[1] || '').replace(/_/g, ' '))) + nearNow(b) + relHTML('good', 'Published position of the base. Not a sign of activity there.') + lvCta(b.u, 'About this base', 'Wikipedia')};
}

/* live incidents: Toronto Police calls, US weather alerts and GDELT (incidents/). World tab only, off until switched on.
   The symbol says what happened (incidents/icons.js), its colour how serious it is. A dashed ring means only the town is known. */
const LI = {feed: null, c: null, loading: null, kindOf: null, ART: null};
const LI_SRC = {TPS_CAD: ['li_tps', 'Toronto Police calls'], NWS: ['li_nws', 'US weather and emergency alerts'], GDELT: ['li_gdelt', 'Conflict and protest in the news']};
const LI_COL = {CRITICAL: '#ff483a', HIGH: '#ff8a4c', MEDIUM: '#f7c84a', LOW: '#b9c6dc'}, LI_RANK = {LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3};
const LI_WORD = {CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low'}, LI_NAME = {TPS_CAD: 'Toronto Police', NWS: 'US National Weather Service', GDELT: 'GDELT'};
const TORONTO = [-79.38, 43.7];
const liOn = () => S.layers.li && S.theatre === 'world' && !econOn();
const liSub = f => [f.where.precision === 'intersection' ? f.where.name : '', LI_NAME[f.properties.source], ago(f.properties.timestamp)].filter(Boolean).join(' · ');
function liToggle() {
  if (S.layers.li && !LI.loading) LI.loading = import('./incidents/index.js?v=1798871298').then(m => {
    LI.kindOf = m.kindOf; LI.ART = m.ART; LI.feed = m.createIncidentFeed({awake: () => !document.hidden && liOn(), onUpdate: c => { LI.c = c; if (S.pane === 'layers' && S.theatre === 'world') renderLayers(); if (ready && liOn()) M.draw(); }}); LI.feed.start();
  }).catch(() => { LI.loading = null; toast('Live incidents could not be loaded.'); });
  else if (S.layers.li && LI.feed) LI.feed.refresh();
  renderLayers(); if (ready) M.draw();
}
const LI_ICON = {};
function liMark(kind, severity, town, on) {
  const k = kind + severity + town + on; if (LI_ICON[k]) return LI_ICON[k];
  const c = LI_COL[severity], [w, h, d] = LI.ART[kind], r = town ? 18 : 24, z = r * 1.16 / Math.max(w, h), edge = on ? '#f8dea0' : '#0a1226';
  return LI_ICON[k] = {id: 'li' + k, width: 112, height: 112, url: svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 56 56">${town ? `<circle cx="28" cy="28" r="25" fill="#0a1226" fill-opacity=".45" stroke="#0a1226" stroke-width="5" stroke-opacity=".6"/><circle cx="28" cy="28" r="25" fill="none" stroke="${on ? '#f8dea0' : c}" stroke-width="2.6" stroke-dasharray="7 4.2"/>` : ''}<circle cx="28" cy="28" r="${r}" fill="${c}" stroke="${edge}" stroke-width="3"/><path transform="translate(28 28) scale(${z}) translate(${-w / 2} ${-h / 2})" fill="#0a1226" d="${d}"/></svg>`)};
}
const liIcon = (f, on) => liMark(LI.kindOf(f), f.properties.severity, f.where.precision === 'city', on);
function liShown() {
  const q = S.q.toLowerCase(), N = S.layers.w_news && NEWS.places ? newsPins() : [];
  // a headline pin already tells it: no second mark beside it
  const told = f => f.where.precision === 'city' && N.some(n => kmBetween(n, {lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0]}) < 60);
  return !LI.c ? [] : LI.c.features.filter(f => !told(f) && lOn(LI_SRC[f.properties.source][0]) && (!q || (f.properties.title + ' ' + f.where.name).toLowerCase().includes(q)));
}
function liLayers() {
  if (!liOn() || !LI.c) return [];
  const z = M.zoom, on = S.selected === -800008 ? (byId.get(-800008) || {}).key : null, F = liShown(), out = [], far = z < 8.5;
  // from far away the calls of one city are one number, not a heap
  const calls = F.filter(f => f.properties.source === 'TPS_CAD'), rest = far ? F.filter(f => f.properties.source !== 'TPS_CAD') : F, size = {intersection: z < 11 ? 29 : 36, area: z < 5 ? 26 : 34, city: 42};
  const A = F.filter(f => f.area && (z >= 6 || f.properties.id === on));
  if (A.length) out.push(new deck.PolygonLayer({id: 'li-area', data: A.flatMap(f => (f.area.type === 'Polygon' ? [f.area.coordinates] : f.area.coordinates || []).map(p => ({p: f.geometry.coordinates, poly: p, f}))), pickable: true, getPolygon: d => d.poly, getFillColor: d => hex(LI_COL[d.f.properties.severity], d.f.properties.id === on ? 60 : 22),
    getLineColor: d => hex(LI_COL[d.f.properties.severity], d.f.properties.id === on ? 255 : 130), getLineWidth: d => d.f.properties.id === on ? 2.4 : 1, lineWidthUnits: 'pixels', updateTriggers: {getFillColor: on, getLineColor: on, getLineWidth: on}}));
  out.push(new deck.IconLayer({id: 'li-pins', data: rest.map(f => ({p: f.geometry.coordinates, f})).sort((a, b) => LI_RANK[a.f.properties.severity] - LI_RANK[b.f.properties.severity]), pickable: true, sizeUnits: 'pixels', getPosition: d => d.p,
    getIcon: d => liIcon(d.f, d.f.properties.id === on), getSize: d => size[d.f.where.precision], updateTriggers: {getIcon: on, getSize: [z < 5, z < 11]}}));
  if (far && calls.length) {
    const D_ = [{p: TORONTO, n: calls.length}];
    out.push(new deck.ScatterplotLayer({id: 'li-sum', data: D_, pickable: true, getPosition: d => d.p, radiusUnits: 'pixels', getRadius: 17, getFillColor: [18, 37, 74, 240], stroked: true, getLineColor: [255, 255, 255, 230], getLineWidth: 1.6, lineWidthUnits: 'pixels'}),
      new deck.TextLayer({id: 'li-sumn', data: D_, getPosition: d => d.p, getText: d => String(d.n), getSize: 14, fontWeight: 700, fontFamily: 'Geist, sans-serif', getColor: [255, 255, 255, 255]}));
  }
  return out;
}
function liDetail(x) {
  const f = x.f, p = f.properties, w = f.where.precision, c = LI_COL[p.severity], src = LI.c && LI.c.sources[p.source], host = (p.url || '').replace(/^https?:\/\/(www\.)?/, '').split(/[/:]/)[0];
  const why = {TPS_CAD: 'Official feed of calls for help. Not confirmed crimes.', NWS: 'Official alert.', GDELT: 'Found by software that reads the news. It can misread a story.'}[p.source];
  return {tag: {CONFLICT: 'Conflict', WEATHER: 'Weather alert', POLICE_FIRE: p.source === 'NWS' ? 'Emergency alert' : 'Police call', INFRASTRUCTURE: 'Infrastructure'}[p.category], col: c,
    hero: `<div class="dhero"><img class="dsym" src="${liIcon(f, false).url}" alt=""><div><div class="dmon">${esc(p.title)}</div><div class="dwk">${esc(LI_NAME[p.source])} · ${ago(p.timestamp)}</div></div></div>`,
    body: p.source === 'NWS' ? p.description : p.source === 'GDELT' ? p.description.split('. ')[0] + '.' : '',
    bars: `<div class="kv">${kvRow('Severity', LI_WORD[p.severity])}${kvRow({intersection: 'Nearest crossing', area: 'Area', city: 'Town'}[w], f.where.name.length > 160 ? f.where.name.slice(0, 160) + '…' : f.where.name)}${kvRow('Exact place', w === 'city' ? 'Not given' : '')}${kvRow('Until', f.until ? cuWhen(f.until) : '')}</div>`
      + CAMS.slot(f) + relHTML({TPS_CAD: 'good', NWS: 'high', GDELT: 'mixed'}[p.source], why) + (p.url ? lvCta(p.url, {TPS_CAD: 'Toronto Police maps and data', NWS: 'Open the alert', GDELT: 'Read one of the reports'}[p.source], host) : '') + (src ? `<div class="srcl">${esc(src.credit)}</div>` : '')};
}
function liSection() {
  const s = LI.c ? LI.c.sources : {}, sample = (kind, severity, town) => LI.ART ? `<img class="pinsw" style="width:24px" src="${liMark(kind, severity, !!town, false).url}" alt="">` : '';
  const line = (src, icon, hint) => row(LI_SRC[src][0], LI_SRC[src][1], icon, S.layers.li && s[src] ? s[src].at ? s[src].count : s[src].error ? 'no answer' : '…' : '', hint);
  return section('wlive', 'Live incidents', row('li', 'Show live incidents', '<span class="pinsw"><span class="zsw"><i style="background:#f7c84a"></i><i style="background:#ff8a4c"></i><i style="background:#ff483a"></i></span></span>', S.layers.li && LI.c ? liShown().length : '', 'Police calls, weather alerts and conflict reports as they come in. Separate from the headlines')
    + (S.layers.li ? line('TPS_CAD', sample('police', 'MEDIUM'), 'Calls of about the last four hours, at the nearest crossing. Police publish them in batches') + line('NWS', sample('snow', 'HIGH'), 'Severe and extreme weather and civil emergencies. The pin is a point inside the area') + line('GDELT', sample('boom', 'CRITICAL', true), 'Reported by at least three outlets. Only the town is known')
      + `<div class="lnote">The colour shows how serious it is: grey low, yellow medium, orange high, red critical. A dashed ring means only the town is known. Contains information licensed under the <a href="https://www.ontario.ca/page/open-government-licence-ontario" target="_blank" rel="noopener noreferrer">Open Government Licence – Ontario</a> (Toronto Police Service). Also US National Weather Service and the <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener noreferrer">GDELT Project</a>. Symbols: <a href="https://fontawesome.com/license/free" target="_blank" rel="noopener noreferrer">Font Awesome Free</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.</div>` : ''));
}

/* public traffic cameras (cameras.js): World tab only, off until switched on; a live incident shows the nearest one */
const CAMS = PublicCams({S, esc, escU, ago: s => ago(s), here: () => S.theatre === 'world' && !econOn(), ready: () => ready, draw: () => M.draw(), zoom: () => M.zoom, rel: (...a) => relHTML(...a), cta: lvCta, row: (...a) => row(...a), section: (...a) => section(...a),
  changed: () => { if (S.pane === 'layers' && S.theatre === 'world') renderLayers(); }});

/* opening, hover text and switches for all of the above */
const LV_KIND = {ac: acDetail, ship: shipDetail, notam: noteDetail, base: baseDetail, li: liDetail, cam: x => CAMS.detail(x.c), war: x => WARS.detail(x)};
function skyOpen(id, o) {
  if (/^cam-/.test(id)) return {id: -800020, kind: 'cam', lng: o.lng, lat: o.lat, c: o, key: o.k, n: o.n};
  if (/^li-/.test(id)) return {id: -800008, kind: 'li', lng: o.p[0], lat: o.p[1], f: o.f, key: o.f.properties.id, n: o.f.properties.title};
  if (/^sea-/.test(id)) { SEA.sel = o.mmsi; return {id: -800005, kind: 'ship', lat: o.lat, lng: o.lng, s: o, n: shipName(o)}; }
  if (id === 'base-pins') return {id: -800007, kind: 'base', lat: o.lat, lng: o.lng, b: o, key: o.n, n: o.n};
  const m = ringMid(Array.isArray(o.p[0]) ? o.p : [o.p]); return {id: -800006, kind: 'notam', w: id === 'as-warn' ? 'warn' : /^as-tfr/.test(id) ? 'tfr' : 'sua', lat: m[1], lng: m[0], n_: o.n, key: o.n.n, n: o.n.n};
}
function skyTip(id, o) {
  if (/^cam-/.test(id)) return CAMS.tip(o);
  if (/^li-/.test(id)) return o.f ? {n: o.f.properties.title, kind: 'live', sub: liSub(o.f)} : {n: 'Toronto: ' + plural(o.n, 'police call'), kind: 'live', sub: 'Click to zoom in'};
  if (/^sea-/.test(id)) return {n: shipName(o), kind: 'live', sub: [shipLbl(o), countryName(o.flag), shipMoving(o) ? Math.round(o.sog) + ' knots' : 'not moving'].filter(Boolean).join(' · ')};
  if (id === 'base-pins') return {n: o.n, kind: 'live', sub: o.d};
  if (id === 'as-warn') return {n: o.n.t, kind: 'live', sub: 'EASA warning to airlines'};
  if (/^as-tfr/.test(id)) return {n: o.n.city || o.n.t, kind: 'live', sub: `${NOTE_TY[o.n.ty] || 'Closure'} · ${o.n.lo || 'ground'} to ${o.n.hi || '?'}`};
  return {n: o.n.n, kind: 'live', sub: SUA_TY[o.n.ty]};
}
function skyToggle(k) {
  if ((k === 'mil' || k === 'air') && S.layers[k]) loadTypes();
  if (k === 'sea' && S.layers.sea) { if (SEA.at) setLive('sea', 'ok'); seaPoll(); }
  if (k === 'nota' && S.layers.nota) { if (SKY.notes) setLive('nota', 'ok'); else loadNotes(); loadGeo().then(() => { SKY.czPaths = null; if (ready) M.draw(); }).catch(() => {}); }
  if (k === 'bases' && S.layers.bases) loadBases();
}
function skyLayers(sel) {
  const L = S.layers, out = [], tr = [];
  if (L.nota) out.push(...airLayers(sel));
  if (L.bases) out.push(...baseLayers());
  out.push(...CAMS.layers(S.selected === -800020 ? (byId.get(-800020) || {}).key : null, S.selected === -800008), ...liLayers());
  const sh = shipsOnMap(), ac = acOnMap();
  if (LIVE.sel && TRAIL.has('a' + LIVE.sel)) tr.push({...TRAIL.get('a' + LIVE.sel), c: [255, 214, 130, 255], w: 3});
  if (SEA.sel && TRAIL.has('s' + SEA.sel)) tr.push({...TRAIL.get('s' + SEA.sel), c: [170, 210, 255, 255], w: 3});
  for (const a of ac) if (isMil(a) && a.hex !== LIVE.sel) { const t = TRAIL.get('a' + a.hex); if (t && t.p.length > 1) tr.push({...t, c: [255, 176, 46, 95], w: 1.4}); }
  if (tr.length) out.push(new deck.PathLayer({id: 'lv-trails', data: tr.filter(t => t.p.length > 1), getPath: d => d.p, getColor: d => d.c, getWidth: d => d.w, widthUnits: 'pixels', capRounded: true, jointRounded: true}));
  if (sh.length) out.push(new deck.IconLayer({id: 'sea-ships', data: sh.sort((a, b) => (a.trade ? 0 : 1) - (b.trade ? 0 : 1)), pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat], getIcon: d => shipIcon(shipKind(d), shipMoving(d)),
    getSize: d => (d.trade ? (M.zoom < 7 ? 12 : M.zoom < 9 ? 17 : 24) : 25) * (shipMoving(d) ? 1 : .8) * (d.mmsi === SEA.sel ? 1.4 : 1), getAngle: d => shipMoving(d) ? -(Number(d.heading ?? d.cog) || 0) : 0, getColor: d => [255, 255, 255, Date.now() - d.at > 36e5 ? 130 : 255], updateTriggers: {getSize: [SEA.sel, M.zoom < 7, M.zoom < 9]}}));
  if (ac.length) out.push(new deck.IconLayer({id: 'aircraft', data: ac, pickable: true, sizeUnits: 'pixels', getPosition: a => [a.lon, a.lat], getIcon: a => acIcon(acShape(a), isMil(a)),
    getSize: a => ({heli: 30, big: 34, jet: 27, prop: 30, drone: 30, small: 25}[acShape(a)]) * (isMil(a) ? 1 : .85) * (M.zoom < 4 ? .75 : 1) * (a.hex === LIVE.sel ? 1.35 : 1), getAngle: a => -(a.track ?? a.true_heading ?? 0), getColor: a => [255, 255, 255, a.alt_baro === 'ground' ? 150 : 255], updateTriggers: {getSize: [LIVE.sel, M.zoom < 4], getIcon: !!SKY.types}}));
  return out;
}
const CU_SEA = [18.5, -86, 26.5, -73.5];
const milIn = b => [...LIVE.mil.values()].filter(a => !b || inBox(b, a.lat, a.lon)), navyIn = b => [...SEA.ships.values()].filter(s => !s.trade && shipFresh(s) && (!b || inBox(b, s.lat, s.lng)));
function kpiLive(b, name) {
  const m = milIn(b), n = navyIn(b), h = m.filter(a => acShape(a) === 'heli').length, cu = b === CU_SEA ? [...SEA.ships.values()].filter(s => s.trade && shipFresh(s) && toCuba(s)) : [];
  return group('Live now', [S.layers.mil && LIVE.mil.size ? card({l: 'Military aircraft', dot: '#ffb02e', v: m.length, s: `${name}${h ? ', ' + plural(h, 'helicopter') : ''}`}) : '', S.layers.sea && SEA.at ? card({l: 'Navy and coast guard', dot: SHIP_COL.navy, v: n.length, s: name + ', last 24 h'}) : '',
    b === CU_SEA && S.layers.sea && S.layers.ships && cu.length ? card({l: 'Ships bound for Cuba', dot: SHIP_COL.cargo, v: cu.length, s: 'destination typed by crew'}) : '', !b && S.layers.nota && SKY.notes ? card({l: 'Conflict-zone warnings', dot: WARN_COL, v: warnsNow().length, s: 'EASA, to airlines'}) : ''].filter(Boolean));
}
const skyRows = () => row('mil', 'Military aircraft', `<img class="pinsw" src="${acIcon('jet', true).url}" alt="">`, LIVE.mil.size || '', 'Every military plane and helicopter that is broadcasting, worldwide. Click one for its type, height, speed and operator')
  + row('air', 'All flights in view', `<img class="pinsw" src="${acIcon('big', false).url}" alt="">`, '', 'All aircraft within about 450 km of the map centre. Refreshes every 12 seconds')
  + row('sea', 'Navy and coast guard ships', `<img class="pinsw" src="${shipIcon('navy', true).url}" alt="">`, navyIn().length || '', 'Government ships that broadcast their position. Faded if not heard for an hour')
  + row('ships', 'Cargo ships and tankers', `<img class="pinsw" src="${shipIcon('tanker', true).url}" alt="">`, '', 'Merchant ships, shown with the ship layer on and once you zoom in')
  + row('nota', 'Airspace closures and warnings', `<span class="pinsw"><span class="zsw"><i style="background:${NOTE_COL}"></i><i style="background:${WARN_COL}"></i></span></span>`, SKY.notes ? notesNow().length + warnsNow().length : '', 'Red: areas the FAA has closed. Amber dashes: EASA conflict-zone warnings and military warning areas')
  + row('bases', 'Naval stations and air bases', `<img class="pinsw" src="${baseIcon('naval', 0).url}" alt="">`, SKY.bases ? SKY.bases.length : '', 'Major bases at their published position. Appear as you zoom in');
const skyNote = () => `<div class="lnote">Aircraft: <a href="https://www.adsb.lol/" target="_blank" rel="noopener noreferrer">adsb.lol</a> (ODbL). Ships: <a href="https://openwaters.io/ais/" target="_blank" rel="noopener noreferrer">Open Waters AIS</a> and <a href="https://www.aishub.net" target="_blank" rel="noopener noreferrer">AISHub</a>, volunteer receivers, so open sea has gaps. Airspace: FAA and EASA. Only craft that choose to broadcast appear. Not for navigation or flight planning.</div>`;

/* ---------- incidents: S2 Underground Common Intelligence Picture ---------- */
const IR_T = {us: {lbl: 'US strikes', hex: '#5aa9ff'}, missile: {lbl: 'Iranian missile strikes', hex: '#ff483a'}, ship: {lbl: 'Ships sunk or struck', hex: '#ffb02e'},
  drone: {lbl: 'Drone & anti-tank strikes', hex: '#ff7ad9'}, loss: {lbl: 'Aircraft & warships lost', hex: '#c084fc'}, naval: {lbl: 'Mines & interdictions', hex: '#2dd4bf'}, other: {lbl: 'Other', hex: '#aab4c3'}};
const W_T = {shooting: {lbl: 'Shootings', hex: '#ff483a'}, stabbing: {lbl: 'Stabbings', hex: '#ff7a59'}, bomb: {lbl: 'Bombs, IEDs & chemical', hex: '#ffb02e'}, arson: {lbl: 'Arson', hex: '#ff9a3c'},
  ramming: {lbl: 'Vehicle rammings', hex: '#f7c83c'}, riot: {lbl: 'Riots & unrest', hex: '#c084fc'}, strike: {lbl: 'Military strikes', hex: '#5aa9ff'},
  sabotage: {lbl: 'Sabotage & vandalism', hex: '#2dd4bf'}, violence: {lbl: 'Killings & assaults', hex: '#ff5d8f'}, other: {lbl: 'Other', hex: '#aab4c3'}};
const REGION = {ir: 'Iran & Gulf', eu: 'Europe', oc: 'Rest of world', us: 'United States'};
const incT = x => (x.r === 'ir' ? IR_T : W_T)[x.c] || W_T.other;
const INC = {};
let incP = null, s2iP = null;
// S2 Underground's own map symbols (picture markers from their layers)
function loadS2Icons() {
  if (!s2iP) s2iP = fetch('data/s2icons.json?' + Math.floor(Date.now() / 864e5)).then(r => r.ok ? r.json() : null).then(j => { INC.ic = j; if (ready) M.draw(); }).catch(() => { s2iP = null; });
  return s2iP;
}
// [icon id, size] for a layer key and raw type, or null
function s2Icon(layer, raw) {
  const L = INC.ic && INC.ic.layers[layer]; if (!L) return null;
  const k = L.m[raw] || L.m[String(raw).replace(/\s+/g, '')] || L.d; return k && INC.ic.icons[k[0]] ? k : null;
}
const s2Def = (k) => { const I = INC.ic.icons[k]; return {id: 's2' + k, url: I.u, width: I.w, height: I.h}; };
function loadInc() {
  loadS2Icons();
  if (incP) return incP;
  incP = loadData('s2.js').then(() => {
    const G = window.GEO_S2 || {items: []}; let i = 0;
    INC.meta = G; INC.err = false;
    INC.items = G.items.map(a => { const id = -710000 - (i++);
      if (a.d && a.d > todayISO) a = {...a, dx: a.d, d: null};
      const x = {...a, id, kind: 'inc', date: a.d, dn: a.d ? dayNum(a.d) : null, at: a.d ? a.d + 'T12:00:00' : null,
        k: Object.values(a.cas || {}).reduce((s, v) => s + v[0], 0), w: Object.values(a.cas || {}).reduce((s, v) => s + v[1], 0),
        hay: [a.t, a.n, a.o, a.m, REGION[a.r]].join(' ').toLowerCase()};
      x.nm = a.n; x.n = incTitle(x); byId.set(id, x); return x; });
    // S2 logs every impact point of a strike on its own: one post, one day, one kind of attack within 2 km is one event here
    const twin = SameStory.mergePoints(INC.items, a => a.d ? a.d + a.t : null, (a, b) => kmBetween(a, b) < 2 && (a.u.length || b.u.length ? a.u.some(u => b.u.includes(u)) : a.nm === b.nm), a => (a.o || '').length + (a.k + a.w ? 1e3 : 0));
    for (const [x, lead] of twin) {   // the same toll copied onto every point counts once; different tolls add up
      const c = JSON.stringify(x.cas || {}); lead._c = lead._c || new Set([JSON.stringify(lead.cas || {})]);
      if (!lead._c.has(c) && x.k + x.w) { lead._c.add(c); lead.cas = {...lead.cas}; for (const [g, v] of Object.entries(x.cas)) lead.cas[g] = [(lead.cas[g] || [0, 0])[0] + v[0], (lead.cas[g] || [0, 0])[1] + v[1]]; lead.k += x.k; lead.w += x.w; }
      byId.set(x.id, lead);
    }
    INC.items = INC.items.filter(a => !twin.has(a));
    INC.ir = INC.items.filter(a => a.r === 'ir'); INC.w = INC.items.filter(a => a.r !== 'ir');
    renderLayers(); if (ready) M.draw(); refresh();
  }).catch(() => { incP = null; if (INC.items) return; INC.items = INC.ir = INC.w = []; INC.err = true; refresh(); });
  return incP;
}
function incTitle(x) {
  const o = (x.o || '').split(/(?<=[.!?])\s|\s·\s/)[0].replace(/\.$/, '');
  if (o && o.length > 8 && o.length < 110 && o.toLowerCase() !== x.t.toLowerCase()) return o;
  return x.r === 'ir' && x.n && !/^warning\b/i.test(x.n) && x.n.toLowerCase() !== x.t.toLowerCase() ? x.t + ' · ' + x.n : x.t;
}
function incFiltered(region) {
  const r = region === 'ir' && S.when === 'last7' && irBehind() ? [irLast() - 6, irLast()] : dayRange(), q = S.q;   // the Iran log runs late: the wall shows the last week it covers
  const L = region === 'ir' ? INC.ir : INC.w;
  return (L || []).filter(a => (region === 'ir' ? S.layers['i_' + a.c] !== false : S.layers['wc_' + a.c] !== false) && (!r || a.s === 'dto' || (a.dn !== null && a.dn >= r[0] && a.dn <= r[1])) && (!q || a.hay.includes(q)));
}
const casTxt = x => x.k || x.w ? [x.k ? `${x.k} killed` : '', x.w ? `${x.w} wounded` : ''].filter(Boolean).join(', ') : '';
const incLine = a => { const T = incT(a); return {id: a.id, t: a.n, lbl: a.t, col: T.hex, at: a.date, sub: [a.r !== 'ir' ? REGION[a.r] : a.nm && /^warning\b/i.test(a.nm) ? 'UKMTO ' + a.nm.replace(/^warning\s*/i, '') : '', a.pts > 1 ? a.pts + ' impact points' : '', casTxt(a)].filter(Boolean).join(' · ')}; };
function renderIran() {
  $('#feedTitle').textContent = 'Events';
  if (!INC.items) { $('#feed').innerHTML = '<div class="empty">Loading the Iran tracker…</div>'; setStats([['–', 'Events'], ['–', 'US strikes'], ['–', 'Iranian missiles']]); return; }
  if (ready) M.draw();
  const L = incFiltered('ir'); S.incList = L;
  setStats([[L.length, 'Events'], [L.filter(a => a.c === 'us').length, 'US strikes'], [L.filter(a => a.c === 'missile').length, 'Iranian missiles']]);
  $('#feedCount').textContent = 'S2 Underground';
  if (INC.err || !INC.ir.length) { $('#feed').innerHTML = '<div class="empty">No events collected yet. The first batch arrives within 30 minutes.</div>'; return; }
  // where the log stops short of the chosen days, say so and list what the news reported there
  const r = dayRange(), last = irLast(), gap = irBehind() && (!r || r[1] > last), none = gap && r && r[0] > last,
    N = gap ? irNews().filter(n => { const d = newsDay(n); return (!r || (d >= r[0] && d <= r[1])) && (!S.q || n.hay.includes(S.q)); }).slice(0, 8) : [];
  const note = gap ? `<div class="lognote"><b>${!none ? `Events are logged up to ${fmtDate(isoOf(last))}` : `Nothing logged ${{today: 'today', yesterday: 'yesterday', week: 'this week', month: 'this month'}[S.when] || 'for these days'} yet`}</b><span>S2 Underground logs these by hand and has only reached ${fmtDate(isoOf(last))}.${N.length ? ' Until it catches up, here is what the news reported.' : ''}</span></div>` + dayRows(N.map(irNewsRow)) : '';
  if (!L.length) { $('#feed').innerHTML = note + (none ? '' : `<div class="empty">${S.q ? 'No events match your search in this period.' : 'No events of the kinds switched on in this period.'}</div>`) + (last > -Infinity && !S.q ? irLatestBtn() : ''); return; }
  $('#feed').innerHTML = note + (S.q ? '' : wireCard(wireLatest(/middle east|iran|gulf|hormuz|israel|saudi|yemen|iraq|kuwait|red sea/i), 'S2 Wire · latest on the region')) + feedRows(L, incLine);
}
// S2 logs Iran events by hand, often days late. The last day it covers, and whether that leaves today and yesterday out
const irLast = () => { const T = dayNum(todayISO); return Math.max(-Infinity, ...(INC.ir || []).filter(a => a.dn != null && a.dn <= T).map(a => a.dn)); };
const irBehind = () => { const l = irLast(); return isFinite(l) && dayNum(todayISO) - l >= 2; };
// headlines of something that happened in Iran or the Gulf (a ship hit, an aircraft downed, a strike carried out), not talk about it
const GULF_AT = /\biran|hormuz|persian gulf|gulf of oman|gulf region|\birgc\b|revolutionary guard|tehran/i,
  GULF_DID = /\b(tankers?|vessels?|ships?|carriers?)\b.*\b(struck|hit|hits|hitting|mines?|fire|explodes?|sunk|sinks?|attack(ed)?|seized?|disabled?)\b|\b(disables?|seizes?|sinks?|attack(s|ed|ing)|destroy(s|ed)?|downed|downs|shoots? down|shot down|strikes?|struck|hits?|bomb(s|ed)|launch(es|ed))\b.*\b(tankers?|vessels?|ships?|carriers?|drones?|jets?|aircraft|base|missiles?|sites?|facilit(y|ies)|port|airport)\b/i,
  GULF_TALK = /\b(weighs?|threat(s|en|ens|ened)?|warn(s|ed)?|plans?|could|would|may|might|if|over|talks?|study|condemns?|vows?|urges?|considers?|orders?|prices?)\b/i;
const newsDay = n => { const d = isoDay(n.at || n.seen); return d ? dayNum(d) : null; };
function irNews() {
  if (!irBehind()) return [];
  const l = irLast(), T = dayNum(todayISO);
  return (NEWS.items || []).filter(n => { const d = newsDay(n); return d > l && d <= T && GULF_AT.test(n.t) && GULF_DID.test(n.t) && !GULF_TALK.test(n.t); }).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}
const irNewsRow = n => ({id: n.id, t: n.t, lbl: 'News', col: NEWS_HEX, at: n.at || n.seen, sub: domain(n.url)});
const irLatestBtn = () => { const l = irLast(); return `<button class="more" id="irLatest">Show the last week logged, ${fmtDate(isoOf(l - 6))} to ${fmtDate(isoOf(l))}</button>`; };
const irWeekLbl = () => irBehind() ? `7 days to ${fmtDate(isoOf(irLast()))}, where the log stops` : 'Last 7 days';

/* ---------- The Wire: S2 Underground's daily report, paragraph by paragraph, pinned by region ---------- */
const WIRE = {};
let wireP = null;
const WIRE_ICON = svgUri('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff7dc"/><stop offset=".5" stop-color="#e9c46f"/><stop offset="1" stop-color="#a77a2c"/></linearGradient></defs><circle cx="32" cy="32" r="27" fill="#141820" fill-opacity=".82" stroke="url(#g)" stroke-width="3"/><path d="M32 13 35.2 28.8 51 32 35.2 35.2 32 51 28.8 35.2 13 32 28.8 28.8Z" fill="url(#g)"/><circle cx="32" cy="32" r="3" fill="#fff"/></svg>');
function loadWire() {
  if (wireP) return wireP;
  wireP = loadData('wire.js').then(() => {
    const W = window.GEO_WIRE || {reports: []}; let i = 0;
    WIRE.meta = W; WIRE.library = W.library || [];
    WIRE.reports = W.reports.map(r => { const id = -720000 - (i++); const x = {...r, id, kind: 'wirerep', n: r.title, date: r.d, dn: dayNum(r.d), at: r.d + 'T' + r.z.slice(0, 2) + ':' + r.z.slice(2) + ':00Z', lat: 20, lng: 0}; byId.set(id, x); return x; });
    WIRE.items = [];
    for (const r of WIRE.reports) for (const it of r.items) { const id = -730000 - (i++);
      const x = {...it, id, kind: 'wire', rep: r, n: it.place, date: r.d, dn: r.dn, at: r.at, lat: it.loc ? it.loc.lat : 20, lng: it.loc ? it.loc.lng : 0, placed: !!it.loc, hay: (it.place + ' ' + it.text + ' ' + (it.cmt || '')).toLowerCase()};
      byId.set(id, x); WIRE.items.push(x); }
    renderLayers(); if (ready) M.draw(); refresh();
  }).catch(() => { wireP = null; if (WIRE.reports) return; WIRE.reports = WIRE.items = []; WIRE.library = []; refresh(); });
  return wireP;
}
// on the map: paragraphs of the last 7 days that name an exact place (an air base, a port), the latest for each. "Middle East" is not a place to pin
function wireOnMap() {
  const since = dayNum(todayISO) - 7, seen = new Set(), out = [];
  for (const x of WIRE.items || []) { if (!x.placed || x.dn < since) continue; const k = x.loc.n.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(x); }
  return out;
}
function wireFiltered() {
  const r = dayRange(), q = S.q;
  return (WIRE.items || []).filter(x => (!r || (x.dn >= r[0] && x.dn <= r[1])) && (!q || x.hay.includes(q)));
}
const wireSnip = (t, n = 150) => { t = (t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; };
const wireLatest = re => (WIRE.items || []).find(x => re.test(x.place));
function wireCard(x, label) {
  if (!x) return '';
  return `<button class="wirecard" data-id="${x.id}"><span class="wl"><img src="${WIRE_ICON}" alt="">${esc(label || 'S2 Wire')}<em>${fmtDate(x.date)}</em></span><b>${esc(x.kind === 'wirerep' ? (x.blufS || x.bluf) : x.place)}</b>${x.kind === 'wire' ? `<span>${esc(wireSnip(x.text))}</span>` : ''}</button>`;
}

/* reference layers: sites, infrastructure, cables (refreshed weekly, loaded when switched on) */
const REF = {}, refP = {};
function loadRef(k) {
  if (refP[k]) return refP[k];
  refP[k] = fetch(`data/ref-${k}.json?` + Math.floor(Date.now() / 864e5)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => { for (const l of ['sites', 'infra', 'pla', 'sau']) if (d[l]) { const seen = new Set(); d[l] = d[l].filter(o => { const q = [o[0].toFixed(3), o[1].toFixed(3), o[3], o[4]].join('|'); return !seen.has(q) && seen.add(q); }); }
      REF[k] = d; renderLayers(); if (ready) M.draw(); })
    .catch(() => { refP[k] = null; REF[k] = {err: true}; toast('That layer is still being collected. Try again in a few minutes.'); });
  return refP[k];
}
const SITE_T = {nuclear: {lbl: 'Nuclear', hex: '#f7e463'}, missile: {lbl: 'Missile', hex: '#ff483a'}, air: {lbl: 'Air', hex: '#5aa9ff'}, ad: {lbl: 'Air defence & radar', hex: '#2dd4bf'},
  naval: {lbl: 'Naval & ports', hex: '#60a5fa'}, bunker: {lbl: 'Bunkers & tunnels', hex: '#a78bfa'}, ammo: {lbl: 'Ammunition', hex: '#ff9a3c'}, energy: {lbl: 'Energy', hex: '#facc15'}, ground: {lbl: 'Ground forces', hex: '#94a3b8'}, other: {lbl: 'Other', hex: '#aab4c3'}};
const DOT = svgUri('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13" fill="#fff" stroke="#000" stroke-opacity=".5" stroke-width="2"/></svg>');
const FUEL = {coal: '#9a8478', 'natural gas': '#f59e0b', nuclear: '#f7e463', hydroelectric: '#38bdf8', wind: '#a7f3d0', solar: '#fde047', petroleum: '#fb7185', batteries: '#c084fc', biomass: '#86efac', geothermal: '#f97316', other: '#94a3b8'};
const fuelHex = f => FUEL[(f || '').toLowerCase()] || FUEL.other;
const voltHex = v => v >= 700 ? '#ff7ad9' : v >= 500 ? '#ffb02e' : '#ffe08a';
function refLayers(sel) {
  const out = [], L = S.layers, z = M.zoom, I = S.theatre === 'iran', W = S.theatre === 'world';
  const s2sites = (id, layer, data, col, r, extra = {}) => {
    if (!INC.ic) return dots(id, data, col, r, extra);
    const f = typeof r === 'function' ? 1 : Math.max(.5, Math.min(1, r / 5));
    return new deck.IconLayer({id, data, pickable: true, sizeUnits: 'pixels', alphaCutoff: .05, getPosition: d => [d[0], d[1]],
      getIcon: d => { const k = s2Icon(layer, d[7]); return k ? s2Def(k[0]) : {id: 's2dot', url: DOT, width: 32, height: 32, mask: true}; },
      getColor: d => s2Icon(layer, d[7]) ? [255, 255, 255, 255] : hex(SITE_T[d[2]].hex), getSize: d => { const k = s2Icon(layer, d[7]); return Math.max(11, Math.min(28, (k ? k[1] : 14) * f)); }, updateTriggers: {getSize: f}});
  };
  const dots = (id, data, col, r, extra = {}) => new deck.ScatterplotLayer({id, data, pickable: true, getPosition: d => [d[0], d[1]], radiusUnits: 'pixels', getRadius: r,
    getFillColor: col, stroked: true, getLineColor: [8, 10, 14, 200], getLineWidth: .6, lineWidthUnits: 'pixels', ...extra});
  if (I && REF.iran && !REF.iran.err) {
    const R = REF.iran;
    if (L.i_mines) out.push(new deck.PolygonLayer({id: 'ref-mines', data: R.mines.filter(m => m.p.length > 3), getPolygon: d => d.p, pickable: true, getFillColor: [255, 72, 58, 40], getLineColor: [255, 72, 58, 220], getLineWidth: 1.4, lineWidthUnits: 'pixels'}));
    if (L.i_pipes) out.push(new deck.PathLayer({id: 'ref-gpipes', data: R.pipes, getPath: d => d.p, pickable: true, getColor: d => /propos|plan/i.test(d.s) ? [250, 204, 21, 110] : [250, 204, 21, 210], getWidth: 1.6, widthUnits: 'pixels'}));
    if (L.i_sites) out.push(s2sites('ref-sites', 'sites', R.sites, d => hex(SITE_T[d[2]].hex, 200), z < 6 ? 2.6 : z < 8 ? 3.6 : 5));
    if (L.i_infra) out.push(s2sites('ref-infra', 'infra', R.infra, d => hex(SITE_T[d[2]].hex, 220), z < 6 ? 2.6 : 4));
  }
  if (W && REF.world && !REF.world.err) {
    const R = REF.world;
    if (L.w_cab) {
      out.push(new deck.PathLayer({id: 'ref-cables', data: R.cableSegs || (R.cableSegs = R.cables.flatMap(c => c.p.map(p => ({c, p})))), getPath: d => d.p, pickable: true, wrapLongitude: true, getColor: [56, 189, 248, 120], getWidth: 1.1, widthUnits: 'pixels', autoHighlight: true, highlightColor: [255, 255, 255, 200]}));
      if (z >= 3.5) out.push(dots('ref-landing', R.landing, [125, 211, 252, 230], 2.6));
    }
    if (L.w_pla) out.push(s2sites('ref-pla', 'pla', R.pla, d => hex(SITE_T[d[2]].hex, 235), 4.5, {getLineColor: [255, 255, 255, 220], getLineWidth: 1}));
    if (L.w_sau) out.push(s2sites('ref-sau', 'sau', R.sau, d => hex(SITE_T[d[2]].hex, 235), 4, {getLineColor: [255, 255, 255, 220], getLineWidth: 1}));
  }
  if (W && REF.us && !REF.us.err) {
    const R = REF.us;
    if (L.us_pipe) out.push(new deck.PathLayer({id: 'ref-pipes', data: R.pipes, getPath: d => d.p, pickable: true, getColor: d => d.t === 'petro' ? [251, 113, 133, 190] : [245, 158, 11, 120], getWidth: d => d.t === 'petro' ? 1.6 : 1, widthUnits: 'pixels'}));
    if (L.us_grid) {
      out.push(new deck.PathLayer({id: 'ref-tx', data: R.tx, getPath: d => d.p, pickable: true, getColor: d => hex(voltHex(d.v), 170), getWidth: d => d.v >= 500 ? 1.6 : 1, widthUnits: 'pixels'}));
      if (z >= 5) out.push(dots('ref-subs', R.subs, d => hex(voltHex(d[3]), 230), z < 7 ? 2.4 : 3.6));
    }
    if (L.us_pow) out.push(dots('ref-plants', R.plants, d => hex(fuelHex(d[3]), 225), d => Math.max(2.2, Math.min(9, Math.sqrt(d[4]) / 6)) * (z < 5 ? 1 : 1.4), {updateTriggers: {getRadius: z < 5}}));
    if (L.us_mil) out.push(dots('ref-mil', R.mil, [134, 239, 172, 230], z < 5 ? 3 : 4.5, {getLineColor: [255, 255, 255, 220], getLineWidth: 1}));
  }
  return out;
}
function refObj(id, o) {
  const P = (lng, lat) => ({lat, lng});
  switch (id) {
    case 'ref-sites': return {...P(o[0], o[1]), ic: INC.ic ? s2Icon('sites', o[7]) : null, rk: 'site', tag: 'Military site · Iran', n: o[4] || o[3], sub: [o[3], o[5]].filter(Boolean).join(' · '), col: SITE_T[o[2]].hex, src: 's2'};
    case 'ref-infra': return {...P(o[0], o[1]), ic: INC.ic ? s2Icon('infra', o[7]) : null, rk: 'site', tag: 'Gulf infrastructure', n: o[4] || o[3], sub: [o[3], o[6], o[5]].filter(Boolean).join(' · '), col: SITE_T[o[2]].hex, src: 's2'};
    case 'ref-pla': return {...P(o[0], o[1]), ic: INC.ic ? s2Icon('pla', o[7]) : null, rk: 'site', tag: 'China · PLA site', n: o[4] || o[3], sub: [o[3], o[5], o[6] ? o[6] + ' personnel' : ''].filter(Boolean).join(' · '), col: SITE_T[o[2]].hex, src: 's2'};
    case 'ref-sau': return {...P(o[0], o[1]), ic: INC.ic ? s2Icon('sau', o[7]) : null, rk: 'site', tag: 'Saudi Arabia · site', n: o[4] || o[3], sub: [o[3], o[5], o[6] ? o[6] + ' personnel' : ''].filter(Boolean).join(' · '), col: SITE_T[o[2]].hex, src: 's2'};
    case 'ref-landing': return {...P(o[0], o[1]), rk: 'landing', tag: 'Cable landing station', n: o[2], sub: o[3], col: '#7dd3fc', src: 'cable'};
    case 'ref-plants': return {...P(o[0], o[1]), rk: 'plant', tag: 'Power plant', n: o[2], sub: `${o[3]} · ${o[4].toLocaleString()} MW${o[5] ? ' · ' + o[5] : ''}`, col: fuelHex(o[3]), src: 'eia'};
    case 'ref-subs': return {...P(o[0], o[1]), rk: 'sub', tag: 'Substation', n: o[2] && !/^unknown/i.test(o[2]) ? o[2] : 'Substation', sub: `${o[3]} kV${o[4] ? ' · ' + o[4] : ''}`, col: voltHex(o[3]), src: 'hifld'};
    case 'ref-mil': return {...P(o[0], o[1]), rk: 'mil', tag: 'US military installation', n: o[2], sub: [o[3], o[4], o[5]].filter(Boolean).join(' · '), col: '#86efac', src: 'mirta'};
    case 'ref-cables': { o = o.c || o; const m = o.p[0][Math.floor(o.p[0].length / 2)]; return {...P(m[0], m[1]), rk: 'cable', tag: 'Submarine cable', n: o.n, sub: [o.y ? 'in service ' + o.y : '', o.km ? Math.round(o.km).toLocaleString() + ' km' : '', o.cap ? (/^\d+$/.test(o.cap) ? (+o.cap).toLocaleString() + ' Gbps' : o.cap) : ''].filter(Boolean).join(' · '), col: '#38bdf8', u: o.u, src: 'cable'}; }
    case 'ref-tx': { const m = o.p[Math.floor(o.p.length / 2)]; return {...P(m[0], m[1]), rk: 'tx', tag: 'Transmission line', n: `${o.v} kV line`, sub: o.o && !/^not available/i.test(o.o) ? o.o : '', col: voltHex(o.v), src: 'hifld'}; }
    case 'ref-pipes': case 'ref-gpipes': { const m = o.p[Math.floor(o.p.length / 2)]; return {...P(m[0], m[1]), rk: 'pipe', tag: id === 'ref-gpipes' ? 'Gulf / Caspian pipeline' : o.t === 'petro' ? 'Petroleum products pipeline' : 'Natural gas liquids pipeline', n: o.n || 'Pipeline', sub: o.s || '', col: '#fb7185', src: id === 'ref-gpipes' ? 's2' : 'hifld'}; }
    case 'ref-mines': { const m = o.p[0]; return {...P(m[0], m[1]), ic: INC.ic ? s2Icon('sites', 'Minefield') : null, rk: 'mine', tag: 'Reported minefield', n: o.n || 'IRGC Navy minefield', sub: 'S2 Underground estimate', col: '#ff483a', src: 's2'}; }
  }
  return null;
}
const REF_SRC = {s2: ['S2 Underground CIP', 'https://www.arcgis.com/apps/mapviewer/index.html?webmap=204a59b01f4443cd96718796fd102c00'], cable: ['Global submarine cable map', 'https://www.submarinecablemap.com/'],
  eia: ['US Energy Information Administration', 'https://www.eia.gov/electricity/data/eia860m/'], hifld: ['HIFLD open data (DHS)', 'https://hifld-geoplatform.hub.arcgis.com/'], mirta: ['DoD MIRTA dataset', 'https://www.acq.osd.mil/eie/imr/rpid/']};
function openRef(id, o) {
  const r = refObj(id, o); if (!r) return;
  const x = {...r, id: -800010, kind: 'ref'};
  byId.set(x.id, x); S.selected = x.id; renderDetail(x); if (ready) { M.draw(); M.flyTo(x); }
}

/* ---------- world news (Disclose.tv headlines, placed by country) ---------- */
const NEWS = {};
let newsP = null;
function loadNews() {
  if (newsP) return newsP;
  newsP = loadData('news.js').then(() => {
    const N = window.GEO_NEWS || {items: []}; let i = 0;
    NEWS.err = false; NEWS.solid = new Set(N.solid || []);
    NEWS.items = oneEach(N.items.map(a => { const id = -500000 - (i++); const iso = (a.at || a.seen || '').slice(0, 10);
      const x = {...a, src: a.src || 'disclose', id, kind: 'news', n: a.t, date: iso || null, dn: iso ? dayNum(iso) : null, placed: !!a.loc, lat: a.loc ? a.loc.lat : 20, lng: a.loc ? a.loc.lng : 0, o: a.o || (a.via || '').split(',').map(s => s.trim()).filter(Boolean), keys: [a.key || a.url], hay: (a.t + ' ' + a.d + ' ' + a.places.map(p => p.name).join(' ')).toLowerCase()};
      byId.set(id, x); return x; }));
    NEWS.about = new Map(NEWS.items.flatMap(a => a.places.map(p => [p.k || p.iso, p])));
    buildNewsPlaces(); renderLayers(); if (ready) M.draw(); refresh();
  }).catch(() => { newsP = null; if (NEWS.items) return; NEWS.items = []; NEWS.err = true; refresh(); });
  return newsP;
}
// how solid a story is, by who reported it: two proper newsrooms High, one Good, otherwise Mixed. Same rule as rate() in tools/build_alerts.py
const newsBomb = x => BOMB.all.find(a => a.key && x.keys.includes(a.key));
const newsRel = x => { const b = newsBomb(x); if (b) return b.rel; const n = new Set(x.o.map(o => o.toLowerCase()).filter(o => NEWS.solid.has(o))).size; return n >= 2 ? 'high' : n ? 'good' : 'mixed'; };
// one entry per story: the most solid report leads, the others are listed inside it
const newsRank = x => ({high: 4, good: 2}[newsRel(x)] || 0) + (x.loc ? 1 : 0) + (x.d ? .5 : 0) - (x.src === 'afpost' ? 1 : 0) - (/news\.google|trib\.al/.test(x.url) ? .5 : 0) - (/\b(to meet|will|plans? to|to host)\b/i.test(x.t) ? 3 : 0);
function oneEach(L) {
  return SameStory.group(L.map(x => ({t: x.t, d: x.d, url: x.url, at: x.at || x.seen, loc: pinKey(x), ev: x.ev, rank: newsRank(x)}))).map(g => {
    const [x, ...rest] = g.map(i => L[i]); if (!rest.length) return x;
    x.also = rest; if (rest.some(r => r.top)) x.top = 1; x.o = [...new Set([x, ...rest].flatMap(r => r.o))]; x.keys = [x, ...rest].flatMap(r => r.keys);
    for (const r of rest) { byId.set(r.id, x); x.hay += ' ' + r.hay; x.img = x.img || r.img; if (!x.loc && r.loc) Object.assign(x, {loc: r.loc, placed: true, lat: r.lat, lng: r.lng}); for (const p of r.places) if (!x.places.some(q => (q.k || q.iso) === (p.k || p.iso))) x.places = [...x.places, p]; }
    return x;
  }).sort((a, b) => (b.at || b.seen).localeCompare(a.at || a.seen));
}
const pinKey = a => a.loc ? `x:${a.loc.lat.toFixed(2)},${a.loc.lng.toFixed(2)}` : '';
function newsFiltered(ignorePlace) {
  const r = dayRange(), q = S.q;
  return (NEWS.items || []).filter(a => (!r || (a.dn !== null && a.dn >= r[0] && a.dn <= r[1])) && (!q || a.hay.includes(q)) && (ignorePlace || !S.newsPlace || placeKeys(S.newsPlace).some(k => k === pinKey(a) || a.places.some(p => (p.k || p.iso) === k))));
}
// pins come only from stories whose source names an exact place (loc, set by tools/places.py); a story about a country or a capital stays in the feeds
// and only from the big ones (top, set by tools/headline.py); the News tab, the News filter and a search reach the rest
const topNews = L => (NEWS.items || []).some(a => a.top) ? L.filter(a => a.top) : L;
function buildNewsPlaces() {
  const m = new Map();
  for (const a of topNews(newsFiltered(true))) if (a.loc) { const k = pinKey(a), e = m.get(k) || {name: a.loc.n, iso: a.loc.iso, lat: a.loc.lat, lng: a.loc.lng, k, n: 0, ids: []}; e.n++; e.ids.push(a.id); m.set(k, e); }
  NEWS.places = [...m.values()].sort((a, b) => a.n - b.n);
}
/* Places that would overlap on screen at this zoom share one pin. The number is the count of distinct stories. */
function newsPins() {
  const P = NEWS.places || [], z = Math.round(M.zoom || 3), scale = 256 * 2 ** z / (2 * Math.PI), out = [];
  const xy = p => [scale * (p.lng * Math.PI / 180 + Math.PI), scale * (Math.PI - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, p.lat)) * Math.PI / 360)))];
  for (const p of [...P].sort((a, b) => b.n - a.n)) {
    const [x, y] = xy(p), c = out.find(c => Math.hypot(c.x - x, c.y - y) < 30);
    if (c) { c.keys.push(p.k); c.names.push(p.name); for (const id of p.ids) c.ids.add(id); }
    else out.push({x, y, lat: p.lat, lng: p.lng, keys: [p.k], names: [p.name], ids: new Set(p.ids)});
  }
  return out.map(c => ({lat: c.lat, lng: c.lng, k: c.keys.join('|'), name: c.names.length > 1 ? `${c.names[0]} and nearby` : c.names[0], names: c.names, n: c.ids.size})).sort((a, b) => a.n - b.n);
}
const placeKeys = k => (k || '').split('|');
const placeOf = k => (NEWS.places || []).find(p => p.k === k) || (NEWS.about && NEWS.about.get(k)) || null;
const placeName = k => { const ks = placeKeys(k), names = ks.map(x => (placeOf(x) || {}).name).filter(Boolean); return names.length ? names.slice(0, 3).join(', ') : 'Place'; };
function setNewsPlace(iso) {
  S.newsPlace = iso; S.feedLimit = 120; if (iso) setPanel(true); if (iso && S.theatre === 'world') { S.naFilter = 'news'; if (S.pane !== 'feed') setPane('feed'); } refresh(); if (ready) M.draw();
  if (iso) { const p = newsPins().find(x => x.k === iso) || placeOf(iso); toast(`Showing news about ${p ? (p.names && p.names.length > 1 ? p.names.slice(0, 3).join(', ') : p.name) : iso}. Click again to clear.`); }
}
const ago = s => { if (!s) return ''; const t = new Date(s).getTime(); if (!Number.isFinite(t)) return ''; const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
// the News tab (news-tab.js) shows every story as text; it reads the same merged stories as the World feed
let NT = null;
const NONE = [];
const newsTab = () => NT = NT || NewsTab({$, S, fetchData, esc, escU, isPhone, domain, rowTime, whenTxt, isoDay, dayLabel, fmtDate, relTag, news: () => NEWS.items || NONE, cuba: () => CUBA.items || NEWS.items ? cubaAll() : NONE, wire: () => WIRE.reports || NONE});
$('#feed').addEventListener('click', e => { if (e.target.closest('#clearPlace')) setNewsPlace(null); });
$('#feedbar').addEventListener('click', e => { if (e.target.closest('#clearPlace')) setNewsPlace(null); });

/* ---------- feed ---------- */
// dated rows: one heading per day, then headline over a single line of source, place and time
const isoDay = at => { if (!at) return ''; if (noClock(at)) return at.slice(0, 10); const d = new Date(at); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const noClock = at => /^\d{4}-\d\d-\d\d(T12:00:00Z?)?$/.test(at);   // sources that give a day but no time are stored as noon
const dayLabel = iso => { const n = iso ? dayNum(todayISO) - dayNum(iso) : null, d = iso && new Date(iso + 'T12:00:00'), f = o => d.toLocaleDateString('en-GB', o);
  return !iso ? 'Undated' : n === 0 ? `Today <span>${f({weekday: 'long', day: 'numeric', month: 'long'})}</span>` : n === 1 ? `Yesterday <span>${f({weekday: 'long', day: 'numeric', month: 'long'})}</span>` : f({weekday: 'long', day: 'numeric', month: 'long', ...(iso.slice(0, 4) !== todayISO.slice(0, 4) ? {year: 'numeric'} : {})}); };
const rowTime = at => !at || noClock(at) ? '' : isoDay(at) === todayISO ? ago(at) : new Date(at).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
const lineRow = o => `<button class="item line${o.id === S.selected ? ' sel' : ''}" data-id="${o.id}"><span><span class="t">${esc(o.t)}</span><span class="m"><span class="k" style="color:${o.col}">${esc(o.lbl)}</span>${o.sub ? `<span>·</span><span class="s">${esc(o.sub)}</span>` : ''}${o.time ? `<time>${o.time}</time>` : ''}</span></span>${o.img ? `<img class="thumb" src="${escU(o.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm">` : ''}</button>`;
// rows: [{id, t, lbl, col, sub, at, img}], already in date order
const dayRows = rows => { let day = null; return rows.map(o => { const d = isoDay(o.at), h = d !== day ? `<div class="dayh">${dayLabel(d)}</div>` : ''; day = d; return h + lineRow({...o, time: rowTime(o.at)}); }).join(''); };
// the visible part of a long list, with a button for the rest; toRow turns an item into a row
const feedRows = (L, toRow) => dayRows(L.slice(0, S.feedLimit).map(toRow)) + (L.length > S.feedLimit ? '<button class="more" id="moreBtn">Show more</button>' : '');
const evRow = e => ({id: e.id, t: e.n, lbl: catLabel(e), col: REP[e.cat].c, at: e.date, sub: [e.src === 'uacm' ? 'Geolocation' : '', e.l[0] ? (SRC_NAME[domain(e.l[0])] || domain(e.l[0])) : ''].filter(Boolean).join(' · ')});
function domain(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return 'link'; } }
const SRC_NAME = {'t.me': 'Telegram', 'x.com': 'X', 'twitter.com': 'X', 'youtube.com': 'YouTube', 'bsky.app': 'Bluesky', 'facebook.com': 'Facebook'};
const fmtDate = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}) : 'Undated';
const catLabel = e => e.cat === 'strike' ? STRIKE_LABEL[e.st || 'blast'] : CAT_LABEL[e.cat];
function renderFeed() {
  const L = S.list;
  $('#feedCount').textContent = L.length ? 'Newest first' : 'Nothing in this period';
  if (!L.length) { $('#feed').innerHTML = `<div class="empty">${S.when === 'today' ? 'No reports dated today yet.' : S.when === 'yesterday' ? 'No reports dated yesterday.' : 'No reports in this period.'}<br><button class="more" id="allBtn">Show this year</button></div>`; return; }
  $('#feed').innerHTML = feedRows(L, evRow);
}
$('#feed').addEventListener('click', e => {
  if (e.target.closest('#moreBtn')) { S.feedLimit += 120; if (S.theatre === 'ua') renderFeed(); else refresh(); return; }
  if (e.target.closest('#allBtn')) { setWhen('year'); return; }
  if (e.target.closest('#irLatest')) { const l = irLast(); S.custom = [isoOf(l - 6), isoOf(l)]; $('#dFrom').value = S.custom[0]; $('#dTo').value = S.custom[1]; setWhen('custom'); return; }
  const b = e.target.closest('.item'); if (b) select(+b.dataset.id, true);
});

/* ---------- UK demographics: Census 2021 ethnic group by council (ONS TS021) ---------- */
const ASY_MODES = {
  wb: {lbl: 'White British', legend: 'White British share of residents (%)', stops: [20, 40, 60, 75, 85, 95], val: z => z.wb},
};
const asyVal = z => ASY_MODES[S.asyMode].val(z), asyRate = asyVal;
const ASY = {
  stops: [[0, [40, 52, 74]], [5, [44, 94, 122]], [10, [52, 140, 146]], [20, [140, 196, 110]], [35, [246, 206, 88]], [60, [255, 120, 70]]],
  color(r) { const k = ASY_MODES[S.asyMode].stops; const s = this.stops.map((p, i) => [k[i], p[1]]); let i = s.length - 1; while (i > 0 && r < s[i][0]) i--; const a = s[i], b = s[Math.min(i + 1, s.length - 1)];
    const t = b[0] === a[0] ? 0 : Math.min(1, (r - a[0]) / (b[0] - a[0])); return [...a[1].map((c, k) => Math.round(c + (b[1][k] - c) * t)), 175]; },
};
let asyP = null;
const KEY = (v, re) => { const k = Object.keys(v).find(k => re.test(k)); return k ? v[k] : 0; };
function loadAsylum() {
  if (asyP) return asyP;
  toast('Loading Census 2021 figures…', 0);
  asyP = loadScript('data/census.js').then(() => {
    const A = window.GEO_CENSUS; let i = 0;
    ASY.meta = A;
    ASY.fc = {type: 'FeatureCollection', features: A.areas.map(a => {
      const id = -1000 - (i++), tot = a.total || 1;
      const z = {id, kind: 'asylum', n: a.n, code: a.code, pop: a.total, g: a.g, wb: (a.g['White British'] || 0) / tot * 100,
        parts: A.groups.map(gn => [gn, a.g[gn] || 0, (a.g[gn] || 0) / tot * 100])};
      const c = a.geom.type === 'Polygon' ? a.geom.coordinates[0] : a.geom.coordinates[0][0]; let sx = 0, sy = 0; for (const [x, y] of c) { sx += x; sy += y; }
      z.lng = sx / c.length; z.lat = sy / c.length; z.hay = a.n.toLowerCase(); byId.set(id, z);
      return {type: 'Feature', properties: {id}, geometry: a.geom};
    })};
    ASY.all = ASY.fc.features.map(f => byId.get(f.properties.id)); sortAsy();
    toast(''); $('#asyLegend').hidden = S.theatre !== 'uk'; setAsyMode('wb'); $('#asyAsAt').textContent = 'Census 2021 · ONS'; if (ready) M.draw();
  }).catch(() => { asyP = null; toast('Could not load the census figures.'); });
  return asyP;
}
function sortAsy() { if (ASY.all) ASY.list = [...ASY.all].sort((a, b) => asyRate(a) - asyRate(b) || asyVal(a) - asyVal(b)); }
function setAsyMode(m) {
  S.asyMode = m; sortAsy();
  const M_ = ASY_MODES[m];
  $('#asyLegend .lt').textContent = M_.legend;
  $('#asyLegend .ticks').innerHTML = M_.stops.map((s, i) => `<span>${s}${i === M_.stops.length - 1 ? '+' : ''}</span>`).join('');
  renderLayers(); if (ready) M.draw(); refresh();
  if (S.selected && byId.get(S.selected)?.kind === 'asylum') renderDetail(byId.get(S.selected));
}

/* ---------- older geolocations, loaded on demand ---------- */
let archiveP = null, ARCH = [];
function loadArchive() {
  if (archiveP) return archiveP;
  toast('Loading 20,000 older geolocations…', 0);
  archiveP = loadScript('data/archive.js').then(() => {
    const A = (window.GEO_ARCHIVE || []).map(e => ({...prepEv(e), arch: true}));
    ARCH = A; for (const e of A) { events.push(e); byId.set(e.id, e); }
    S.archiveCount = A.length; toast(''); renderLayers(); refresh();
  }).catch(() => { archiveP = null; toast('Could not load the older geolocations.'); });
  return archiveP;
}

/* ---------- Europe & North America: demographics, who governs, briefings ---------- */
const GEO = {};
let geoP = null;
function ringCentre(p) { let sx = 0, sy = 0; const r = p[0]; for (const [x, y] of r) { sx += x; sy += y; } return [sx / r.length, sy / r.length]; }
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }
const CENTRE_FIX = {RU: [38.5, 56], NO: [9.5, 61.5], FR: [2.4, 46.6], US: [-98.5, 39.5], CA: [-101, 56.5], GB: [-1.8, 52.8], HR: [16.2, 45.3]};
function loadGeo() {
  if (!geoP) geoP = Promise.all([fetch('data/geo-countries.json?v=4').then(r => r.json()), fetch('data/geo-regions.json?v=2').then(r => r.json())]).then(([c, r]) => {
    const flat = (src, kind) => Object.entries(src).flatMap(([code, o]) => o.p.map(rings => ({code, kind, rings})));
    GEO.c = c; GEO.r = r; GEO.cp = flat(c, 'ctry'); GEO.rp = flat(r, 'region');
    GEO.centre = {}; GEO.wide = {};   // wide: how many degrees of longitude the main landmass spans
    for (const [code, o] of [...Object.entries(c), ...Object.entries(r)]) {
      const big = o.p.slice().sort((a, b) => ringArea(b[0]) - ringArea(a[0]))[0];
      if (big) { const xs = big[0].map(q => q[0]); GEO.wide[code] = Math.max(...xs) - Math.min(...xs); }
      GEO.centre[code] = CENTRE_FIX[code] || (big ? ringCentre(big) : [0, 0]);
    }
  }).catch(e => { geoP = null; throw e; });
  return geoP;
}
const NAMES = {GB: 'United Kingdom', RU: 'Russia', MD: 'Moldova', MK: 'North Macedonia', BA: 'Bosnia and Herzegovina', CZ: 'Czechia', VA: 'Vatican City', XK: 'Kosovo', US: 'United States', CA: 'Canada', TR: 'Türkiye'};
Object.assign(NAMES, {CD: 'DR Congo', CG: 'Republic of the Congo', PS: 'Palestine', HK: 'Hong Kong', MO: 'Macau', MM: 'Myanmar', CI: 'Côte d\'Ivoire', KR: 'South Korea', KP: 'North Korea', LA: 'Laos', SZ: 'Eswatini'});
const DNAME = (() => { try { return new Intl.DisplayNames(['en'], {type: 'region'}); } catch (_) { return null; } })();
const ctryName = c => NAMES[c] || (DNAME && /^[A-Z]{2}$/.test(c) && (() => { try { const n = DNAME.of(c); return n !== c ? n : null; } catch (_) { return null; } })()) || (GEO.c && GEO.c[c] ? GEO.c[c].n : c);

/* metric definitions: neutral wording, every figure carries its source */
const SEQ = (a, cols) => a.map((v, i) => [v, cols[i]]);
const MET = {
  tfr: {lbl: 'Fertility rate', unit: 'children per woman', fmt: v => v.toFixed(2), d: 2, ref: 2.1, refLbl: 'replacement level 2.1',
    stops: SEQ([0.9, 1.2, 1.4, 1.6, 1.85, 2.1, 2.5, 3.2], ['#5c1530', '#8f2a3c', '#bd5148', '#d8845c', '#e9bc8a', '#ece6da', '#9cc9bd', '#4f9488']),
    desc: 'Average number of children a woman would have at current birth rates. About 2.1 keeps a population the same size without migration.'},
  mb: {lbl: 'Immigrant background', unit: '% of people aged 15–74, first + second generation', fmt: v => v.toFixed(1) + '%', d: 1,
    stops: SEQ([0, 3, 6, 10, 14, 18, 25, 35, 50], ['#17222e', '#1b3448', '#20495f', '#2a6074', '#3f7a84', '#649690', '#97b49f', '#cfd3b6', '#f3eed8']),
    desc: 'First generation: born abroad. Second generation: born in the country with at least one parent born abroad. Shown as a share of everyone aged 15–74 in private households, from the EU Labour Force Survey (Eurostat), the one source that measures this the same way across countries. The UK, US and Canada are not covered by this survey.'},
  immr: {lbl: 'New arrivals', unit: 'immigrants per 1,000 residents a year', fmt: v => v.toFixed(1), d: 1,
    stops: SEQ([0, 3, 6, 9, 12, 16, 22, 30], ['#1c1b2b', '#2e2a4a', '#45396a', '#5f4a85', '#7d5d96', '#a0749f', '#c792a8', '#efc2bf']),
    desc: 'People who moved to the country in the year and intend to stay at least 12 months, including returning citizens, per 1,000 residents. Eurostat.'},
  netmr: {lbl: 'Net migration', unit: 'per 1,000 residents a year', fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), d: 1,
    stops: SEQ([-12, -6, -2, 0, 2, 6, 12, 20], ['#6e3417', '#a35a2c', '#d39a6b', '#ece6da', '#a9c6d6', '#6f9cbc', '#3f6e9c', '#26466f']),
    desc: 'People arriving minus people leaving, per 1,000 residents. Eurostat (includes its statistical adjustment); UN estimates outside the EU.'},
  natr: {lbl: 'Births minus deaths', unit: 'per 1,000 residents a year', fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), d: 1,
    stops: SEQ([-10, -6, -3, 0, 2, 5, 10], ['#5c1530', '#9a3442', '#d08a6a', '#ece6da', '#a3c9ad', '#5f9c7c', '#2f6b52']),
    desc: 'Natural change: births minus deaths per 1,000 residents. Below zero means more people die than are born.'},
  old: {lbl: 'Aged 65+', unit: '% of population', fmt: v => v.toFixed(1) + '%', d: 1,
    stops: SEQ([6, 10, 14, 17, 20, 23, 26], ['#1a2230', '#2b3a4f', '#47566a', '#6f7681', '#9a9688', '#c7b590', '#eed3a0']),
    desc: 'Share of the population aged 65 and over. UN Population Division via the World Bank.'},
};
const SRCN = {es: 'Eurostat', wb: 'World Bank / UN', un: 'UN estimate'};
const DEM = {}, POL = {}, NA = {};
let demP = null, naP = null;
S.euMode = 'dem'; S.met = 'tfr'; S.year = null; S.naFilter = 'all';
try { const e = JSON.parse(localStorage.getItem('vantage.eu') || '{}'); Object.assign(S, {euMode: e.mode || 'dem', met: MET[e.met] ? e.met : 'tfr'}); } catch (_) {}
for (const k of ['na_gov', 'na_bwt', 'na_quake']) if (S.layers[k] === undefined) S.layers[k] = true;
const saveEU = () => { try { localStorage.setItem('vantage.eu', JSON.stringify({mode: S.euMode, met: S.met})); } catch (_) {} };

// fetch and decode every country flag while the browser is idle, so a country card opens with its flag already in place
const FLAGS = new Map();
function preloadFlags(codes) {
  const run = () => { for (const c of codes) { if (!/^[A-Z]{2}$/.test(c) || FLAGS.has(c)) continue; const im = new Image(); im.src = `flags/${c.toLowerCase()}.svg`; im.decode().catch(() => {}); FLAGS.set(c, im); } };
  (window.requestIdleCallback || (f => setTimeout(f, 300)))(run, {timeout: 1500});
}
// news pins: a rounded badge drawn once per count, in the style of Apple Maps clusters (gradient fill, white ring, soft shadow)
const NP_SCALE = 2, NP_CACHE = new Map();
function newsPinIcon(n, on) {
  const key = n + (on ? 'a' : ''); if (NP_CACHE.has(key)) return NP_CACHE.get(key);
  const label = n > 999 ? Math.round(n / 1000) + 'k' : String(n), d = Math.min(44, 23 + Math.sqrt(n) * 2.6) + (label.length > 2 ? 3 : 0), pad = 8, sz = d + pad * 2, r = d * .3;
  const cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(sz * NP_SCALE); const g = cv.getContext('2d'); g.scale(NP_SCALE, NP_SCALE);
  const tile = (off, fill) => { g.beginPath(); g.roundRect(pad - off, pad - off, d, d, r); g.fillStyle = fill; g.fill(); };
  // several stories read as a stack: the edge of a second tile shows behind the first
  if (n > 1) { tile(4, on ? '#a9873f' : '#3f8ba0'); tile(2.2, '#0a1522'); }
  g.save(); g.shadowColor = 'rgba(2,6,16,.6)'; g.shadowBlur = 8; g.shadowOffsetY = 2.5; tile(0, on ? '#ffc65c' : '#79d8ee'); g.restore();
  g.fillStyle = '#07101c'; g.font = `700 ${label.length > 2 ? 13 : 14.5}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, sz / 2, sz / 2 + .5);
  const ic = {url: cv.toDataURL(), id: 'np' + key, width: cv.width, height: cv.height, anchorY: cv.height / 2};
  NP_CACHE.set(key, ic); return ic;
}
function loadDem() {
  if (!demP) demP = Promise.all([loadData('demog.js'), loadData('politics.js'), loadGeo()]).then(() => {
    DEM.d = window.GEO_DEMOG; POL.d = cleanColours(window.GEO_POL);
    DEM.codes = DEM.d.countries.filter(c => GEO.c[c]);
    let i = 0;
    for (const c of [...DEM.codes]) {
      const [lng, lat] = GEO.centre[c];
      const x = {id: 900000 + (i++), kind: 'ctry', code: c, n: ctryName(c), lat, lng};
      byId.set(x.id, x); DEM[c] = x;
    }
    preloadFlags(DEM.codes);
    refresh(); if (ready) M.draw();
  }).catch(() => { demP = null; toast('Could not load the Europe data.'); });
  return demP;
}
const series = (c, k) => ((DEM.d.data[c] || {}).s || {})[k] || {};
const srcOf = (c, k) => ((DEM.d.data[c] || {}).src || {})[k];
function yearsOf(k) { const ys = new Set(); for (const c of DEM.codes) for (const y of Object.keys(series(c, k))) ys.add(+y); return [...ys].sort((a, b) => a - b); }
function valAt(c, k, y) {
  const s = series(c, k); if (s[y] != null) return {v: s[y], y};
  const win = MET[k] && MET[k].win || 2;
  for (let d = 1; d <= win; d++) if (s[y - d] != null) return {v: s[y - d], y: y - d};
  return null;
}
function defaultYear(k) {
  const ys = yearsOf(k); if (!ys.length) return null;
  for (let i = ys.length - 1; i >= 0; i--) { const n = DEM.codes.filter(c => valAt(c, k, ys[i])).length; if (n >= DEM.codes.length * .6) return ys[i]; }
  return ys[ys.length - 1];
}
const hexRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
function ramp(stops, v) {
  if (v <= stops[0][0]) return hexRGB(stops[0][1]);
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = (v - a) / (b - a), A = hexRGB(ca), B = hexRGB(cb);
    return A.map((x, j) => Math.round(x + (B[j] - x) * t));
  }
  return hexRGB(stops[stops.length - 1][1]);
}
const popOf = (c, y) => { const v = valAt(c, 'es_pop', y) || valAt(c, 'pop', y); return v ? v.v : 0; };
function weightedAvg(k, y, codes) {
  let s = 0, w = 0, n = 0;
  for (const c of codes) { const v = valAt(c, k, y); if (!v) continue; const p = popOf(c, y) || 1; s += v.v * p; w += p; n++; }
  return n ? s / w : null;
}

/* who governs */
const ALLY = {EPP: '#4a7cc2', PES: '#c9544b', Renew: '#d9b74a', ECR: '#4c9fc4', PfE: '#5b4694', ESN: '#7a5a3c', Greens: '#5a9e62', Left: '#8f3346', EFA: '#8b78b5'};
const allyOf = o => o && o.euro && o.euro.find(a => ALLY[a]);
function polColour(o) { const a = allyOf(o); return a ? ALLY[a] : (o && o.color) || '#7d8590'; }

function renderEU() {
  $('#feedTitle').textContent = S.theatre === 'world' ? 'Briefing' : S.euMode === 'pol' ? 'Who governs' : 'Countries';
  if (DEM.d && (S.year == null || !yearsOf(S.met).includes(S.year))) S.year = defaultYear(S.met);
  euControls();
  if (!DEM.d) { $('#feed').innerHTML = '<div class="empty">Loading Europe…</div>'; setStats([['–', ''], ['–', ''], ['–', '']]); return; }
  if (ready) M.draw();
  if (S.euMode === 'pol') return renderPol();
  const k = S.met, m = MET[k], ys = yearsOf(k);
  if (S.year == null || !ys.includes(S.year)) S.year = defaultYear(k);
  const y = S.year, EU = DEM.codes.filter(c => c !== 'US' && c !== 'CA');
  const q = S.q.toLowerCase(), rows = DEM.codes.map(c => ({c, v: valAt(c, k, y)})).filter(r => r.v && (!q || DEM[r.c].n.toLowerCase().includes(q))).sort((a, b) => b.v.v - a.v.v);
  const avg = weightedAvg(k, y, EU);
  setStats(k === 'tfr' ? [[avg != null ? avg.toFixed(2) : '–', 'Europe avg'], [`${rows.filter(r => r.c !== 'US' && r.c !== 'CA' && r.v.v < 2.1).length}/${rows.filter(r => r.c !== 'US' && r.c !== 'CA').length}`, 'Below 2.1'], [rows.length ? rows[rows.length - 1].v.v.toFixed(2) : '–', 'Lowest']]
    : [[avg != null ? m.fmt(avg) : '–', 'Europe avg'], [rows.length ? m.fmt(rows[0].v.v) : '–', 'Highest'], [rows.length ? m.fmt(rows[rows.length - 1].v.v) : '–', 'Lowest']]);
  $('#feedCount').textContent = `${m.unit} · ${y}`;
  const base = c => { const s = series(c, k), all = Object.keys(s).map(Number).filter(v => v < y), yrs = all.filter(v => v <= y - 25); const b = yrs.length ? yrs.find(v => v >= y - 35) || yrs[yrs.length - 1] : all.length ? all[0] : null; return b ? {y: b, v: s[b]} : null; };
  $('#feed').innerHTML = rows.map((r, i) => {
    const x = DEM[r.c], b = base(r.c), col = inkOf(m.stops, r.v.v), dv = b ? r.v.v - b.v : null;
    return `<button class="item ctry${x.id === S.selected ? ' sel' : ''}" data-id="${x.id}"><span class="wd rank"><b>${i + 1}</b></span><span><span class="t">${esc(x.n)}<span class="val" style="color:rgb(${col})">${m.fmt(r.v.v)}</span></span><span class="m">${r.v.y !== y ? `<span>${r.v.y} figure</span><span>·</span>` : ''}${dv != null ? `<span class="${dv > 0 ? 'up' : 'down'}">${dv > 0 ? '▲' : '▼'} ${Math.abs(dv).toFixed(m.d)} since ${b.y}</span>` : '<span>no earlier figure</span>'}<span>·</span><span>${SRCN[srcOf(r.c, k)] || ''}</span></span></span></button>`;
  }).join('') + `<div class="lnote">${esc(m.desc)}</div>`;
  demLegend();
}
function govLine(o) {
  const h = o.hosP, g = o.hogP;
  if (!h) return `<span>${esc(o.hog || '—')}</span>${o.party ? `<span>·</span><span>${esc(o.party)}</span>` : ''}`;
  const one = (p, pre = '') => `<span class="${p.power ? 'pw' : ''}">${pre}${esc(SHORT(p.title))} ${esc(p.name)}${p.acting ? ' (acting)' : ''}</span>`;
  return one(h) + (g && g.name !== h.name ? one(g, '· ') : '');
}
function renderPol() {
  const P = POL.d, q = S.q.toLowerCase(), C = DEM.codes.map(c => ({c, o: P.countries[c]})).filter(r => r.o && (!q || (DEM[r.c].n + ' ' + r.o.hog + ' ' + r.o.party).toLowerCase().includes(q)));
  const groups = {};
  for (const r of C) (groups[allyOf(r.o) || '_'] = groups[allyOf(r.o) || '_'] || []).push(r);
  const order = Object.keys(groups).sort((a, b) => (a === '_') - (b === '_') || groups[b].length - groups[a].length);
  const top = order.find(a => a !== '_');
  setStats([[C.length, 'Countries'], [order.filter(a => a !== '_').length, 'EU-level alliances'], [top ? groups[top].length : '–', top ? top + '-led' : '']]);
  $('#feedCount').textContent = 'Bold = runs the country';
  $('#feed').innerHTML = order.map(a => `<div class="grp"><i style="background:${a === '_' ? '#7d8590' : ALLY[a]}"></i>${a === '_' ? 'No European party alliance' : esc(P.euro[a] || a)}<span>${groups[a].length}</span></div>`
    + groups[a].sort((x, y) => DEM[x.c].n.localeCompare(DEM[y.c].n)).map(r => { const x = DEM[r.c], o = r.o; return `<button class="item ctry${x.id === S.selected ? ' sel' : ''}" data-id="${x.id}"><span class="sw" style="background:${polColour(o)}"></span><span><span class="t">${esc(x.n)}</span><span class="m">${govLine(o)}</span>${o.parl && o.parl.gov.length ? `<span class="m gv">${o.parl.gov.slice(0, 4).map(esc).join(' · ')}</span>` : ''}</span></button>`; }).join('')).join('')
    + '<div class="lnote">Coloured by the European party of whoever runs the country (the president in France, Poland\'s prime minister, and so on). Countries outside these groups use the party\'s own colour. Leaders and parties come from Wikipedia\'s lists of current heads of state and government and of ruling parties, checked every 6 hours.</div>';
  demLegend();
}
function euControls() {
  if (econOn()) return econControls();
  const box = $('#euCtl'); if (!box) return;
  box.hidden = !(S.theatre === 'world' && S.pane === 'countries');
  if (box.hidden) return;
  const ys = DEM.d ? yearsOf(S.met) : [];
  const sig = [S.euMode, S.met, !!DEM.d, ys[0], ys[ys.length - 1]].join('|');
  if (box.dataset.sig === sig) { const r = $('#yrR'), l = $('#yrL'), b = $('#yrPlay'); if (r && document.activeElement !== r) r.value = S.year; if (l) l.textContent = S.year || ''; if (b) b.textContent = S.playing ? '❚❚' : '▶'; return; }
  box.dataset.sig = sig;
  box.innerHTML = `<div class="seg mini" id="euMode"><button data-m="dem" class="${S.euMode === 'dem' ? 'on' : ''}">Demographics</button><button data-m="pol" class="${S.euMode === 'pol' ? 'on' : ''}">Who governs</button></div>`
    + (S.euMode === 'dem' ? `<div class="mets">${Object.entries(MET).map(([k, m]) => `<button data-k="${k}" class="${k === S.met ? 'on' : ''}">${m.lbl}</button>`).join('')}</div>
      ${ys.length ? `<div class="yr"><button id="yrPlay" title="Play through the years">${S.playing ? '❚❚' : '▶'}</button><input type="range" id="yrR" min="${ys[0]}" max="${ys[ys.length - 1]}" step="1" value="${S.year || ys[ys.length - 1]}"><b id="yrL">${S.year || ys[ys.length - 1]}</b></div>` : ''}` : '');
}
document.addEventListener('click', e => {
  const mb = e.target.closest('#euMode button'); if (mb) { S.euMode = mb.dataset.m; saveEU(); closeDetail(); refresh(); return; }
  const kb = e.target.closest('#euCtl .mets button'); if (kb) { S.met = kb.dataset.k; S.year = null; saveEU(); refresh(); return; }
  if (e.target.closest('#yrPlay')) { yrPlay(!S.playing); return; }
  const nf = e.target.closest('#naFilt button'); if (nf) { S.naFilter = nf.dataset.f; refresh(); }
});
document.addEventListener('input', e => { if (e.target.id === 'yrR') { S.year = +e.target.value; $('#yrL').textContent = S.year; yrPlay(false, true); renderEUquick(); } });
let yrT = null;
function yrPlay(on, quiet) {
  S.playing = on; clearInterval(yrT);
  if (on) { const ys = yearsOf(S.met); if (S.year >= ys[ys.length - 1]) S.year = ys[0]; yrT = setInterval(() => { const i = ys.indexOf(S.year); if (i < 0 || i >= ys.length - 1) { yrPlay(false); return; } S.year = ys[i + 1]; renderEUquick(); }, 700); }
  const b = $('#yrPlay'); if (b) b.textContent = on ? '❚❚' : '▶';
  if (!quiet && !on) renderEUquick();
}
function renderEUquick() { renderEU(); }
function demLegend() {
  const L = $('#demLegend'); if (!L) return;
  if (econOn()) {
    L.hidden = !ECON.d; if (L.hidden) return;
    if (EMET[S.emet].cat) {
      const T = TRUST.d, cnt = {ok: 0, some: 0, strong: 0}; let nr = 0;
      for (const c of ECON.codes) { const o = tOf(c); if (o && o.b) cnt[o.b]++; else nr++; }
      L.innerHTML = `<div class="lt">Can the GDP growth figures be trusted?</div><div class="ally">${Object.entries(TBADGE).map(([b, t]) => `<span><i style="background:${t.c}"></i>${t.l} <b>${cnt[b]}</b></span>`).join('')}<span><i style="background:#3a404b"></i>Not rated <b>${nr}</b></span></div><div class="la">${T ? `Night lights vs reported growth, ${T.per[0]}–${T.per[3]} · V-Dem · World Bank SPI` : 'Not available right now'}</div>`;
      return;
    }
    const m = EMET[S.emet], st = m.stops, lo = st[0][0], hi = st[st.length - 1][0], pct = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100)), y = econYear();
    const x = byId.get(S.selected), v = x && x.kind === 'ctry' ? evAt(x.code, S.emet, y) : null;
    L.innerHTML = `<div class="lt">${esc(m.long)} · ${esc(m.unit)} · ${y}${yStat(y) ? ' · ' + yStat(y) : ''}</div>
      <div class="rampwrap${m.ref != null ? ' hasref' : ''}"><div class="ramp" style="background:linear-gradient(90deg,${st.map(([sv, c]) => `${c} ${pct(sv).toFixed(1)}%`).join(',')})"></div>${m.ref != null ? `<div class="refm" style="left:${pct(m.ref)}%;--p:${pct(m.ref).toFixed(0)}"><i></i><span>${esc(m.refLbl)}</span></div>` : ''}${v != null ? `<div class="cmark" style="left:${pct(v).toFixed(1)}%;--p:${pct(v).toFixed(0)}"><b>${esc(x.n)} ${m.fmt(v)}</b><i></i></div>` : ''}</div>
      <div class="ticks">${st.filter((_, i) => (i % 2 === 0 && i < st.length - 2) || i === st.length - 1).filter(([sv], i, all) => !i || i === all.length - 1 || (pct(sv) - pct(all[i - 1][0]) > 20 && pct(sv) < 78)).map(([sv]) => `<span style="left:${pct(sv)}%">${m.fmt(sv)}</span>`).join('')}</div>
      <div class="la">IMF World Economic Outlook${ECON.d.weo ? ', ' + esc(ECON.d.weo) : ''} · grey: no figure</div>`;
    return;
  }
  L.hidden = S.theatre !== 'world' || !S.layers.w_ctry || !DEM.d;
  if (L.hidden) return;
  if (S.euMode === 'pol') {
    const P = POL.d, cnt = {};
    for (const c of DEM.codes) { const a = allyOf(P.countries[c]); if (a) cnt[a] = (cnt[a] || 0) + 1; }
    L.innerHTML = `<div class="lt">European party of the leader in charge</div><div class="ally">${Object.keys(ALLY).filter(a => cnt[a]).map(a => `<span><i style="background:${ALLY[a]}"></i>${esc(P.euro[a] || a)} <b>${cnt[a]}</b></span>`).join('')}<span><i style="background:#7d8590"></i>Outside these alliances</span></div><div class="la">Wikipedia · Wikidata · updated ${new Date(P.built).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})}</div>`;
    return;
  }
  const m = MET[S.met], st = m.stops, lo = st[0][0], hi = st[st.length - 1][0], pct = v => (v - lo) / (hi - lo) * 100;
  L.innerHTML = `<div class="lt">${esc(m.lbl)} · ${esc(m.unit)} · ${S.year || ''}</div>
    <div class="rampwrap${m.ref ? ' hasref' : ''}"><div class="ramp" style="background:linear-gradient(90deg,${st.map(([v, c]) => `${c} ${pct(v).toFixed(1)}%`).join(',')})"></div>${m.ref ? `<div class="refm" style="left:${pct(m.ref)}%;--p:${pct(m.ref).toFixed(0)}"><i></i><span>${esc(m.refLbl)}</span></div>` : ''}${(() => { const x = byId.get(S.selected); const v = x && x.kind === 'ctry' ? valAt(x.code, S.met, S.year) : null; return v ? `<div class="cmark" style="left:${Math.max(0, Math.min(100, pct(v.v))).toFixed(1)}%;--p:${Math.max(0, Math.min(100, pct(v.v))).toFixed(0)}"><b>${esc(x.n)} ${m.fmt(v.v)}</b><i></i></div>` : ''; })()}</div>
    <div class="ticks">${st.filter((_, i) => i % 2 === 0 || i === st.length - 1).map(([v]) => `<span style="left:${pct(v)}%">${m.fmt(v)}</span>`).join('')}</div>
    <div class="la">Eurostat · World Bank / UN Population Division</div>`;
}

/* ---------- economy: IMF World Economic Outlook for every country, US Treasury for the US ---------- */
const ECON = {}, CT = {}, TRUST = {};   // CT: countries outside the demographics set, clickable for their economy; TRUST: the GDP credibility check
let econP = null;
const ctryObj = c => DEM[c] || CT[c];
S.lens = (() => { try { const l = localStorage.getItem('northstar.lens'); return l === 'econ' || l === 'wars' || (l === 'power' && !isPhone()) ? l : 'events'; } catch (_) { return 'events'; } })();
S.emet = 'gdp'; S.eyear = null; S.lensPrev = null;
try { const e = localStorage.getItem('northstar.emet'); if (e && ['gdp', 'bal', 'debt', 'cpi', 'unemp', 'trust'].includes(e)) S.emet = e; } catch (_) {}
const econOn = () => S.theatre === 'world' && S.lens === 'econ';
// the Power lens (power.js) draws its own page over the map; it has no phone layout yet, so phones show the events
const powerOn = () => S.theatre === 'world' && S.lens === 'power' && !isPhone() && (!wall() || wallScene() === 'power');
const POWER = PowerLens({$, S, esc, escU, on: powerOn, wall, map: () => ready ? M.map.gl : null, draw: () => { if (ready) M.draw(); }});
// one war at a time, each from a volunteer's map (wars.js)
const warsOn = () => S.theatre === 'world' && S.lens === 'wars' && !wall();
const WARS = WarsLens({S, byId, esc, escU, ago: a => ago(a), fmtDate: d => fmtDate(d), isPhone, hex, fetchData: f => fetchData(f), viewBox: () => viewBox(), labelLayer, roomFor, ready: () => ready, draw: () => M.draw(), zoom: () => M.zoom, jump: (...a) => M.jump(...a),
  rel: (...a) => relHTML(...a), cta: (...a) => lvCta(...a), srcCard: (...a) => srcCard(...a), section: (...a) => section(...a), row: (...a) => row(...a),
  feedRows: L => dayRows(L), headlines: re => { const since = isoOf(dayNum(todayISO) - 14); return byNewest([...(NEWS.items || []).filter(x => re.test(x.t + ' ' + (x.d || ''))).map(W_ROW.news), ...(WIRE.items || []).filter(x => re.test(x.place + ' ' + x.text)).map(W_ROW.wire)]).filter(o => o.day >= since).slice(0, 12).map(worldRow); },
  changed: () => { if (S.lens !== 'wars') return; if (S.pane === 'layers') renderLayers(); refresh(); if (ready) M.draw(); },
  switched: () => { closeDetail(); renderLayers(); refresh(); if (ready) M.draw(); $('#feed').scrollTop = 0; }});
// orange reads as strain, blue as healthy, the pale middle as normal: an orange/blue pair stays clear with colour blindness
const DIV = ['#6e3417', '#a35a2c', '#d39a6b', '#ece6da', '#a9c6d6', '#6f9cbc', '#3f6e9c', '#26466f'];
const WARM = ['#ece6da', '#e3c9a8', '#d8a878', '#c9824f', '#ad5f33', '#86401f', '#5c2810'];
const sgn = (v, d = 1, u = '%') => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + u;
const EMET = {
  gdp: {lbl: 'Growth', long: 'Real GDP growth', unit: '% a year, after inflation', fmt: v => sgn(v), sort: -1, stops: SEQ([-6, -3, -1, .5, 2, 3.5, 5, 7], DIV),
    desc: 'How much more the economy produced than the year before, with price rises taken out. Below zero means it shrank.'},
  bal: {lbl: 'Budget balance', long: 'Government budget balance', unit: '% of GDP', fmt: v => sgn(v), sort: 1, stops: SEQ([-12, -8, -5, -3, -1, 0, 2, 5], DIV), ref: -3, refLbl: '−3%: EU deficit limit',
    desc: 'What all levels of government collect minus what they spend, as a share of the economy. Below zero is a deficit, which has to be borrowed. EU rules cap it at 3% of GDP.'},
  debt: {lbl: 'Debt', long: 'Government debt', unit: '% of GDP', fmt: v => v.toFixed(0) + '%', sort: -1, stops: SEQ([0, 30, 60, 90, 120, 160, 220], WARM), ref: 60, refLbl: '60%: EU debt limit',
    desc: 'Everything all levels of government owe, as a share of one year\'s economic output (gross debt).'},
  cpi: {lbl: 'Inflation', long: 'Inflation', unit: '% a year, consumer prices', fmt: v => v.toFixed(1) + '%', sort: -1, stops: SEQ([-2, 0, 2, 4, 7, 12, 25, 60], ['#6f9cbc', '#a9c6d6', ...WARM.slice(0, 6)]), ref: 2, refLbl: '2%: usual central bank target',
    desc: 'How much consumer prices rose over the year, on average.'},
  unemp: {lbl: 'Unemployment', long: 'Unemployment', unit: '% of the labour force', fmt: v => v.toFixed(1) + '%', sort: -1, stops: SEQ([2, 4, 6, 8, 11, 15, 22, 30], ['#a9c6d6', ...WARM]),
    desc: 'People without a job who are looking for one, as a share of everyone working or looking. National definitions differ; where the IMF has no figure the World Bank\'s ILO estimate is used.'},
  trust: {lbl: 'GDP trust', long: 'How far reported growth can be trusted', unit: 'night lights, political checks, statistics office', fmt: v => TBADGE[['ok', 'some', 'strong'][Math.round(v)]].l, sort: -1, cat: true,
    stops: SEQ([0, 1, 2], ['#6f9cbc', '#d8a878', '#a35a2c']),
    desc: 'A credibility check, not a verdict. It compares each country\'s reported GDP growth since 2013 with the growth of its night lights seen from space, against what democracies report for the same light growth, and weighs in political checks (V-Dem) and the strength of the statistics office (World Bank). Light tracks factories, homes and roads better than finance or software, so a doubt is a reason to look closer, not proof of fake numbers.'},
};
// GDP trust badge: label, colour (blue = consistent, orange = doubts, the same colour-blind-safe pair as the other measures)
const TBADGE = {ok: {l: 'Consistent', c: '#6f9cbc', v: 0}, some: {l: 'Some doubts', c: '#d8a878', v: 1}, strong: {l: 'Strong doubts', c: '#a35a2c', v: 2}};
const tOf = c => (TRUST.d && TRUST.d.countries[c]) || null;
const trustV = c => { const o = tOf(c); return o && o.b ? TBADGE[o.b].v : null; };
const ESRC = {imf: 'IMF', wb: 'World Bank'};
const inkOf = (stops, v) => ramp(stops, v).map(x => Math.round(x + (255 - x) * .55));
function loadEcon() {
  if (!econP) econP = Promise.all([loadData('econ.js'), loadData('trust.js').catch(() => null), loadGeo()]).then(() => {
    const d = window.GEO_ECON; ECON.d = d; ECON.s = {}; TRUST.d = window.GEO_TRUST || null;
    for (const [c, o] of Object.entries(d.countries)) {
      const s = {};
      for (const [k, a] of Object.entries(o.s)) { if (!a) continue; const m = {}; a.slice(1).forEach((v, i) => { if (v != null) m[a[0] + i] = v; }); s[k] = m; }
      ECON.s[c] = s;
    }
    ECON.codes = Object.keys(d.countries).filter(c => GEO.c[c] && GEO.c[c].p.length);
    let i = 0;
    for (const c of Object.keys(GEO.c)) {
      if (CT[c] || !GEO.c[c].p.length) continue;
      const [lng, lat] = GEO.centre[c], x = {id: 905000 + (i++), kind: 'ctry', code: c, n: ctryName(c), lat, lng};
      CT[c] = x; byId.set(x.id, x);
    }
    refresh(); if (ready) M.draw();
    const sx = byId.get(S.selected); if (sx && sx.kind === 'ctry' && $('#detail').classList.contains('open')) renderDetail(sx);
  }).catch(() => { econP = null; toast('Could not load the economy figures.'); });
  return econP;
}
const eS = (c, k) => (ECON.s && ECON.s[c] && ECON.s[c][k]) || {};
const evAt = (c, k, y) => { if (k === 'trust') return trustV(c); const v = eS(c, k)[y]; return v == null ? null : v; };
const econYear = () => { const Y = ECON.d ? ECON.d.year : new Date().getFullYear(); return Math.max(2000, Math.min(Y + 1, S.eyear ?? Y)); };
const yStat = y => !ECON.d ? '' : y > ECON.d.year ? 'IMF projection' : y === ECON.d.year ? 'IMF estimate' : '';
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const EXTRA_STATS = {
  gdp: vs => [[vs.filter(v => v < 0).length, 'Shrinking'], [vs.filter(v => v >= 5).length, 'Growing 5%+']],
  bal: vs => [[vs.filter(v => v < -3).length, 'Deficit over 3%'], [vs.filter(v => v >= 0).length, 'In surplus']],
  debt: vs => [[vs.filter(v => v > 100).length, 'Debt over 100%'], [vs.filter(v => v > 60).length, 'Over 60%']],
  cpi: vs => [[vs.filter(v => v > 10).length, 'Above 10%'], [vs.filter(v => v <= 3).length, 'At 3% or less']],
  unemp: vs => [[vs.filter(v => v > 10).length, 'Above 10%'], [vs.filter(v => v < 5).length, 'Below 5%']],
  trust: vs => [[vs.filter(v => v === 1).length, 'Some doubts'], [vs.filter(v => v === 0).length, 'Consistent']],
};
function renderEcon() {
  $('#feedTitle').textContent = 'Briefing';
  econControls();
  if (!ECON.d) { loadEcon(); $('#feed').innerHTML = '<div class="empty">Loading IMF figures…</div>'; setStats([['–', ''], ['–', ''], ['–', '']]); return; }
  if (ready) M.draw();
  const k = S.emet, m = EMET[k], y = econYear(), q = S.q.toLowerCase();
  if (m.cat) return renderTrustList(q);
  const all = ECON.codes.map(c => ({c, v: evAt(c, k, y)})).filter(r => r.v != null);
  const vs = all.map(r => r.v), md = median(vs);
  setStats([[md != null ? m.fmt(md) : '–', 'Median country'], ...EXTRA_STATS[k](vs)]);
  $('#feedCount').textContent = `${m.unit} · ${y}${yStat(y) ? ' · ' + yStat(y) : ''}`;
  const rows = all.filter(r => !q || ctryName(r.c).toLowerCase().includes(q)).sort((a, b) => m.sort * (a.v - b.v));
  $('#feed').innerHTML = rows.map((r, i) => {
    const x = ctryObj(r.c); if (!x) return '';
    const prev = evAt(r.c, k, y - 1), dv = prev != null ? r.v - prev : null, src = (ECON.d.countries[r.c].src || {})[k];
    return `<button class="item ctry${x.id === S.selected ? ' sel' : ''}" data-id="${x.id}"><span class="wd rank"><b>${i + 1}</b></span><span><span class="t">${esc(ctryName(r.c))}<span class="val" style="color:rgb(${inkOf(m.stops, r.v)})">${m.fmt(r.v)}</span></span><span class="m">${dv != null ? `<span>${Math.abs(dv) < .05 ? 'same as' : (dv > 0 ? '▲ ' : '▼ ') + Math.abs(dv).toFixed(1) + ' pts vs'} ${y - 1}</span>` : `<span>no ${y - 1} figure</span>`}<span>·</span><span>${ESRC[src] || ''}</span></span></span></button>`;
  }).join('') + `<div class="lnote">${esc(m.desc)} Source: IMF World Economic Outlook${ECON.d.weo ? ', ' + esc(ECON.d.weo) : ''}, through its DataMapper; World Bank where the IMF has no series. ${y >= ECON.d.year ? `${y} figures are ${y > ECON.d.year ? 'IMF projections' : 'IMF estimates'}, not final official results.` : ''}</div>`;
  demLegend();
}
// the GDP trust list: strongest doubts first, then by how far reported growth runs ahead of the lights
function renderTrustList(q) {
  const m = EMET.trust, T = TRUST.d;
  if (!T) { setStats([['–', ''], ['–', ''], ['–', '']]); $('#feedCount').textContent = ''; $('#feed').innerHTML = '<div class="empty">The GDP trust check is not available right now.</div>'; demLegend(); return; }
  const all = ECON.codes.map(c => ({c, v: trustV(c), o: tOf(c)})).filter(r => r.v != null), vs = all.map(r => r.v);
  setStats([[vs.filter(v => v === 2).length, 'Strong doubts'], ...EXTRA_STATS.trust(vs)]);
  $('#feedCount').textContent = `growth ${T.per[0]}–${T.per[3]} · not a verdict`;
  const rows = all.filter(r => !q || ctryName(r.c).toLowerCase().includes(q)).sort((a, b) => b.v - a.v || b.o.gap - a.o.gap);
  $('#feed').innerHTML = rows.map((r, i) => {
    const x = ctryObj(r.c); if (!x) return '';
    const b = TBADGE[r.o.b], g = r.o.gap;
    return `<button class="item ctry${x.id === S.selected ? ' sel' : ''}" data-id="${x.id}"><span class="wd rank"><b>${i + 1}</b></span><span><span class="t">${esc(ctryName(r.c))}<span class="val" style="color:${b.c}">${b.l}</span></span><span class="m"><span>${Math.abs(g) < .5 ? 'growth in line with its lights' : `growth ${Math.abs(g).toFixed(1)} pts a year ${g > 0 ? 'above' : 'below'} what its lights suggest`}</span></span></span></button>`;
  }).join('') + `<div class="lnote">${esc(m.desc)} Sources: VIIRS night lights (Earth Observation Group, summed by country by T. Hotham), V-Dem ${esc(T.vdem || '')}, World Bank Statistical Performance Indicators ${T.spiYear || ''}, IMF real GDP growth. Method after Martinez (2022). ${ECON.codes.length - all.length} countries are not rated: too little light to compare, or no growth series.</div>`;
  demLegend();
}
function econControls() {
  const box = $('#euCtl'); if (!box) return;
  box.hidden = !(S.theatre === 'world' && S.pane === 'countries'); if (box.hidden) return;
  const Y = ECON.d ? ECON.d.year : null, y = econYear();
  const cat = EMET[S.emet].cat, sig = ['econ', S.emet, !!ECON.d].join('|');
  if (box.dataset.sig === sig) { const r = $('#eyR'), l = $('#eyL'), n = $('#eyN'), b = $('#eyPlay'); if (r && document.activeElement !== r) r.value = y; if (l) l.textContent = y; if (n) n.textContent = yStat(y) || 'Reported'; if (b) b.textContent = S.eplaying ? '❚❚' : '▶'; return; }
  box.dataset.sig = sig;
  box.innerHTML = `<div class="mets" id="eMets">${Object.entries(EMET).map(([k, m]) => `<button data-e="${k}" class="${k === S.emet ? 'on' : ''}">${m.lbl}</button>`).join('')}</div>`
    + (Y && !cat ? `<div class="yr"><button id="eyPlay" title="Play through the years">${S.eplaying ? '❚❚' : '▶'}</button><input type="range" id="eyR" min="2000" max="${Y + 1}" step="1" value="${y}" aria-label="Year"><b id="eyL">${y}</b></div><div class="eyn" id="eyN">${yStat(y) || 'Reported'}</div>` : '');
}
let eyT = null;
function eyPlay(on) {
  S.eplaying = on; clearInterval(eyT);
  if (on && ECON.d) { if (econYear() >= ECON.d.year + 1) S.eyear = 2000; eyT = setInterval(() => { const y = econYear(); if (y >= ECON.d.year + 1) { eyPlay(false); return; } S.eyear = y + 1; refresh(); }, 650); }
  const b = $('#eyPlay'); if (b) b.textContent = on ? '❚❚' : '▶';
}
function setLens(l) {
  if (!['econ', 'power', 'wars'].includes(l)) l = 'events';
  const was = S.lens;
  S.lens = l; if (!wall()) try { localStorage.setItem('northstar.lens', l); } catch (_) {}
  document.body.dataset.lens = l;
  document.querySelectorAll('#lens button').forEach(b => { b.classList.toggle('on', b.dataset.l === l); b.setAttribute('aria-pressed', b.dataset.l === l); });
  if (l === 'econ') { loadEcon(); if (S.theatre === 'world' && S.pane !== 'countries') { S.lensPrev = S.pane; setPane('countries'); } }
  else { eyPlay(false); if (S.theatre === 'world' && S.pane === 'countries' && S.lensPrev) setPane(S.lensPrev); S.lensPrev = null; }
  const sx = byId.get(S.selected); if (sx && sx.kind === 'ctry' && $('#detail').classList.contains('open')) renderDetail(sx);
  if (l === 'power' || l === 'wars' || was === 'wars') closeDetail();
  if (S.theatre === 'world' && !wall() && (l === 'wars') !== (was === 'wars')) {   // in to the war, and back out to the whole world
    if (l === 'wars') { WARS.load(); if (S.pane === 'countries') setPane('feed'); }
    renderLayers(); if (ready) M.jump(...(l === 'wars' ? WARS.cam() : isPhone() ? THEATRE.world.phone : THEATRE.world.cam));
  }
  demLegend(); renderDock(); refresh(); POWER.sync(); if (ready) M.draw();
}
document.addEventListener('click', e => {
  const lb = e.target.closest('#lens button'); if (lb) { if (lb.dataset.l !== S.lens) { setLens(lb.dataset.l); if (S.lens === 'econ' || S.lens === 'wars') setPanel(true); } return; }
  const wb = e.target.closest('#warPick button'); if (wb) { WARS.choose(wb.dataset.war); return; }
  const wr = e.target.closest('[data-warid]'); if (wr) { const x = byId.get(+wr.dataset.warid); if (x) { WARS.show(x); select(x.id, true); } return; }
  if (e.target.closest('#warRetry')) { WARS.load(true); refresh(); return; }
  const eb = e.target.closest('#eMets button'); if (eb) { S.emet = eb.dataset.e; if (EMET[S.emet].cat) eyPlay(false); try { localStorage.setItem('northstar.emet', S.emet); } catch (_) {} refresh(); return; }
  if (e.target.closest('#eyPlay')) eyPlay(!S.eplaying);
});
document.body.dataset.lens = S.lens;
document.querySelectorAll('#lens button').forEach(b => { b.classList.toggle('on', b.dataset.l === S.lens); b.setAttribute('aria-pressed', b.dataset.l === S.lens); });
document.addEventListener('input', e => { if (e.target.id === 'eyR') { S.eyear = +e.target.value; eyPlay(false); refresh(); } });

/* economy section of a country panel */
const fmtUSDbn = bn => Math.abs(bn) >= 1000 ? '$' + (Math.abs(bn) / 1000).toFixed(2) + ' trillion' : '$' + Math.round(Math.abs(bn)).toLocaleString() + ' billion';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLbl = (ym, long) => { const [y, m] = ym.split('-').map(Number); return long ? new Date(y, m - 1, 15).toLocaleDateString('en-GB', {month: 'long', year: 'numeric'}) : MONTHS[m - 1]; };
// latest figure up to a year, with the year it is for
function eLatest(c, k, upTo) { const s = eS(c, k), Y = upTo ?? (ECON.d ? ECON.d.year : 0); for (let y = Y; y >= Y - 5; y--) if (s[y] != null) return {y, v: s[y]}; return null; }
// signed bar chart: bars above and below zero, IMF projections drawn lighter in a shaded band, a readout on hover or tap.
// E: [{lbl, v, proj, r}], v may be null for a year with no figure. Options for long histories:
//   avg: [v|null per entry] draws a rolling-average line over the bars (dashed through the forecast);
//   clip: an axis that ignores rare extreme years (a war, a collapse) so the rest stays readable; those bars run
//         to the edge with a notch, and the readout still gives the true figure;
//   tick: entry index -> true where an x label goes (default: about seven labels evenly spaced).
function sbarChart(E, opt = {}) {
  const vs = E.filter(e => e.v != null).map(e => e.v);
  if (!vs.length) return '<div class="nochart">No figures published</div>';
  const pj = E.findIndex(e => e.proj), W = 360, T = pj >= 0 ? 24 : 10, H = 140 + T, L = 40, R = 8, B = 24;
  let lo = Math.min(0, ...vs), hi = Math.max(0, ...vs);
  if (opt.clip && vs.length >= 12) {
    // the 90th-percentile size of a year sets the scale; anything past about twice that is off the chart
    const ab = vs.map(Math.abs).sort((x, y) => x - y), cap = Math.max(ab[Math.floor(ab.length * .9)] * 2.2, 4);
    if (hi > cap * 1.15) hi = cap; if (lo < -cap * 1.15) lo = -cap;
    if (opt.avg) for (const v of opt.avg) if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); }
  }
  if (hi === lo) hi = lo + 1;
  // a round step that gives about three gridlines, and an axis that starts and ends on it
  // of the round steps that give two to five gridline gaps, the one whose axis wastes the least room
  const mag = 10 ** Math.floor(Math.log10((hi - lo) / 3)), n = x => Math.ceil(hi / x - 1e-9) - Math.floor(lo / x + 1e-9);
  const st = [.5, 1, 2, 2.5, 5, 10, 20].map(k => k * mag).filter(x => n(x) >= 2 && n(x) <= 5).sort((a, b) => n(a) * a - n(b) * b || Math.abs(n(a) - 3.5) - Math.abs(n(b) - 3.5))[0] || mag;
  lo = Math.floor(lo / st + 1e-9) * st; hi = Math.ceil(hi / st - 1e-9) * st;
  const ticks = []; for (let v = lo; v <= hi + st * 1e-6; v += st) ticks.push(+v.toFixed(10));
  const Y = v => T + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - T - B), slot = (W - L - R) / E.length;
  const bw = Math.max(2, Math.min(18, slot >= 10 ? slot - 3 : slot * .72)), every = Math.ceil(E.length / 7), tick = opt.tick || (i => i % every === 0 && (E.length - 1 - i) * slot >= 40);
  let g = ticks.map(v => `<line class="gl${Math.abs(v) < 1e-9 ? ' z' : ''}" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="yl" x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}">${fmtTick(v)}</text>`).join('');
  if (pj >= 0) g += `<rect class="pjz" x="${(L + pj * slot).toFixed(1)}" y="${T}" width="${((E.length - pj) * slot).toFixed(1)}" height="${H - T - B}"/><text class="pjl" x="${W - R}" y="${T - 8}" text-anchor="end">shaded: forecast</text>`;
  let last = -1; E.forEach((e, i) => { if (!e.proj && e.v != null) last = i; });
  g += E.map((e, i) => {
    const x = L + i * slot + (slot - bw) / 2, lab = tick(i) || i === E.length - 1;
    let bar = '';
    if (e.v != null) {
      const y0 = Y(0), yv = Y(e.v), top = Math.min(y0, yv), h = Math.max(1, Math.abs(y0 - yv)), col = e.v < 0 ? (opt.neg || '#d39a6b') : (opt.pos || '#6f9cbc');
      bar = `<rect class="b${e.proj ? ' pj' : ''}" style="fill:${col}" x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(2, bw / 3).toFixed(1)}"/>`;
      // off the scale: a notch cut across the end of the bar
      if (e.v > hi || e.v < lo) { const ye = e.v > hi ? T + 5 : H - B - 5; bar += `<path class="cut" d="M${(x - 1.5).toFixed(1)},${(ye + 2).toFixed(1)}L${(x + bw + 1.5).toFixed(1)},${(ye - 2).toFixed(1)}"/>`; }
    }
    return `<g class="hb${i === last ? ' on' : ''}" data-r="${esc(e.r)}"><rect class="hit" x="${(L + i * slot).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H - T - B}"/>${bar}${lab ? `<text class="xl" x="${Math.min(x + bw / 2, W - 1).toFixed(1)}" y="${H - 6}" text-anchor="${x + bw / 2 > W - 16 ? 'end' : 'middle'}">${esc(e.lbl)}</text>` : ''}</g>`;
  }).join('');
  if (opt.avg) {
    // one path for reported years, a dashed one from the last reported year into the forecast
    const pt = i => `${(L + i * slot + slot / 2).toFixed(1)},${Y(opt.avg[i]).toFixed(1)}`, seg = (a, b) => { let d = '', pen = false; for (let i = a; i <= b; i++) { if (opt.avg[i] == null) { pen = false; continue; } d += (pen ? 'L' : 'M') + pt(i); pen = true; } return d; };
    const cut = pj >= 0 ? pj - 1 : E.length - 1, d1 = seg(0, cut), d2 = pj >= 0 ? seg(Math.max(0, pj - 1), E.length - 1) : '';
    if (d1) g += `<path class="ra" d="${d1}"/>`; if (d2) g += `<path class="ra pj" d="${d2}"/>`;
  }
  const d = (E[last] || E[E.length - 1]).r;
  return `<div class="chart"><svg class="lc bcx" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || 'Bar chart')}">${g}</svg><div class="lcr" data-d="${esc(d)}">${d}</div></div>`;
}
// a series year by year from its first figure (1980 at the earliest, as the IMF's history goes) to next year's projection,
// with a 5-year rolling average to show the trend and the long-run average for the section heading
const AVG_N = 5;
function yearHist(c, k, to, fmt) {
  const s = eS(c, k), ys = Object.keys(s).map(Number).filter(y => y <= to);
  if (!ys.length) return {html: '<div class="nochart">No figures published</div>', mean: null};
  const from = Math.min(...ys), E = [], avg = [];
  for (let y = from; y <= to; y++) {
    const w = []; for (let j = y - AVG_N + 1; j <= y; j++) if (s[j] != null) w.push(s[j]);
    const a = w.length >= AVG_N - 1 ? w.reduce((t, v) => t + v, 0) / w.length : null, v = s[y] ?? null;
    avg.push(a);
    E.push({lbl: String(y), v, proj: y > ECON.d.year, r: `<b>${y}</b> ${v != null ? esc(fmt(v)) : 'no figure'}${a != null ? `<span class="ra-r">${AVG_N}-yr avg ${esc(fmt(a))}</span>` : ''}${yStat(y) ? `<span class="ra-r">${yStat(y)}</span>` : ''}`});
  }
  // the long-run average counts reported years only, not the IMF's estimate or projections
  const rep = ys.filter(y => y < ECON.d.year), mean = rep.length >= 10 ? {v: rep.reduce((t, y) => t + s[y], 0) / rep.length, a: rep[0], b: rep[rep.length - 1]} : null;
  const span = to - from, step = span > 30 ? 10 : span > 14 ? 5 : 2;
  const px = 318 / (span + 1), tick = i => i === 0 || ((from + i) % step === 0 && i * px >= 40 && (span - i) * px >= 40);
  return {html: sbarChart(E, {avg, clip: true, tick, aria: (EMET[k] ? EMET[k].long : '') + ` by year, ${from} to ${to}`}), mean};
}
const histHead = (t, h, fmt) => `<div class="dsec">${t}${h.mean ? `<span class="dval" title="Average of every reported year, ${h.mean.a} to ${h.mean.b}"><small>avg ${esc(fmt(h.mean.v))} since ${h.mean.a}</small></span>` : ''}</div>`;
const raKey = `<span><i class="rak"></i>${AVG_N}-year average</span>`;
const eTile = (lbl, v, sub, col) => `<div><span>${esc(lbl)}</span><b${col ? ` style="color:rgb(${col})"` : ''}>${v}</b><small>${sub}</small></div>`;
function econHTML(c) {
  const head = `<div class="dsec">Economy${ECON.d && ECON.d.weo ? `<span class="dval"><small>IMF · ${esc(ECON.d.weo)}</small></span>` : ''}</div>`;
  if (!ECON.d) { loadEcon(); return head + '<div class="nochart">Loading IMF figures…</div>'; }
  const s = ECON.s[c], o = ECON.d.countries[c], Y = ECON.d.year;
  if (!s) return head + `<div class="nochart">The IMF and World Bank publish no economic figures for ${esc(ctryName(c))}.</div>`;
  const src = o.src || {};
  const tile = k => { const m = EMET[k], l = eLatest(c, k); if (!l) return eTile(m.long, '—', 'not published'); return eTile(m.lbl === 'Debt' ? 'Government debt' : m.lbl === 'Growth' ? 'Real GDP growth' : m.lbl, m.fmt(l.v), `${l.y}${yStat(l.y) ? ' · estimate' : ''}${src[k] === 'wb' ? ' · World Bank' : ''}`, inkOf(m.stops, l.v)); };
  const usd = eLatest(c, 'usd'), pc = eLatest(c, 'pc');
  const tiles = `<div class="wxgrid egrid">${tile('gdp')}${tile('bal')}${tile('debt')}${tile('cpi')}${tile('unemp')}${usd ? eTile('Economy size', fmtUSDbn(usd.v).replace(' trillion', ' tn').replace(' billion', ' bn'), `${pc ? '$' + Math.round(pc.v).toLocaleString() + ' a person' : usd.y}`) : eTile('Economy size', '—', 'not published')}</div>`;
  const pct = v => sgn(v) + '', hg = yearHist(c, 'gdp', Y + 1, pct);
  let charts = histHead('Real GDP growth (% a year)', hg, pct) + hg.html + `<div class="lk"><span><i style="background:#6f9cbc"></i>Grew</span><span><i style="background:#d39a6b"></i>Shrank</span>${raKey}</div>`
    + (src.gdp === 'wb' ? '<div class="srcl">World Bank: the IMF has no current series for this country</div>' : '') + trustHTML(c);
  if (Object.keys(eS(c, 'bal')).length) { const hb = yearHist(c, 'bal', Y + 1, pct); charts += histHead('Budget balance (% of GDP)', hb, pct) + hb.html + `<div class="lk"><span><i style="background:#6f9cbc"></i>Surplus</span><span><i style="background:#d39a6b"></i>Deficit, borrowed</span>${raKey}</div>`; }
  const debt = eS(c, 'debt');
  if (Object.keys(debt).length) charts += `<div class="dsec">Government debt (% of GDP)</div>` + lineChart([{s: Object.fromEntries(Object.entries(debt).filter(([y]) => +y >= Y - 25 && +y <= Y + 1)), c: '#c9824f', n: 'Debt'}], {floor0: true, proj: Y + 1, at: Y, fmt: v => v.toFixed(0) + '%', aria: 'Government debt as a share of GDP'});
  const cpi = eS(c, 'cpi'), un = eS(c, 'unemp'), win = s2 => Object.fromEntries(Object.entries(s2).filter(([y]) => +y >= Y - 20 && +y <= Y + 1));
  if (Object.keys(cpi).length || Object.keys(un).length) charts += `<div class="dsec">Inflation and unemployment (%)</div>` + lineChart([{s: win(cpi), c: '#e9a560', n: 'Inflation'}, {s: win(un), c: '#7fb3d9', n: 'Unemployment'}], {zero: true, proj: Y + 1, at: Y, fmt: v => v.toFixed(1) + '%', aria: 'Inflation and unemployment by year'})
    + (src.unemp === 'wb' ? '<div class="srcl">Unemployment: World Bank / ILO estimate</div>' : '');
  const rel = relHTML(src.gdp === 'wb' ? 'mixed' : 'good', `IMF WEO, from national statistics. ${Y} is an estimate; shaded years are forecasts.`);
  return head + tiles + charts + rel + (c === 'US' ? usFiscalHTML() : '');
}
// GDP trust: reported growth against night lights, political checks and the statistics office
const REGIME = ['Closed autocracy', 'Electoral autocracy', 'Electoral democracy', 'Liberal democracy'];
const DSS = v => v >= 1 ? 'follows the IMF\'s SDDS data standard' : v >= .5 ? 'follows the IMF\'s basic e-GDDS standard' : v === 0 ? 'no IMF data standard' : '';
const ah = (u, t) => `<a href="${escU(u)}" target="_blank" rel="noopener">${esc(t)}</a>`;
function trustLine(o, T) {
  if (!o.b) return o.nr === 'small' ? 'Too small or too dim to compare with night lights.' : 'No full growth series to compare.';
  if (o.b === 'ok') return o.gap <= -T.t[0] ? 'Reported growth is below what its night lights suggest.' : 'Reported growth matches what its night lights suggest.';
  const aut = o.aut && o.aut[1] && o.aut[0] * 2 >= o.aut[1], weak = o.spi && o.spi[0] < T.spiLow;
  return `Reported growth runs ${o.gap.toFixed(1)} pts a year ahead of its night lights.${!aut && !weak ? ' In a strong democracy this usually means finance or multinationals, not spin.' : ''}`;
}
function trustHTML(c) {
  const T = TRUST.d, o = T && T.countries[c]; if (!o) return '';
  const b = o.b ? TBADGE[o.b] : null, aut = o.aut && o.aut[1] && o.aut[0] * 2 >= o.aut[1], why = o.why || [];
  let h = `<div class="dsec">Can the growth figures be trusted?<span class="tbadge" style="--tc:${b ? b.c : '#7d8590'}"><i></i>${b ? b.l : 'Not rated'}</span></div><p class="tline">${esc(trustLine(o, T))}</p>`;
  if (o.l && o.g) {
    // what democracies' experience says GDP would be from this country's lights: the reference line applied year by year
    const ser = a => Object.fromEntries(a.slice(1).map((v, i) => [a[0] + i, v])), y0 = o.l[0];
    const ex = Object.fromEntries(o.l.slice(1).map((v, i) => [y0 + i, Math.round(1000 * Math.exp(T.ref.a / 100 * i + T.ref.slope * Math.log(v / 100))) / 10]));
    h += lineChart([{s: ser(o.g), c: '#7fb3d9', n: 'Reported GDP'}, {s: ex, c: '#e9a560', n: 'Lights suggest'}], {at: T.per[3], fmt: v => v.toFixed(0), aria: 'Reported real GDP against the GDP its night lights suggest, 2013 = 100'});
  }
  // the three signals: orange when it counts against the figures, blue when it does not
  const sig = (bad, lbl, v, sub, tip) => `<div class="tsig${bad ? ' bad' : ''}" title="${esc(tip)}"><span><i></i>${esc(lbl)}</span><b>${v}</b><small>${esc(sub)}</small></div>`;
  const tiles = [
    o.gap != null ? sig(why.includes('gap1') || why.includes('gap2'), 'Night lights', `${o.gap >= 0 ? '+' : '−'}${Math.abs(o.gap).toFixed(1)}`, 'pts a year gap', `Reported ${sgn(o.gy)} a year; lights ${sgn(o.gl)} a year, which in democracies goes with ${sgn(o.exp)}`) : sig(false, 'Night lights', '—', 'not compared', ''),
    o.reg ? sig(aut, 'Checks', o.reg[0] <= 1 ? 'Autocracy' : 'Democracy', `${['closed', 'electoral', 'electoral', 'liberal'][o.reg[0]]} · V-Dem`, aut ? `Autocratic in ${o.aut[0]} of ${o.aut[1]} years since ${T.per[0]}` : '') : sig(false, 'Checks', '—', 'no V-Dem rating', ''),
    o.spi ? sig(o.spi[0] < T.spiLow, 'Statistics', `${o.spi[0].toFixed(0)}<small>/100</small>`, `World Bank ${o.spi[1]}`, DSS(o.dss)) : sig(false, 'Statistics', '—', 'no World Bank score', ''),
  ];
  h += `<div class="tsigs">${tiles.join('')}</div>`;
  h += `<div class="srcl">${ah('https://doi.org/' + T.lights.doi, 'VIIRS lights')} · ${ah('https://v-dem.net/data/the-v-dem-dataset/', 'V-Dem')} · ${ah('https://www.worldbank.org/en/programs/statistical-performance-indicators', 'World Bank SPI')} · ${ah('https://doi.org/10.1086/720458', 'method')}</div>`;
  return h + relHTML('mixed', 'Indicative: lights miss services and finance. A flag, not proof.');
}
// the US federal budget month by month, straight from the Treasury's Monthly Treasury Statement
function usFiscalHTML() {
  const u = ECON.d.us || {}, mts = u.mts; if (!mts || !mts.months || !mts.months.length) return '';
  const M_ = mts.months.slice(-13), E = M_.filter(m => m.bal != null).map(m => ({lbl: monthLbl(m.m), v: m.bal, r: `<b>${esc(monthLbl(m.m, true))}</b> collected ${fmtUSDbn(m.rec)} · spent ${fmtUSDbn(m.out)} · ${m.bal < 0 ? 'deficit' : 'surplus'} ${fmtUSDbn(m.bal)}`}));
  const fyNow = Math.max(...Object.keys(mts.ytd).map(Number)), cur = mts.months.filter(m => m.fy === fyNow), prevSame = mts.months.filter(m => m.fy === fyNow - 1 && cur.some(x => x.m.slice(5) === m.m.slice(5)));
  const sum = a => a.reduce((t, m) => t + (m.bal || 0), 0), ytd = mts.ytd[fyNow], fyPrev = (u.fy || {})[fyNow - 1] || mts.ytd[fyNow - 1];
  const rows = [];
  if (fyPrev) rows.push(`<div><span>Fiscal year ${fyNow - 1} (Oct–Sep)</span><b>${fyPrev.bal < 0 ? 'deficit' : 'surplus'} ${fmtUSDbn(fyPrev.bal)}</b></div>`);
  if (ytd && cur.length) rows.push(`<div><span>Fiscal ${fyNow} so far (${cur.length} month${cur.length > 1 ? 's' : ''})</span><b>${ytd.bal < 0 ? 'deficit' : 'surplus'} ${fmtUSDbn(ytd.bal)}</b></div>`);
  if (ytd && cur.length && prevSame.length === cur.length) { const pv = sum(prevSame); rows.push(`<div><span>Same months a year earlier</span><b>${pv < 0 ? 'deficit' : 'surplus'} ${fmtUSDbn(pv)}</b></div>`); }
  if (u.debt) rows.push(`<div><span>Total public debt</span><b>$${u.debt.total.toFixed(2)} trillion</b></div>`);
  if (u.debt && u.debt.yearAgo) rows.push(`<div><span>Change in a year</span><b>${u.debt.total >= u.debt.yearAgo ? '+' : '−'}$${Math.abs(u.debt.total - u.debt.yearAgo).toFixed(2)} trillion</b></div>`);
  const fys = Object.entries(u.fy || {}).map(([y, v]) => ({lbl: "'" + String(y).slice(2), v: v.bal, r: `<b>FY ${y}</b> collected ${fmtUSDbn(v.rec)} · spent ${fmtUSDbn(v.out)} · ${v.bal < 0 ? 'deficit' : 'surplus'} ${fmtUSDbn(v.bal)}`}));
  return `<div class="dsec">US federal budget, month by month ($ billion)</div>${sbarChart(E, {aria: 'US federal deficit or surplus by month'})}<div class="kv">${rows.join('')}</div>`
    + (fys.length ? `<div class="dsec">Deficit by fiscal year ($ billion)</div>${sbarChart(fys, {aria: 'US federal deficit by fiscal year'})}` : '')
    + `<div class="srcl">US Treasury, Monthly Treasury Statement to ${esc(fmtLong(mts.asOf))}${u.debt ? ` · Debt to the Penny, ${esc(fmtLong(u.debt.asOf))}` : ''}</div>`
    + relHTML('high', 'US Treasury, monthly: federal cash only, not states.');
}
// key numbers and plain-language notes for the Analysis block
function econAnalysis(c, rows, notes) {
  if (!ECON.d || !ECON.s[c]) return;
  const g = eLatest(c, 'gdp'), b = eLatest(c, 'bal'), d = eLatest(c, 'debt'), p = eLatest(c, 'cpi'), t = tOf(c);
  if (g) {
    const past = [], s = eS(c, 'gdp'); for (let y = g.y - 10; y < g.y; y++) if (s[y] != null) past.push(s[y]);
    const avg = past.length >= 5 ? past.reduce((t, v) => t + v, 0) / past.length : null;
    notes.push(g.v < 0 ? `Shrinking ${Math.abs(g.v).toFixed(1)}% in ${g.y}.` : `Growing ${g.v.toFixed(1)}% in ${g.y}${avg != null ? `, ${g.v > avg + .5 ? 'above' : g.v < avg - .5 ? 'below' : 'near'} its ${avg.toFixed(1)}% ten-year average` : ''}.`);
  }
  if (b) {
    const ds = eS(c, 'debt'), d10 = d && ds[d.y - 10] != null ? ds[d.y - 10] : null;
    notes.push(b.v < 0 ? `Borrows ${Math.abs(b.v).toFixed(1)}% of GDP a year${d ? `; debt ${d.v.toFixed(0)}% of GDP${d10 != null ? ` (${d10.toFixed(0)}% in ${d.y - 10})` : ''}` : ''}.` : `Budget surplus of ${b.v.toFixed(1)}% of GDP.`);
    if (g && g.v > 0 && b.v <= -3 && Math.abs(b.v) > g.v) notes.push('Borrowing outpaces growth: hard to sustain.');
  }
  if (p && p.v >= 10) notes.push(`Inflation ${p.v.toFixed(0)}%: eats wages and inflates money-terms growth.`);
  if (t && t.b && t.b !== 'ok') notes.push(`GDP figures: ${TBADGE[t.b].l.toLowerCase()} (see the trust check).`);
}

/* ---------- North America ---------- */
function loadNA() {
  if (!naP) naP = Promise.all([loadData('na.js'), loadData('politics.js'), loadGeo()]).then(() => { NA.d = window.GEO_NA; POL.d = cleanColours(window.GEO_POL); buildNA(); refresh(); if (ready) M.draw(); })
    .catch(() => { naP = null; if (!NA.d) toast('Could not load North America.'); });
  return naP;
}
const normT = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70);
function buildNA() {
  const d = NA.d; let i = 0;
  const reg = (x, base) => { x.id = base + (i++); byId.set(x.id, x); return x; };
  const seen = new Set(), brief = [];
  const add = (it, src, lat, lng) => { const k = normT(it.t); if (seen.has(k)) return; seen.add(k); brief.push(reg({...it, sub_: it.kind, kind: 'brief', src_: src, n: it.t, lat, lng, dn: it.at ? dayNum(it.at.slice(0, 10)) : null}, 920000)); };
  for (const it of d.us_wh || []) add(it, 'wh', 38.8977, -77.0365);
  for (const it of d.us_docs || []) {
    const w = brief.find(b => b.src_ === 'wh' && Math.abs(new Date(b.at) - new Date(it.at)) < 21 * 864e5 && SameStory.sameTitle(b.t, it.t));
    if (w) { w.eo = w.eo || it.eo; w.sub_ = w.sub_ || it.kind; w.d = w.d || it.d; w.fr = it.u; } else add(it, 'fr', 38.8977, -77.0365);
  }
  for (const it of d.ca_pm || []) add(it, 'pm', 45.4236, -75.7009);
  NA.brief = brief.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  NA.border = (d.border || []).map(p => reg({...p, kind: 'bwt'}, 930000));
  NA.quakes = (d.quakes || []).map(q => reg({...q, kind: 'quake', n: q.p}, 940000));
  NA.regions = {};
  for (const [code, o] of Object.entries(POL.d.regions || {})) {
    if (!GEO.r[code]) continue;
    const [lng, lat] = GEO.centre[code];
    NA.regions[code] = reg({...o, kind: 'region', code, n: GEO.r[code].n, lat, lng}, 950000);
  }
  for (const code of Object.keys(GEO.r)) if (!NA.regions[code]) { const [lng, lat] = GEO.centre[code]; NA.regions[code] = reg({kind: 'region', code, n: GEO.r[code].n, lat, lng}, 950000); }
  for (const c of ['US', 'CA']) { const o = POL.d.countries[c]; if (o) { const [lat, lng] = c === 'US' ? [38.8977, -77.0365] : [45.4236, -75.7009]; NA[c] = reg({...o, kind: 'fed', code: c, n: c === 'US' ? 'United States' : 'Canada', lat, lng}, 960000); } }
}
const BRIEF_SRC = {wh: {lbl: 'White House', c: '#9fc2ff'}, fr: {lbl: 'Federal Register', c: '#c9b6ff'}, pm: {lbl: 'Prime Minister of Canada', c: '#ff9b9b'}};
function naBrief() {
  const r = dayRange(), q = S.q.toLowerCase();
  return (NA.brief || []).filter(b => (S.naFilter === 'all' || b.src_ === S.naFilter) && (!r || b.dn == null || (b.dn >= r[0] && b.dn <= r[1])) && (!q || (b.t + ' ' + (b.d || '')).toLowerCase().includes(q)));
}
function renderNA() {
  $('#feedTitle').textContent = 'Briefing';
  naControls();
  if (!NA.d) { $('#feed').innerHTML = '<div class="empty">Loading North America…</div>'; setStats([['–', ''], ['–', ''], ['–', '']]); return; }
  if (ready) M.draw();
  const L = naBrief(), worst = (NA.border || []).reduce((m, p) => p.car != null && p.car > (m ? m.car : -1) ? p : m, null);
  setStats([[L.length, 'Briefing items'], [worst ? worst.car + ' min' : '–', 'Longest border wait'], [(NA.quakes || []).filter(q => q.m >= 4).length, 'Quakes M4+ (7 days)']]);
  $('#feedCount').textContent = '';
  const fed = ['US', 'CA'].map(c => NA[c]).filter(Boolean).map(x => `<button class="item fed${x.id === S.selected ? ' sel' : ''}" data-id="${x.id}"><span class="sw" style="background:${x.color || '#7d8590'}"></span><span><span class="t">${esc(x.n)} · ${esc(x.hog || '')}</span><span class="m"><span>${esc(x.party || '')}</span>${x.federal ? `<span>·</span><span>${esc(x.federal.lines[0].split(':')[0])}</span>` : ''}</span></span></button>`).join('');
  $('#feed').innerHTML = fed + (L.length ? L.slice(0, S.feedLimit).map(b => { const s = BRIEF_SRC[b.src_]; return `<button class="item brief${b.id === S.selected ? ' sel' : ''}" data-id="${b.id}"><span class="wd"><b>${b.at ? new Date(b.at).getDate() : '–'}</b>${b.at ? new Date(b.at).toLocaleDateString('en-GB', {month: 'short'}) : ''}</span><span><span class="t">${esc(b.t)}</span><span class="m"><span style="color:${s.c}">${s.lbl}</span>${b.eo ? `<span>·</span><span>Executive Order ${esc(b.eo)}</span>` : b.sub_ ? `<span>·</span><span>${esc(b.sub_)}</span>` : ''}<span>·</span><span>${ago(b.at)}</span></span></span></button>`; }).join('')
    : '<div class="empty">Nothing in this period.</div>');
}
const NEWS_HEX = '#79d8ee';
const worldRow = o => ({id: o.x.id, t: o.x.kind === 'news' ? o.x.t : itemTitle(o.x), lbl: o.lbl, col: o.col, sub: o.sub, at: o.x.kind === 'wire' ? o.x.date : o.at, img: o.x.kind === 'news' ? o.x.img : ''});
const W_ROW = {
  brief: b => ({x: b, at: b.at, lbl: BRIEF_SRC[b.src_].lbl, col: BRIEF_SRC[b.src_].c, sub: b.eo ? 'Executive Order ' + b.eo : b.sub_ || ''}),
  news: n => ({x: n, at: n.at || n.seen, lbl: 'News', col: NEWS_HEX, sub: n.loc ? n.loc.n : n.places.slice(0, 2).map(p => p.name).join(' · ')}),
  wire: x => ({x, at: x.at, lbl: 'S2 Wire', col: '#e9c46f', sub: x.sec || ''}),
  inc: a => ({x: a, at: a.at, lbl: a.t, col: incT(a).hex, sub: [REGION[a.r], casTxt(a)].filter(Boolean).join(' · ')}),
};
function byNewest(L) {
  for (const o of L) o.day = isoDay(o.x.kind === 'wire' ? o.x.date : o.at);
  return L.sort((a, b) => b.day.localeCompare(a.day) || (b.at || '').localeCompare(a.at || ''));
}
function renderWorld() {
  if (warsOn()) { $('#feedTitle').textContent = 'War'; $('#feedCount').textContent = ''; euControls(); naControls(); demLegend(); if (ready) M.draw(); WARS.render($('#feed')); return; }
  if (S.pane === 'countries') { $('#feedTitle').textContent = 'Briefing'; if (econOn()) renderEcon(); else renderEU(); naControls(); return; }
  $('#feedTitle').textContent = 'Briefing';
  if (DEM.d && (S.year == null || !yearsOf(S.met).includes(S.year))) S.year = defaultYear(S.met);
  euControls(); naControls(); demLegend();
  if (!NA.d && !INC.items && !NEWS.items) { $('#feed').innerHTML = '<div class="empty">Loading the world briefing…</div>'; setStats([['–', ''], ['–', ''], ['–', '']]); return; }
  if (ready) M.draw();
  const r = dayRange(), q = S.q.toLowerCase(), f = S.naFilter, inR = dn => !r || dn == null || (dn >= r[0] && dn <= r[1]);
  const L = [];
  if (f === 'all' || ['wh', 'fr', 'pm'].includes(f)) L.push(...naBrief().map(W_ROW.brief));
  if ((f === 'all' && S.layers.w_news) || f === 'news') L.push(...(S.newsPlace && S.newsPlace.startsWith('x:') || (f !== 'news' && !q && !S.newsPlace) ? topNews(newsFiltered()) : newsFiltered()).map(W_ROW.news));
  if (S.newsPlace) L.splice(0, L.length, ...L.filter(o => o.x.kind === 'news'));
  if (f === 'all' || f === 'wire') L.push(...wireFiltered().map(W_ROW.wire));
  if ((f === 'all' && S.layers.w_inc) || f === 'inc') L.push(...incFiltered('w').map(W_ROW.inc));
  byNewest(L);
  const t30 = Date.now() - 30 * 864e5;
  setStats([[L.length, 'Briefing items'], [(INC.w || []).filter(a => a.at && new Date(a.at) > t30).length, 'Incidents, 30d'], [(INC.w || []).filter(a => a.at && new Date(a.at) > t30).reduce((s, a) => s + a.k, 0), 'Killed, 30d']]);
  $('#feedCount').innerHTML = S.newsPlace ? `<button class="linkbtn" id="clearPlace">${esc(placeName(S.newsPlace))} · show all</button>` : 'Newest first';
  const pin = WIRE.reports && WIRE.reports[0] && !S.q && (f === 'all' || f === 'wire') ? wireCard(WIRE.reports[0], 'Latest from the S2 Wire') : '';
  $('#feed').innerHTML = pin + (L.length ? feedRows(L, worldRow) : '<div class="empty">Nothing in this period.</div>');
}
function naControls() {
  const box = $('#naCtl'); if (!box) return;
  box.hidden = !(S.theatre === 'world' && (S.pane === 'feed' || warsOn())); if (box.hidden) return;
  if (warsOn()) { box.innerHTML = WARS.picker(); return; }
  const mk = (NA.d && NA.d.markets) || [];
  const spark = a => { if (!a || a.length < 2) return ''; const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || 1; return `<svg viewBox="0 0 60 18" preserveAspectRatio="none"><polyline points="${a.map((v, i) => `${(i / (a.length - 1) * 60).toFixed(1)},${(17 - (v - lo) / r * 16).toFixed(1)}`).join(' ')}"/></svg>`; };
  box.innerHTML = (false ? `<div class="mkts">${mk.map(m => `<div class="mk ${m.chg > 0 ? 'up' : m.chg < 0 ? 'down' : ''}" title="${esc(m.src)} · ${esc(new Date(m.at).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}"><span>${esc(m.n)}</span><b>${m.v >= 1000 ? Math.round(m.v).toLocaleString() : m.v.toFixed(m.v < 10 ? 4 : 2)}</b><em>${m.chg != null ? (m.chg > 0 ? '+' : '') + m.chg.toFixed(2) + '%' : ''}</em>${spark(m.spark)}</div>`).join('')}</div>` : '')
    + `<div class="chips" id="naFilt">${[['all', 'All'], ['news', 'News'], ['wire', 'S2 Wire'], ['inc', 'Incidents'], ['wh', 'White House'], ['fr', 'US orders'], ['pm', 'Canada PM']].map(([k, l]) => `<button data-f="${k}" class="${S.naFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
const quakeCol = m => m >= 6 ? [255, 59, 48] : m >= 5 ? [255, 120, 40] : m >= 4 ? [255, 186, 60] : [255, 226, 140];
const waitCol = w => w == null ? [140, 150, 160] : w >= 45 ? [255, 69, 58] : w >= 20 ? [255, 176, 46] : [52, 199, 89];
function geoLayers(sel) {
  const out = [];
  const econ = !!(econOn() && ECON.d);
  if ((S.theatre === 'eu' || S.theatre === 'world') && GEO.cp && (DEM.d || econ)) {
    const pol = !econ && S.euMode === 'pol' && POL.d, k = econ ? S.emet : S.met, m = econ ? EMET[k] : MET[k], y = econ ? econYear() : S.year, tint = econ || (!!DEM.d && (S.theatre === 'eu' || S.layers.w_ctry));
    const inDem = c => DEM.d && DEM[c];
    const fill = d => { if (!tint) return [255, 255, 255, 2];
      if (econ) { const v = evAt(d.code, k, y); return v != null ? [...ramp(m.stops, v), 215] : [40, 46, 56, 110]; }
      if (!inDem(d.code)) return [255, 255, 255, 2];
      if (pol) { const o = POL.d.countries[d.code]; return o ? [...hexRGB(polColour(o)), 205] : [40, 46, 56, 120]; }
      const v = valAt(d.code, k, y); return v ? [...ramp(m.stops, v.v), 215] : [40, 46, 56, 110]; };
    const isSel = d => (DEM[d.code] && DEM[d.code].id === sel) || (CT[d.code] && CT[d.code].id === sel);
    if (tint) out.push(new deck.PolygonLayer({id: 'geo-veil', data: [{p: [[-180, -85], [180, -85], [180, 85], [-180, 85]]}], getPolygon: d => d.p, getFillColor: [6, 9, 14, S.basemap === 'sat' ? 95 : 35], stroked: false, pickable: false}));
    out.push(new deck.PolygonLayer({id: 'geo-fill', data: GEO.cp, pickable: true, getPolygon: d => d.rings, getFillColor: fill,
      getLineColor: d => tint && (econ || inDem(d.code)) ? [255, 255, 255, 95] : [0, 0, 0, 0], getLineWidth: tint ? .7 : 0, lineWidthUnits: 'pixels', autoHighlight: false,
      transitions: {getFillColor: {duration: 450}}, updateTriggers: {getFillColor: [econ, !!pol, k, y, tint, !!DEM.d], getLineColor: [tint, econ, !!DEM.d], getLineWidth: tint}}));
    const selP = GEO.cp.filter(isSel);
    if (selP.length) {
      out.push(new deck.PolygonLayer({id: 'geo-sel-glow', data: selP, getPolygon: d => d.rings, filled: false, stroked: true, getLineColor: [255, 255, 255, 55], getLineWidth: 7, lineWidthUnits: 'pixels', lineJointRounded: true}));
      out.push(new deck.PolygonLayer({id: 'geo-sel', data: selP, getPolygon: d => d.rings, filled: true, getFillColor: [255, 255, 255, 22], stroked: true, getLineColor: [255, 255, 255, 240], getLineWidth: 1.8, lineWidthUnits: 'pixels', lineJointRounded: true}));
    }
    if (tint && M.zoom >= 3 && !(econ && m.cat)) {
      const lead = c => { const o = POL.d.countries[c]; return o && o.hog ? o.hog.split(' ').slice(-1)[0] : ''; };
      const val = c => econ ? (evAt(c, k, y) != null ? m.fmt(evAt(c, k, y)) : '') : pol ? lead(c) : valAt(c, k, y) ? m.fmt(valAt(c, k, y).v) : '';
      // a country is named once it is wide enough on screen to carry its label (the selected one always is)
      const px = 256 * 2 ** M.zoom / 360, L = [];
      for (const c of econ ? ECON.codes : DEM.codes) {
        if (!GEO.centre[c]) continue; const t = val(c), on = isSel({code: c}); if (!t || (!on && (GEO.wide[c] || 0) * px < 44)) continue;
        L.push({p: GEO.centre[c], t: ctryName(c) + '\n' + t, r: GEO.wide[c] || 0, must: on});
      }
      M.naming = L.length > 0;
      out.push(labelLayer('geo-val', roomFor(L, M.zoom)));
    }
  }
  if ((S.theatre === 'na' || S.theatre === 'world') && GEO.rp && NA.d) {
    if (false) out.push(new deck.PolygonLayer({id: 'reg-fill', data: GEO.rp, pickable: true, getPolygon: d => d.rings,
      getFillColor: d => { const x = NA.regions[d.code]; return x && x.color ? [...hexRGB(x.color), x.id === sel ? 200 : 115] : [90, 96, 104, 70]; },
      getLineColor: d => NA.regions[d.code] && NA.regions[d.code].id === sel ? [255, 255, 255, 255] : [235, 240, 245, 140], getLineWidth: d => NA.regions[d.code] && NA.regions[d.code].id === sel ? 2.5 : .8, lineWidthUnits: 'pixels',
      updateTriggers: {getFillColor: sel, getLineColor: sel, getLineWidth: sel}}));
    if (false) out.push(new deck.ScatterplotLayer({id: 'quakes', data: NA.quakes || [], pickable: true, getPosition: q => [q.lng, q.lat], radiusUnits: 'pixels',
      getRadius: q => (q.id === sel ? 4 : 2) + Math.pow(Math.max(q.m, 2.5) - 2, 1.6) * 2.4, getFillColor: q => [...quakeCol(q.m), Date.now() - new Date(q.at) < 864e5 ? 220 : 120], stroked: true,
      getLineColor: q => q.id === sel ? [255, 255, 255, 255] : [20, 10, 0, 180], getLineWidth: q => q.id === sel ? 2 : .8, lineWidthUnits: 'pixels', updateTriggers: {getRadius: sel, getLineColor: sel, getLineWidth: sel}}));
    if (S.layers.na_bwt) out.push(new deck.ScatterplotLayer({id: 'bwt', data: NA.border || [], pickable: true, getPosition: p => [p.lng, p.lat], radiusUnits: 'pixels',
      getRadius: p => p.id === sel ? 9 : 6, getFillColor: p => [...waitCol(p.car), 240], stroked: true, getLineColor: [255, 255, 255, 230], getLineWidth: 1.5, lineWidthUnits: 'pixels', updateTriggers: {getRadius: sel}}));
  }
  return out;
}
function geoPick(id, o) {
  if (id === 'geo-fill') return ctryObj(o.code);
  if (id === 'reg-fill') return NA.regions[o.code];
  return o;   // quakes, border crossings are registered objects
}
function geoTip(id, o) {
  const x = geoPick(id, o); if (!x) return null;
  if (x.kind === 'ctry') {
    if (econOn() && ECON.d && EMET[S.emet].cat) { const o = tOf(x.code); return {n: x.n, kind: 'live', sub: o && o.b ? `GDP trust: ${TBADGE[o.b].l}${o.gap >= .5 ? ` · growth ${o.gap.toFixed(1)} pts a year above its lights` : ''}` : 'GDP trust: not rated'}; }
    if (econOn()) { if (!ECON.d) return {n: x.n, kind: 'live', sub: 'Loading IMF figures…'}; const m = EMET[S.emet], y = econYear(), v = evAt(x.code, S.emet, y); return {n: x.n, kind: 'live', sub: v != null ? `${m.long}: ${m.fmt(v)} (${y}${yStat(y) ? ', ' + yStat(y) : ''})` : `No IMF figure for ${y}`}; }
    if (!DEM.d || !DEM.d.data[x.code]) return {n: x.n, kind: 'live', sub: 'Click for the economy'};
    if (S.euMode === 'pol') { const p = POL.d.countries[x.code] || {}; const h = p.hosP, g = p.hogP; return {n: x.n, kind: 'live', sub: h ? [SHORT(h.title) + ' ' + h.name, g && g.name !== h.name ? SHORT(g.title) + ' ' + g.name : ''].filter(Boolean).join(' · ') : [p.hog, p.party].filter(Boolean).join(' · ') || 'No data'}; }
    const v = valAt(x.code, S.met, S.year); return {n: x.n, kind: 'live', sub: v ? `${MET[S.met].lbl}: ${MET[S.met].fmt(v.v)} (${v.y})` : 'No figure for this year'};
  }
  if (x.kind === 'region') return {n: x.n, kind: 'live', sub: x.hog ? `${x.hog} · ${x.party || 'party not listed'}` : 'Not listed on Wikidata'};
  if (x.kind === 'quake') return {n: `M${x.m.toFixed(1)} · ${x.p}`, kind: 'live', sub: ago(x.at) + ` · ${x.dep} km deep`};
  if (x.kind === 'bwt') return {n: x.n, kind: 'live', sub: x.car != null ? `Cars ${x.car} min${x.truck != null ? ` · trucks ${x.truck} min` : ''}` : (x.carSt || 'No reading')};
  return null;
}
// how far to trust an item, by where it comes from; the detail panel says why
const isSocial = u => /(^|\.)(x|twitter|t|telegram|youtube|facebook|instagram|tiktok)\.(com|me)/.test(domain(u));
// Pavle's ratings: the sources are solid (S2 Underground, the Ukraine maps and the newsrooms), except Disclose.tv and AF Post, which count for little on their own
const relOf = x => x.kind === 'news' ? newsRel(x) : x.kind === 'brief' || (x.kind === 'event' && x.src === 'uacm') ? 'high' : ['event', 'inc', 'wire', 'wirerep'].includes(x.kind) ? 'good' : 'mixed';
function relTag(x) {
  if (x.kind === 'cuba') return `<span class="rt" style="--rc:${CU_REL[x.rel].hex}">${CU_REL[x.rel].lbl}</span>`;
  const [l, c] = REL[relOf(x)]; return `<span class="rt" style="--rc:${c}">${l === 'Unverified' ? l : l + ' reliability'}</span>`;
}
/* ---------- analysis: context, numbers and a reliability label for the detail panel ---------- */
const REL = {high: ['High', '#5fd38d'], good: ['Good', '#a3d977'], mixed: ['Mixed', '#f7c84a'], low: ['Unverified', '#ff8a7a']};
const relHTML = (lvl, why) => { const [l, c] = REL[lvl]; return `<div class="relbl" style="--rc:${c}"><b><i></i>${l}</b><span>${esc(why)}</span></div>`; };
const anaRow = (k, v, s) => `<div${s ? ` title="${esc(s)}"` : ''}><b>${v}</b><span>${esc(k)}</span>${s ? `<small>${esc(s)}</small>` : ''}</div>`;
const anaBox = (rows, notes, rel) => (rows.length || notes.length || rel) ? `<div class="dsec">Analysis</div><div class="ana">${rows.length ? `<div class="anag">${rows.join('')}</div>` : ''}${notes.length ? `<ul class="anan">${notes.slice(0, 4).map(n => `<li>${n}</li>`).join('')}</ul>` : ''}${rel || ''}</div>` : '';
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many || one + 's'}`;
const pctChg = (a, b) => b ? Math.round((a - b) / b * 100) : null;
// shortest distance in km from a point to the estimated front line
function frontKm(p) {
  const F = (typeof D !== 'undefined' && D.front) || []; if (!F.length || !Number.isFinite(p.lat)) return null;
  const kx = 111.32 * Math.cos(p.lat * Math.PI / 180), ky = 110.57; let best = Infinity;
  for (const f of F) for (let i = 1; i < f.c.length; i++) {
    const ax = (f.c[i - 1][0] - p.lng) * kx, ay = (f.c[i - 1][1] - p.lat) * ky, dx = (f.c[i][0] - f.c[i - 1][0]) * kx, dy = (f.c[i][1] - f.c[i - 1][1]) * ky, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0; best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
const STRIKE_WHY = {
  drone: 'Drone strike: FPV near the front, or long-range attack drones deep behind it.',
  missile: 'Missile strike: usually infrastructure, airfields or cities far from the front.',
  bomb: 'Glide bomb: dropped from aircraft, hits towns 40–70 km from the line.',
  artillery: 'Artillery: reaches 20–40 km, so it clusters at the front.',
  blast: 'Explosion reported, weapon unclear.'};
const CAT_WHY = {ground: 'Ground action: the moves that shift the front line.', other: 'General report: sightings, aftermath or losses.'};
const PRIO_WHY = {flash: 'FLASH: changes the picture right now.', immediate: 'IMMEDIATE: significant and time-sensitive.', priority: 'PRIORITY: worth reading today.', routine: 'ROUTINE: regular update.'};
function analysisHTML(x) {
  const rows = [], notes = []; let rel = '';
  const T = dayNum(todayISO);
  if (x.kind === 'event') {
    const fk = frontKm(x);
    if (fk != null) rows.push(anaRow('From the front', fk < 1 ? 'On it' : Math.round(fk) + ' km', fk > 120 ? 'deep strike' : fk > 40 ? 'rear, in glide-bomb reach' : 'combat zone'));
    const near = events.filter(y => y.id !== x.id && y.dn != null && kmBetween(x, y) < 20), n30 = near.filter(y => y.dn > T - 30), a7 = near.filter(y => y.dn > T - 7).length, b7 = near.filter(y => y.dn <= T - 7 && y.dn > T - 14).length;
    rows.push(anaRow('Within 20 km', n30.length.toLocaleString(), `30 days · ${n30.filter(y => y.cat === 'strike').length} strikes`));
    rows.push(anaRow('7 days vs prior', `${a7} vs ${b7}`, a7 > b7 * 1.5 && a7 >= 3 ? '▲ rising' : b7 > a7 * 1.5 && b7 >= 3 ? '▼ easing' : 'steady'));
    notes.push(esc(x.cat === 'strike' ? STRIKE_WHY[x.st || 'blast'] : CAT_WHY[x.cat] || ''));
    if (x.side) notes.push(x.side === 'ru' ? 'Most likely a Ukrainian strike.' : 'Most likely a Russian strike.');
    const social = relOf(x) === 'low';
    rel = x.src === 'uacm' ? relHTML('high', 'Geolocated by UA Control Map: the place is solid, the rest rests on the footage.')
      : relHTML('good', social ? 'Placed by hand from the footage in one social-media post.' : 'Mapped by hand from the linked report.');
  } else if (x.kind === 'inc') {
    const t = incT(x), same = (INC.items || []).filter(y => y.c === x.c && y.r === x.r && y.id !== x.id);
    const late = x.r === 'ir' && irBehind(), T = late ? irLast() : dayNum(todayISO);   // compare weeks the log covers
    const s30 = same.filter(y => y.dn != null && y.dn > T - 30), near = (INC.items || []).filter(y => y.id !== x.id && kmBetween(x, y) < 50);
    rows.push(anaRow(`${t.lbl}, ${REGION[x.r]}, 30 days`, s30.length.toLocaleString(), s30.length ? `${s30.reduce((s, y) => s + (y.k || 0), 0)} killed in those` : 'none logged'));
    rows.push(anaRow('Others within 50 km', near.length.toLocaleString(), 'all time'));
    const a7 = same.filter(y => y.dn != null && y.dn > T - 7).length, b7 = same.filter(y => y.dn != null && y.dn <= T - 7 && y.dn > T - 14).length;
    rows.push(anaRow(late ? `Same kind, 7 days to ${fmtDate(isoOf(T))} vs prior` : 'Same kind, this week vs last', `${a7} vs ${b7}`, a7 > b7 * 1.5 && a7 >= 3 ? '▲ picking up' : b7 > a7 * 1.5 && b7 >= 3 ? '▼ easing' : 'about steady'));
    if (x.nm && /^warning\b/i.test(x.nm)) notes.push('UKMTO (Royal Navy shipping desk): the incident is solid, blame is provisional.');
    if (x.r === 'ir') notes.push('Part of the Iran conflict: strikes, shipping attacks and losses.');
    if (x.dn == null) notes.push('Source date is in the future, likely a typo.');
    rel = relHTML('good', 'S2 Underground analysts, from open sources. Single entries can still change.');
  } else if (x.kind === 'news') {
    const ks = (x.places || []).map(p => p.k || p.iso), wk = (NEWS.items || []).filter(y => y.id !== x.id && y.dn != null && y.dn > T - 7 && y.places.some(p => ks.includes(p.k || p.iso)));
    if (ks.length) rows.push(anaRow('Same places', wk.length.toLocaleString(), '7 days · ' + (x.places || []).slice(0, 3).map(p => p.name).join(', ')));
    rows.push(anaRow('Published', ago(x.at || x.seen) || '—', x.o.length ? plural(Math.max(x.o.length, (newsBomb(x) || {}).n || 0), 'outlet') : 'one source'));
    // is this part of a running story? find the most specific name in the headline that other recent stories share
    const recent = (NEWS.items || []).filter(y => y.id !== x.id && y.dn != null && y.dn > T - 7), words = [...new Set((x.n || '').match(/\b[A-Z][\w'’-]{3,}\b/g) || [])].filter(w => !/^(The|This|That|With|From|After|Over|Says|Will|What|When|Breaking|News|Report|Reports)$/.test(w));
    const hits = words.map(w => ({w, ys: recent.filter(y => new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(y.n || ''))})).filter(h => h.ys.length && h.ys.length < Math.max(6, recent.length * .25)).sort((a, b) => b.ys.length - a.ys.length);
    if (hits[0]) { const h = hits[0], first = h.ys.reduce((m, y) => Math.min(m, new Date(y.at || y.seen).getTime() || Infinity), new Date(x.at || x.seen).getTime() || Infinity);
      rows.push(anaRow(`“${h.w}”`, h.ys.length.toLocaleString(), `7 days · since ${ago(new Date(first).toISOString())}`));
      notes.push(h.ys.length >= 3 ? `Developing story: ${plural(h.ys.length, 'other headline')} on ${esc(h.w)} this week.` : ''); }
    else notes.push('No related headlines this week.');
    const lv = newsRel(x), by = ((newsBomb(x) || {}).outlets || x.o).filter(o => o !== 'AF Post'), solid = by.filter(o => NEWS.solid.has(o.toLowerCase())), who = solid.length ? solid : by, thru = x.src === 'afpost' ? 'AF Post' : 'Disclose.tv';
    rel = relHTML(lv, lv !== 'mixed' && who.length ? `Reported by ${who.slice(0, 3).join(', ')}${who.length > 3 ? ` and ${who.length - 3} more` : ''}. Found through ${thru}.` : who.length ? `Only ${who.slice(0, 2).join(' and ')} so far, found through ${thru}.` : `${thru} alone: a fast aggregator with a slant. Check the original.`);
  } else if (x.kind === 'brief') {
    if (x.eo) notes.push(`Executive Order ${esc(x.eo)}: binding on federal agencies; courts or Congress can undo it.`);
    else if (x.src_ === 'fr') notes.push('Federal Register: in force from its stated date.');
    rel = relHTML('high', `Official: published by ${BRIEF_SRC[x.src_].lbl} itself.`);
  } else if (x.kind === 'wire' || x.kind === 'wirerep') {
    const r = x.kind === 'wire' ? x.rep : x, p = (r.prio || '').toLowerCase();
    if (PRIO_WHY[p]) notes.push(esc(PRIO_WHY[p]));
    if (x.kind === 'wire') { const same = (WIRE.items || []).filter(y => y.place === x.place && y.id !== x.id); rows.push(anaRow(`Earlier Wire items on ${x.place}`, same.length.toLocaleString(), same[0] ? 'latest ' + fmtDate(same[0].date) : '')); }
    rel = relHTML('good', 'S2 Underground analysts: reporting, with their judgement marked as comment.');
  } else if (x.kind === 'fire') {
    const F = LIVE.fires || [], near = F.filter(f => Math.abs(f.lat - x.lat) < .15 && Math.abs(f.lng - x.lng) < .2).length - 1;
    rows.push(anaRow('Within 15 km, 48 h', Math.max(0, near).toLocaleString(), 'other detections'));
    notes.push(x.frp >= 50 ? 'Strong heat: near industry, often a fire after a strike.' : 'Modest heat: typical of field or forest fires.');
    rel = relHTML('high', 'NASA satellite: the heat is certain, the cause is not.');
  } else if (x.kind === 'ctry') {
    const c = x.code, hasDem = !!(DEM.d && DEM.d.data[c]), hasEcon = !!(ECON.d && ECON.s[c]), P = POL.d && POL.d.countries[c];
    const eco = [], dem = [];
    econAnalysis(c, rows, eco);
    if (hasDem) {
      const f = latestOf(series(c, 'tfr'));
      if (f) { const s = series(c, 'tfr'), below = Object.keys(s).map(Number).sort().find(y => s[y] < 2.1 && Object.keys(s).map(Number).filter(z => z > y).every(z => s[z] < 2.1));
        dem.push(f.v < 2.1 ? `${f.v.toFixed(1)} children per woman, below the 2.1 replacement level${below ? ' since ' + below : ''}.` : `${f.v.toFixed(1)} children per woman: births keep the population stable.`); }
      const na = latestOf(series(c, 'natr')), mi = latestOf(series(c, 'netmr'));
      if (na && mi) dem.push(na.v < 0 && mi.v > 0 ? (mi.v > -na.v ? 'More deaths than births: it grows only through migration.' : 'More deaths than births; migration only slows the decline.') : na.v < 0 ? 'Shrinking: more deaths than births, more leaving than arriving.' : mi.v > 0 ? 'Growing from both births and migration.' : 'More births than deaths, but more leave than arrive.');
    }
    rows.length = 0;
    notes.push(...(econOn() ? [...eco, ...dem] : [...dem, ...eco]));
    const why = [hasEcon ? `IMF WEO${ECON.d.weo ? ' ' + ECON.d.weo : ''}` : '', hasDem ? 'Eurostat / UN' : '', P ? 'Wikidata (6-hourly)' : ''].filter(Boolean).join(' · ');
    if (why) rel = relHTML(hasEcon ? 'good' : 'high', 'Official statistics: ' + why + '.');
  } else if (x.kind === 'asylum') {
    const all = ASY.all || [], tot = all.reduce((s, f) => s + (f.pop || 0), 0), avg = tot ? all.reduce((s, f) => s + (f.pop || 0) * f.wb, 0) / tot : null;
    if (avg != null) rows.push(anaRow('vs England & Wales', `${(x.wb - avg > 0 ? '+' : '') + (x.wb - avg).toFixed(1)} pts`, `national share ${avg.toFixed(1)}%`));
    const big = [...(x.parts || [])].filter(p => p[0] !== 'White British').sort((a, b) => b[2] - a[2])[0];
    if (big) rows.push(anaRow('Largest other group', `${big[0]}`, `${big[2].toFixed(1)}% of residents`));
    notes.push(x.wb < 50 ? 'White British residents are a minority in this council area.' : x.wb < avg ? 'More diverse than England and Wales as a whole.' : 'Less diverse than England and Wales as a whole.');
    rel = relHTML('high', 'Census 2021 (ONS): a full count, ethnicity self-reported.');
  } else if (x.kind === 'ref') {
    rel = x.src === 's2' ? relHTML('good', 'S2 Underground mapping: location good, status may be dated.') : relHTML('high', 'Official US datasets (EIA, HIFLD, DoD).');
  } else if (x.kind === 'unit') {
    rel = relHTML('good', 'Last seen here, from open sources: units move.');
  } else if (x.kind === 'zone') {
    if (ZFLAG.has(x.flag)) {
      rows.push(anaRow('Held since', '2014', 'before the full-scale invasion'), anaRow('Recognised by', 'Russia', 'and a few of its allies'));
      notes.push('Russia claims to have annexed it in September 2022; the UN General Assembly rejected the claim (resolution ES-11/4).');
      rel = relHTML('high', 'The 23 February 2022 line of contact, as mapped by DeepStateMap.');
    } else rel = relHTML('good', x.g === 'occ2014' ? 'Held since 2014: a settled line, not a moving front.' : 'Drawn from geolocated footage: lags reality by a few days.');
  }
  return anaBox(rows, notes.filter(Boolean), rel);
}

/* ---------- charts: gridlines, axis labels, last value and hover readouts ---------- */
const niceTicks = (lo, hi, n = 3) => { const span = hi - lo || 1, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0; const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10)); return out; };
const fmtTick = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(Math.abs(v) >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k' : Math.abs(v) < 10 && v % 1 ? v.toFixed(1) : String(Math.round(v * 10) / 10);
// line chart: y gridlines with labels, decade ticks on x, the latest value labelled, a crosshair readout on hover or tap
function lineChart(sets, opt = {}) {
  sets = sets.filter(s => Object.keys(s.s).length);
  const all = sets.flatMap(s => Object.entries(s.s).map(([y, v]) => [+y, v]));
  if (!all.length) return '<div class="nochart">No figures published</div>';
  const W = 360, T = opt.ref != null && opt.refLbl ? 24 : 10, H = 140 + T, L = 40, R = 52, B = 24, fmt = opt.fmt || fmtTick;
  let x0 = Math.min(...all.map(a => a[0])), x1 = Math.max(...all.map(a => a[0]));
  let lo = Math.min(...all.map(a => a[1]), opt.ref ?? Infinity, opt.zero ? 0 : Infinity), hi = Math.max(...all.map(a => a[1]), opt.ref ?? -Infinity, opt.zero ? 0 : -Infinity);
  if (opt.floor0 && lo > 0) lo = 0;
  if (x1 === x0) x1 = x0 + 1; if (hi === lo) { hi += 1; lo -= 1; }
  const tk = niceTicks(lo, hi, 3), st = tk[1] - tk[0] || 1; lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]); if (hi - tk[tk.length - 1] > 0) hi = tk[tk.length - 1] + st * Math.ceil((hi - tk[tk.length - 1]) / st - 1e-9);
  if (lo < tk[0]) lo = tk[0] - st * Math.ceil((tk[0] - lo) / st - 1e-9);
  const ticks = niceTicks(lo, hi, Math.round((hi - lo) / st)).filter(v => v >= lo - 1e-9 && v <= hi + 1e-9);
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const span = x1 - x0, xs = span > 30 ? 10 : span > 14 ? 5 : span > 6 ? 2 : 1, xt = [];
  for (let y = Math.ceil(x0 / xs) * xs; y <= x1; y += xs) xt.push(y);
  const xl = [...new Set([x0, ...xt.filter(y => X(y) - X(x0) > 50 && X(x1) - X(y) > 50), x1])];
  let g = ticks.map(v => `<line class="gl${Math.abs(v) < 1e-9 && opt.zero ? ' z' : ''}" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="yl" x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}">${fmtTick(v)}</text>`).join('');
  g += xl.map(y => `<text class="xl" x="${X(y).toFixed(1)}" y="${H - 6}" text-anchor="${y === x0 ? 'start' : y === x1 ? 'end' : 'middle'}">${y}</text>`).join('');
  if (opt.proj != null && opt.proj > x0 && opt.proj <= x1) { const px = X(opt.proj - .5); g += `<rect class="pjz" x="${px.toFixed(1)}" y="${T}" width="${(W - R - px).toFixed(1)}" height="${H - T - B}"/>`; }
  if (opt.ref != null) g += `<line class="ref" x1="${L}" x2="${W - R}" y1="${Y(opt.ref).toFixed(1)}" y2="${Y(opt.ref).toFixed(1)}"/>${opt.refLbl ? `<line class="ref" x1="${L}" x2="${L + 18}" y1="${T - 12}" y2="${T - 12}"/><text class="refl" x="${L + 24}" y="${T - 8}">${esc(opt.refLbl)}</text>` : ''}`;
  const pts = s => Object.entries(s.s).map(([y, v]) => [X(+y), Y(v)]);
  if (sets.length === 1) { const p = pts(sets[0]); g += `<path class="ar" style="fill:${sets[0].c}" d="M${p[0][0].toFixed(1)},${Y(Math.max(lo, Math.min(hi, opt.zero ? 0 : lo))).toFixed(1)}${p.map(q => `L${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('')}L${p[p.length - 1][0].toFixed(1)},${Y(Math.max(lo, Math.min(hi, opt.zero ? 0 : lo))).toFixed(1)}Z"/>`; }
  g += sets.map(s => `<polyline class="ln" style="stroke:${s.c}" points="${pts(s).map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/>`).join('');
  // latest value per series, labels nudged apart so they never overlap
  const ends = sets.map(s => { const k = Object.keys(s.s), y = +k[k.length - 1]; return {c: s.c, x: X(y), y: Y(s.s[y]), v: s.s[y]}; }).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].y, (ends[i - 1].ly ?? ends[i - 1].y) + 14); if (ends[0]) ends[0].ly = ends[0].y;
  g += ends.map(e => `<circle class="end" cx="${e.x.toFixed(1)}" cy="${e.y.toFixed(1)}" r="3.5" style="fill:${e.c}"/><text class="vl" x="${(W - R + 6).toFixed(1)}" y="${(Math.min(H - B, e.ly) + 4).toFixed(1)}">${esc(fmt(e.v))}</text>`).join('');
  // hover / tap columns
  const years = [...new Set(all.map(a => a[0]))].sort((a, b) => a - b), cw = (W - L - R) / Math.max(1, years.length - 1);
  const read = y => `<b>${y}</b> ` + sets.filter(s => s.s[y] != null).map(s => `<i style="background:${s.c}"></i>${s.n ? esc(s.n) + ' ' : ''}${esc(fmt(s.s[y]))}`).join(' ');
  g += years.map(y => `<g class="hx" data-r="${esc(read(y))}"><rect x="${(X(y) - cw / 2).toFixed(1)}" y="${T}" width="${cw.toFixed(1)}" height="${H - T - B}"/><line x1="${X(y).toFixed(1)}" x2="${X(y).toFixed(1)}" y1="${T}" y2="${H - B}"/>${sets.filter(s => s.s[y] != null).map(s => `<circle cx="${X(y).toFixed(1)}" cy="${Y(s.s[y]).toFixed(1)}" r="3.5" style="fill:${s.c}"/>`).join('')}</g>`).join('');
  const d = read(opt.at != null && years.includes(opt.at) ? opt.at : years[years.length - 1]);
  return `<div class="chart"><svg class="lc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || 'Line chart')}">${g}</svg><div class="lcr" data-d="${esc(d)}">${d}</div></div>`;
}
// bar chart: one bar per year, an optional stacked share at the base, gridlines and a readout on hover or tap
function barChart(s, s2, opt = {}) {
  const e = Object.entries(s).map(([y, v]) => [+y, v]); if (!e.length) return '<div class="nochart">No figures published</div>';
  const W = 360, H = 150, L = 40, R = 8, T = 10, B = 24, mx = Math.max(...e.map(a => a[1])) || 1;
  const tk = niceTicks(0, mx, 3), top = tk[tk.length - 1] < mx ? tk[tk.length - 1] + (tk[1] - tk[0]) : tk[tk.length - 1], ticks = niceTicks(0, top, Math.round(top / (tk[1] - tk[0])));
  const Y = v => T + (1 - v / top) * (H - T - B), slot = (W - L - R) / e.length, bw = Math.max(3, Math.min(22, slot - 2)), every = Math.ceil(e.length / 7);
  const f = v => Math.round(v).toLocaleString();
  let g = ticks.map(v => `<line class="gl" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="yl" x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}">${fmtTick(v)}</text>`).join('');
  const rr = (x, y, w, h, r) => { r = Math.min(r, h, w / 2); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };
  g += e.map(([y, v], i) => {
    const x = L + i * slot + (slot - bw) / 2, h = Y(0) - Y(v), part = s2 && s2[y] != null ? Y(0) - Y(s2[y]) : 0, last = i === e.length - 1;
    const r = `<b>${y}</b> <i style="background:${opt.c || '#8b93a1'}"></i>${opt.n || 'Total'} ${f(v)}${s2 && s2[y] != null ? ` <i style="background:${opt.c2 || '#a978e0'}"></i>${opt.n2 || 'Share'} ${f(s2[y])} (${Math.round(s2[y] / v * 100)}%)` : ''}`;
    return `<g class="hb${last ? ' on' : ''}" data-r="${esc(r)}"><rect class="hit" x="${(L + i * slot).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H - T - B}"/><path class="b" style="fill:${opt.c || '#8b93a1'}" d="${rr(+x.toFixed(1), +Y(v).toFixed(1), +bw.toFixed(1), +h.toFixed(1), 3)}"/>${part > 1 ? `<path class="b2" style="fill:${opt.c2 || '#a978e0'}" d="${rr(+x.toFixed(1), +(Y(0) - part).toFixed(1), +bw.toFixed(1), +part.toFixed(1), part < h - 2 ? 0 : 3)}"/>${part < h - 2 ? `<line class="gap" x1="${x.toFixed(1)}" x2="${(x + bw).toFixed(1)}" y1="${(Y(0) - part).toFixed(1)}" y2="${(Y(0) - part).toFixed(1)}"/>` : ''}` : ''}${(i % every === 0 && (e.length - 1 - i) * slot >= 40) || last ? `<text class="xl" x="${Math.min(x + bw / 2, W - 1).toFixed(1)}" y="${H - 6}" text-anchor="${x + bw / 2 > W - 16 ? 'end' : 'middle'}">${y}</text>` : ''}</g>`;
  }).join('');
  const lr = e[e.length - 1], d = `<b>${lr[0]}</b> <i style="background:${opt.c || '#8b93a1'}"></i>${opt.n || 'Total'} ${f(lr[1])}${s2 && s2[lr[0]] != null ? ` <i style="background:${opt.c2 || '#a978e0'}"></i>${opt.n2 || 'Share'} ${f(s2[lr[0]])} (${Math.round(s2[lr[0]] / lr[1] * 100)}%)` : ''}`;
  return `<div class="chart"><svg class="lc bcx" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || 'Bar chart')}">${g}</svg><div class="lcr" data-d="${esc(d)}">${d}</div></div>`;
}
const latestOf = s => { const k = Object.keys(s); return k.length ? {y: k[k.length - 1], v: s[k[k.length - 1]]} : null; };
function chartCard(title, key, c, body, fmt) {
  const l = latestOf(series(c, key)); const src = SRCN[srcOf(c, key)];
  return `<div class="dsec">${esc(title)}${l ? `<span class="dval">${fmt ? fmt(l.v) : l.v} <small>${l.y}</small></span>` : ''}</div>${body}${src ? `<div class="srcl">${esc(src)}</div>` : ''}`;
}
const SHORT = t => (t || '').replace(/^Prime Minister$/, 'PM').replace(/^President of the Government$/, 'PM').replace(/^Chancellor$/, 'Chancellor').replace(/^Federal Chancellor$/, 'Chancellor');
function personCard(p) {
  if (!p) return '';
  return `<div class="pp${p.power ? ' power' : ''}"><div class="pt"><span>${esc(p.title || '')}${p.acting ? ' · acting' : ''}</span>${p.power ? '<em>runs the country</em>' : ''}</div><b>${esc(p.name)}</b><small><i class="swi" style="background:${p.color || '#7d8590'}"></i>${esc(p.party || 'No party')}</small></div>`;
}
function tiesHTML(people) {
  const rows = [];
  for (const p of people) {
    if (!p || !p.ties || !p.ties.length) continue;
    const by = {};
    for (const t of p.ties) {
      let org = t.org, yr = t.y;
      const m = org.match(/^(?:(\d{4}) )?(.*?)(?: (\d{4}))?$/);
      if (/World Economic Forum Annual Meeting/i.test(org)) { yr = (org.match(/\d{4}/) || [yr])[0]; org = 'World Economic Forum annual meeting (Davos)'; }
      else if (/Bilderberg/i.test(org)) { yr = (org.match(/\d{4}/) || [yr])[0]; org = 'Bilderberg Meeting'; }
      const key = t.k + '|' + org; (by[key] = by[key] || {k: t.k, org, y: []}); if (yr) by[key].y.push(yr);
    }
    const order = {'worked for': 0, 'member of': 1, position: 2, named: 3, attended: 4};
    const items = Object.values(by).sort((a, b) => order[a.k] - order[b.k]);
    rows.push(`<div class="tie"><b>${esc(p.name)}</b>${items.map(t => `<div><span class="tk2">${esc(t.k)}</span>${esc(t.org)}${t.y.length ? ` <small>${[...new Set(t.y)].sort().join(', ')}</small>` : ''}</div>`).join('')}</div>`);
  }
  return rows.length ? `<div class="dsec">Documented ties</div>${rows.join('')}<p class="srcnote">From Wikidata's sourced career records: jobs, memberships and attendance involving the World Economic Forum, Open Society, BlackRock, Vanguard, Bilderberg, the Trilateral Commission and similar bodies. Attending Davos is routine for heads of government; a job or membership is a closer tie. Nothing listed means nothing recorded, not proof of none.</p>` : '';
}
function ctryDetail(x) {
  setTimeout(demLegend, 0);
  const c = x.code, P = POL.d && POL.d.countries[c], hasDem = !!(DEM.d && DEM.d.data[c]), tfr = hasDem ? series(c, 'tfr') : {};
  const hos = P && P.hosP, hog = P && P.hogP, boss = P ? (P.exec === 'hos' ? hos : hog) : null;
  const hero = `<div class="dhero stat"><div class="dctry">${/^[A-Z]{2}$/.test(c) ? `<img class="dflag" src="flags/${c.toLowerCase()}.svg" alt="" decoding="sync" data-hide-on-error>` : ''}<div class="dmon">${esc(x.n)}</div></div>${boss ? `<div class="dwk">${esc(SHORT(boss.title))} ${esc(boss.name)}${boss.party ? ' · ' + esc(boss.party) : ''}${boss.acting ? ' · acting' : ''}</div>` : P ? `<div class="dwk">${esc(P.hog || '')}${P.party ? ' · ' + esc(P.party) : ''}</div>` : ''}</div>`;
  const parl = P && P.parl;
  const pol = P ? `<div class="dsec">Who governs</div>
    ${hos ? `<div class="people">${personCard(hos)}${hog && hog !== hos && hog.name !== hos.name ? personCard(hog) : ''}</div>` : `<div class="kv"><div><span>Head of government</span><b>${esc(P.hog || '—')}</b></div><div><span>Party</span><b><i class="swi" style="background:${polColour(P)}"></i>${esc(P.party || 'Not listed')}</b></div></div>`}
    ${P.note ? `<div class="pnote"><b>Transition</b>${esc(P.note.text)} <a href="${escU(P.note.src)}" target="_blank" rel="noopener">Source</a></div>` : ''}
    ${parl ? `<div class="dsec">Parliament</div><div class="parl"><div><span>Governing</span><p>${parl.gov.map(g => `<i class="pc gov">${esc(g)}</i>`).join('') || '—'}</p></div>${parl.opp.length ? `<div><span>Opposition</span><p>${parl.opp.map(g => `<i class="pc">${esc(g)}</i>`).join('')}</p></div>` : ''}${parl.election ? `<div><span>Last election</span><p>${esc(parl.election)}</p></div>` : ''}</div>` : ''}
    ${P.federal ? `<p class="ddesc">${P.federal.lines.map(esc).join('<br>')}<br><small>As of ${esc(P.federal.as_of)}</small></p>` : ''}
    ${P.euro && P.euro.length ? `<div class="kv"><div><span>European party</span><b>${P.euro.map(a => esc(POL.d.euro[a] || a)).join(', ')}</b></div></div>` : ''}
    ${P.orgs && P.orgs.length ? `<div class="dlinks">${P.orgs.map(o => `<span class="chip">${esc(o)}</span>`).join('')}</div>` : ''}
    ${tiesHTML([hos, hog && hog.name !== (hos && hos.name) ? hog : null])}` : '';
  const imm = series(c, 'imm'), immNeu = series(c, 'imm_neu'), mbS = series(c, 'mb');
  const hasNeu = Object.keys(series(c, 'mbneu')).length;
  const charts = !hasDem ? '' : chartCard('Fertility rate', 'tfr', c, lineChart([{s: tfr, c: '#d18820', n: 'Fertility'}], {ref: 2.1, refLbl: 'replacement level 2.1', fmt: v => v.toFixed(2), aria: 'Fertility rate by year'}), v => v.toFixed(2))
    + chartCard('Immigrant background (% aged 15–74)', 'mb', c, Object.keys(mbS).length ? lineChart([{s: mbS, c: '#dfe3ea', n: 'Total'}, {s: series(c, 'mb1'), c: '#2a9fb0', n: '1st gen'}, {s: series(c, 'mb2'), c: '#d18820', n: '2nd gen'}].concat(hasNeu ? [{s: series(c, 'mbneu'), c: '#a978e0', n: 'Non-EU'}] : []), {floor0: true, fmt: v => v.toFixed(1) + '%', aria: 'Share of residents with an immigrant background'})
        + `<div class="lk"><span><i style="background:#dfe3ea"></i>Total</span><span><i style="background:#2a9fb0"></i>Born abroad (1st generation)</span><span><i style="background:#d18820"></i>Born here to immigrant parents (2nd)</span>${hasNeu ? '<span><i style="background:#a978e0"></i>Non-EU background</span>' : ''}</div>`
        + (latestOf(series(c, 'mb2b')) ? `<div class="srcl">Of the 2nd generation: both parents born abroad ${latestOf(series(c, 'mb2b')).v.toFixed(1)}% · one parent ${(latestOf(series(c, 'mb2')).v - latestOf(series(c, 'mb2b')).v).toFixed(1)}%</div>` : '')
      : '<div class="nochart">Not covered by the EU Labour Force Survey (the UK, US, Canada and most non-EU countries).</div>', v => v.toFixed(1) + '%')
    + (Object.keys(imm).length ? chartCard('Immigrants per year', 'imm', c, barChart(imm, Object.keys(immNeu).length ? immNeu : null, {c: '#7d8594', n: 'All', c2: '#a978e0', n2: 'Non-EU citizens', aria: 'Immigrants arriving per year'}) + (Object.keys(immNeu).length ? '<div class="lk"><span><i style="background:#7d8594"></i>All arrivals</span><span><i style="background:#a978e0"></i>Citizens of non-EU countries</span></div>' : ''), v => Math.round(v).toLocaleString()) : '')
    + chartCard('Births minus deaths vs net migration (per 1,000)', 'natr', c, lineChart([{s: series(c, 'natr'), c: '#38a872', n: 'Natural'}, {s: series(c, 'netmr'), c: '#3d8bd6', n: 'Migration'}], {zero: true, fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), aria: 'Natural change and net migration per 1,000 residents'}) + '<div class="lk"><span><i style="background:#38a872"></i>Births minus deaths</span><span><i style="background:#3d8bd6"></i>Net migration</span></div>', v => (v > 0 ? '+' : '') + v.toFixed(1))
    + (Object.keys(series(c, 'old')).length ? chartCard('Aged 65 and over (%)', 'old', c, lineChart([{s: series(c, 'old'), c: '#3d8bd6', n: '65+'}], {fmt: v => v.toFixed(1) + '%', aria: 'Share of residents aged 65 and over'}), v => v.toFixed(1) + '%') : '');
  const eco = econHTML(c), eo = ECON.d && ECON.d.countries[c];
  return {tag: 'Country', hero, bars: (econOn() ? eco + pol : pol + eco) + charts ,
    chips: `${eo && eo.a3 ? `<a class="chip" href="https://www.imf.org/external/datamapper/profile/${encodeURIComponent(eo.a3)}" target="_blank" rel="noopener">IMF country data</a>` : ''}${c === 'US' ? '<a class="chip" href="https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/" target="_blank" rel="noopener">US Treasury</a>' : ''}${hasDem ? '<a class="chip" href="https://ec.europa.eu/eurostat/databrowser/view/demo_find/default/table" target="_blank" rel="noopener">Eurostat</a>' : ''}${boss && boss.wiki ? `<a class="chip" href="${escU(boss.wiki)}" target="_blank" rel="noopener">${esc(boss.name)} on Wikipedia</a>` : ''}`};
}
const fmtLong = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : '';
function geoDetail(x) {
  if (x.kind === 'ctry') return ctryDetail(x);
  if (x.kind === 'fed') return ctryDetail({...x, n: x.n, code: x.code});
  if (x.kind === 'region') return {tag: x.code.startsWith('US') ? 'US state' : 'Province / territory',
    hero: `<div class="dhero stat"><div class="dmon">${esc(x.n)}</div></div>`,
    bars: x.hog ? `<div class="kv"><div><span>${x.code.startsWith('US') ? 'Governor' : 'Premier'}</span><b>${esc(x.hog)}</b></div><div><span>Party</span><b><i class="swi" style="background:${x.color || '#7d8590'}"></i>${esc(x.party || 'Not listed')}</b></div>${x.since ? `<div><span>In office since</span><b>${esc(fmtLong(x.since))}</b></div>` : ''}</div>`
      : '<p class="ddesc">Wikidata does not list a current head of government here yet.</p>', chips: ''};
  if (x.kind === 'quake') return {tag: 'Earthquake', hero: `<div class="dhero"><div class="dday" style="font-size:38px">M${x.m.toFixed(1)}</div><div><div class="dmon">${esc(x.p)}</div><div class="dwk">${new Date(x.at).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})} · ${ago(x.at)} · ${x.dep} km deep</div></div></div>`,
    bars: `${x.tsu ? '<p class="ddesc">USGS flags possible tsunami relevance; check official warning centres.</p>' : ''}<a class="cta" href="${escU(x.u)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>USGS event page</b><small>earthquake.usgs.gov</small></span>${ARROW}</a>`, chips: ''};
  if (x.kind === 'bwt') return {tag: 'Border crossing', hero: `<div class="dhero"><div class="dday" style="font-size:36px;color:rgb(${waitCol(x.car).join(',')})">${x.car != null ? x.car + "'" : '–'}</div><div><div class="dmon">${esc(x.n)}</div><div class="dwk">Into the US · ${esc(x.upd || '')} · ${esc(x.hours || '')}</div></div></div>`,
    bars: `<div class="wxgrid"><div><span>Cars</span><b>${x.car != null ? x.car + ' min' : '—'}</b><small>${esc(x.carSt || '')}</small></div><div><span>NEXUS</span><b>${x.nexus != null ? x.nexus + ' min' : '—'}</b><small>&nbsp;</small></div><div><span>Trucks</span><b>${x.truck != null ? x.truck + ' min' : '—'}</b><small>&nbsp;</small></div></div><p class="ddesc">US Customs and Border Protection wait times for traffic entering the US. Port status: ${esc(x.status || '—')}.</p>`,
    chips: '<a class="chip" href="https://bwt.cbp.gov/" target="_blank" rel="noopener">CBP wait times</a><a class="chip" href="https://www.cbsa-asfc.gc.ca/bwt-taf/menu-eng.html" target="_blank" rel="noopener">CBSA (into Canada)</a>'};
  if (x.kind === 'brief') { const s = BRIEF_SRC[x.src_]; return {tag: s.lbl, hero: x.at ? `<div class="dhero"><div class="dday">${new Date(x.at).getDate()}</div><div><div class="dmon">${new Date(x.at).toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${x.src_ === 'fr' ? 'Signed' : 'Published'} · ${ago(x.at)}</div></div></div>` : '',
    title: x.t, body: x.d || '', bars: `<a class="cta" href="${escU(x.u)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>Read the full text</b><small>${esc(domain(x.u))}</small></span>${ARROW}</a>`, chips: ''}; }
  return null;
}

/* ---------- Top of the day, Command view, While you were away ---------- */
const THEATRE_OF = {event: 'ua', inc: 'world', wire: 'world', wirerep: 'world', news: 'world', brief: 'world', quake: 'world', bwt: 'world', region: 'world', fed: 'world', ctry: 'world', cuba: 'cuba', custrike: 'cuba', cusite: 'cuba', cufaa: 'cuba', cupin: 'cuba'};
const KEYW = /captur|liberat|advanc|entered|encircl|killed|dead|casualt|ballistic|missile|kinzhal|iskander|kalibr|energy|power plant|substation|refinery|oil depot|kyiv|kharkiv|odesa|zaporizh|dnipro|pokrovsk|kostiantyniv|kramatorsk|sloviansk/i;
function topItems(sinceMs, limit = 8) {
  const now = Date.now(), since = sinceMs || now - 1.5 * 864e5, out = [], t = dayNum(todayISO), sinceDay = dayNum(new Date(since).toISOString().slice(0, 10));
  const push = (x, score, at, label, col) => out.push({x, score, at, label, col, k: normT(x.t || x.n)});
  // Ukraine: reports dated on or after the start day (the source map gives dates, not times)
  const ua = events.filter(e => e.dn != null && e.dn >= Math.min(sinceDay, t - (sinceMs ? 0 : 1)));
  for (const e of ua) push(e, (e.cat === 'ground' ? 5 : e.cat === 'strike' ? 3 : 1.5) - (e.src === 'uacm' ? 1 : 0) + (KEYW.test(e.n) ? 2.5 : 0) + (e.dn === t ? 1 : 0), new Date(e.date + 'T12:00:00').getTime(), e.cat === 'strike' ? 'Strike' : e.cat === 'ground' ? 'Ground' : 'Ukraine', REP[e.cat].c);
  for (const a of INC.items || []) { const at = a.at ? new Date(a.at).getTime() : 0; if (at >= since) push(a, (a.r === 'ir' ? {loss: 7, ship: 6.5, missile: 6, us: 4, drone: 3.5, naval: 4.5}[a.c] || 2.5 : 3.5) + Math.min(4, Math.sqrt(a.k || 0)), at, a.r === 'ir' ? 'Iran & Gulf' : REGION[a.r], incT(a).hex); }
  for (const r of WIRE.reports || []) { const at = new Date(r.at).getTime(); if (at >= since) push(r, 6 + (/flash|immediate|priority/i.test(r.prio) ? 3 : 0), at, 'S2 Wire · ' + (r.prio || 'report').toLowerCase(), '#e9c46f'); }
  for (const n of topNews(NEWS.items || [])) { const at = new Date(n.at || n.seen).getTime(); if (at >= since) push(n, 4.5 + (n.img ? .3 : 0), at, 'News', NEWS_HEX); }
  for (const b of NA.brief || []) { const at = b.at ? new Date(b.at).getTime() : 0; if (at >= since) push(b, b.eo ? 5.5 : 3, at, BRIEF_SRC[b.src_].lbl, BRIEF_SRC[b.src_].c); }
  for (const c of CUBA.items || []) { const at = new Date(c.when).getTime(); if (at >= since && c.rel === 'confirmed') push(c, {strike: 9, mil: 5.5, air: 5}[c.c] || 4.5, at, 'Cuba', '#ff7a6b'); }
  const seen = new Set(), top = out.filter(o => o.k && !seen.has(o.k) && seen.add(o.k)).sort((a, b) => b.score - a.score || b.at - a.at);
  const told = top.filter(o => ['news', 'cuba'].includes(o.x.kind)), drop = new Set(SameStory.group(told.map(o => ({t: o.x.t, d: o.x.d, url: o.x.url || o.x.u, at: o.at, rank: o.score}))).flatMap(g => g.slice(1).map(i => told[i])));
  return top.filter(o => !drop.has(o)).slice(0, limit);
}
function openItem(id) {
  const x = byId.get(id); if (!x) return;
  const th = x.kind === 'inc' && x.r === 'ir' ? 'iran' : THEATRE_OF[x.kind]; if (warsOn() && th === 'world') setLens('events'); if (th && th !== S.theatre) setTheatre(th, false);
  if (th === 'world') setPane(x.kind === 'ctry' ? 'countries' : 'feed');
  if (x.kind === 'ctry' && !ctryObj(x.code)) return;
  setTimeout(() => select(id, true), 60);
}
const itemTitle = x => x.kind === 'quake' ? `M${x.m.toFixed(1)} earthquake · ${x.p}` : x.kind === 'inc' ? x.n : x.kind === 'wire' ? `${x.place}: ${wireSnip(x.text, 90)}` : x.kind === 'wirerep' ? (x.blufS || x.bluf) : (x.t || x.n);
const itemRow = o => `<button class="ti" data-open="${o.x.id}"><i style="background:${o.col}"></i><span><b>${esc(itemTitle(o.x))}</b><small>${esc(o.label)} · ${o.x.kind === 'event' || o.x.kind === 'inc' || (o.x.kind === 'cuba' && !o.x.at) ? (o.x.dn === dayNum(todayISO) ? 'today' : o.x.dn === dayNum(todayISO) - 1 ? 'yesterday' : fmtDate(o.x.date)) : ago(new Date(o.at).toISOString())}</small></span></button>`;
/* chart readouts: hover a year (or tap it on a phone) to read every series for that year */
const chartRead = e => { const c = e.target.closest && e.target.closest('.chart'); if (!c) return; const h = e.target.closest('.hx,.hb'); if (!h) return; c.querySelectorAll('.hx.on,.hb.on').forEach(n => n.classList.remove('on')); h.classList.add('on'); c.querySelector('.lcr').innerHTML = h.dataset.r; };
$('#dBody').addEventListener('pointerover', chartRead);
$('#dBody').addEventListener('pointerdown', chartRead);
// a finger dragged sideways across a bar chart scrubs through the years (long histories have thin bars)
$('#dBody').addEventListener('pointermove', e => { if (e.pointerType !== 'touch' || !e.target.closest || !e.target.closest('.bcx')) return; const h = document.elementFromPoint(e.clientX, e.clientY); if (h && h.closest('.hb')) chartRead({target: h}); });
$('#dBody').addEventListener('pointerout', e => { if (e.pointerType === 'touch') return; const c = e.target.closest && e.target.closest('.chart'); if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return; c.querySelectorAll('.hx.on,.hb.on').forEach(n => n.classList.remove('on')); const l = c.querySelector('.hb:last-of-type'); if (l) l.classList.add('on'); const r = c.querySelector('.lcr'); r.innerHTML = r.dataset.d; });
document.addEventListener('click', e => { const w = e.target.closest('.wirecard[data-id]'); if (w) { select(+w.dataset.id, true); if (w.closest('#away')) awayClose(); return; } });
document.addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) { if (b.closest('#away')) awayClose(); openItem(+b.dataset.open); } });

/* background loading, and every source read again when it has something new (the always-on screen never goes stale) */
function loadAllSources() { loadCuba(); loadInc(); loadWire(); loadNews(); loadNA(); loadDem(); }
const again = {
  cuba: () => { cubaP = null; loadCuba(); }, inc: () => { incP = null; loadInc(); }, wire: () => { wireP = null; loadWire(); }, news: () => { newsP = null; loadNews(); }, na: () => { naP = null; loadNA(); },
  fires: () => loadData('fires.js').then(() => { LIVE.fires = (window.GEO_FIRES || {}).pts || LIVE.fires; if (ready) M.draw(); kpiSoon(); }).catch(() => {}),
  articles: () => newsTab().load(true), econ: () => { econP = null; loadEcon(); }, dem: () => { demP = null; loadDem(); }, notes: () => loadNotes(), wars: () => WARS.load(true)
};
function refreshSources() { FRESH.full = Date.now(); for (const k of ['cuba', 'inc', 'wire', 'news', 'na']) again[k](); if (S.theatre === 'news' || wall()) again.articles(); if (S.layers.fires) again.fires(); if (S.layers.nota) again.notes(); }
// Command view waits for the camera to stand still before anything heavy is read
const whenStill = f => CMDV.busy() ? setTimeout(() => whenStill(f), 1000) : f();
// which file feeds what: a file this page has loaded is loaded again once status.json shows another version of it
const FEEDS = {'cuba.js': 'cuba', 'cuba-ref.json': 'cuba', 'cuba-pins.json': 'cuba', 's2.js': 'inc', 'wire.js': 'wire', 'news.js': 'news', 'na.js': 'na', 'politics.js': 'na', 'fires.js': 'fires', 'articles.json': 'articles', 'econ.js': 'econ', 'trust.js': 'econ', 'demog.js': 'dem', 'airspace.json': 'notes', 'wars.json': 'wars'};
function takeFresh() {
  if (!FRESH.ok) { if (Date.now() - FRESH.full > 10 * 6e4) { FRESH.v = {}; refreshSources(); } }   // no status file to go by: read everything every ten minutes, as before
  else {
    const due = Object.keys(FEEDS).filter(f => f in FRESH.got && FRESH.v[f] && FRESH.got[f] !== FRESH.v[f]);
    if (due.includes('cuba-ref.json')) CUBA.sites = null;
    for (const k of new Set(due.map(f => FEEDS[f]))) again[k]();
    if (FRESH.v['data.js'] && FRESH.v['data.js'] !== D.meta.built) loadFront();
  }
  syncText();
}
// looked at every two minutes, and at once when the app comes back to the front (a phone unlocked in the morning) or back online
async function freshTick() {
  if (!ready || document.hidden || Date.now() - FRESH.read < 15e3) return;
  await (FRESH.p = freshRead()); whenStill(takeFresh);
}
setInterval(freshTick, 2 * 6e4); for (const e of ['pageshow', 'online', 'focus']) addEventListener(e, freshTick); document.addEventListener('visibilitychange', freshTick);
// the Ukraine map: swapped in only when it is another copy than the one on screen
async function loadFront() {
  const was = [D, events, units, places, lines, zones];
  try {
    await loadData('data.js');
    const N = window.GEO_DATA; if (!N || !N.meta || N === D || N.meta.built === D.meta.built || !(N.events || []).length) { window.GEO_DATA = D; syncText(); return; }
    if (Object.keys(N.meta.icons || {}).some(k => !ICONS[k])) { await loadData('icons.js'); Object.assign(ICONS, window.GEO_ICONS || {}); }
    for (const x of [...events, ...units, ...places, ...zones]) byId.delete(x.id);
    D = N; events = readEvents(); readFront(); for (const e of ARCH) events.push(e);
    for (const x of [...events, ...units, ...places, ...zones]) byId.set(x.id, x);
    renderLayers(); refresh(); kpiSoon();
  } catch (_) { [D, events, units, places, lines, zones] = was; window.GEO_DATA = D; for (const x of [...events, ...units, ...places, ...zones]) byId.set(x.id, x); }   // a half-written file: keep what was there
  syncText();
}
setInterval(syncText, 6e4);
// a screen left on overnight: "today" and "yesterday" move on at midnight, and so do the sources that change daily
function dayTurn() { const d = isoNow(); if (d === todayISO) return; todayISO = d; $('#dFrom').max = $('#dTo').max = d; refreshSources(); if (ECON.d) { econP = null; loadEcon(); } POWER.reload(); refresh(); }
setInterval(dayTurn, 3e4); document.addEventListener('visibilitychange', () => { if (!document.hidden) dayTurn(); });

/* ---------- Command view's briefing: what happened where in the last day (briefing.js holds the rules for places) ---------- */
// the source map also logs old clips, troop films and guesses: those are not news of the day
const UA_SKIP = /archive|footage|patrol|\?|posting date|publish|likely|visits|filmed|selection of|summer|\d(?:st|nd|rd|th)\b.*20\d\d|20(?:1\d|2[0-5])|-?\d{2}\.\d{4,}/i;
const inRing = (r, x, y) => { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on; return on; };
const landAt = (lat, lng) => { const p = (GEO.cp || []).find(p => inRing(p.rings[0], lng, lat) && !p.rings.slice(1).some(r => inRing(r, lng, lat))); return p ? ctryName(p.code) : ''; };
function reelStops(max = 12) {
  const now = Date.now(), T = dayNum(todayISO); let stops = [];
  // a quiet day is filled up with the newest from the days before, each with its own date
  for (const days of [1, 2, 4, 7]) {
    const since = now - days * DAY, L = [], add = (x, at, score, w, o) => { if (w && !/\bvideo\b|cctv|^watch\b|^live\b|in pictures/i.test(x.t || '') && at >= since && at <= now + 36e5) L.push({x, at, score: score - (now - at) / DAY * 2.5, w, t: x.t, d: x.d || '', url: [x.url || x.u || ''].flat()[0] || '', ...o}); };
    for (const n of NEWS.items || []) { const at = +new Date(n.at || n.seen); if (at >= since) add(n, at, (n.loc ? 6 : 3) + (n.top ? 2 : 0) + Math.min(2, n.o.length * .5) + (n.lv > 1 ? 1 : 0), Briefing.where(n), {src: n.o.slice(0, 3).join(', ') || domain(n.url)}); }
    for (const c of CUBA.items || []) if (c.p && c.c === 'strike') add(c, +new Date(c.when), 6.5, {name: c.p[0], lat: c.p[1], lng: c.p[2], exact: true, kind: 'pin', iso: 'CU'}, {src: c.src});
    for (const w of WIRE.items || []) if (w.placed) add(w, +new Date(w.at), 5, {name: w.place, lat: w.lat, lng: w.lng, exact: true, kind: 'pin'}, {t: wireSnip(w.text, 110), d: w.text.length > 110 ? w.text : '', src: 'S2 Underground'});
    for (const a of INC.items || []) if (a.dn != null && a.dn > T - days - 1 && Number.isFinite(a.lat)) add(a, Math.max(since, +new Date(a.at)), 2.5 + Math.min(3, Math.sqrt(a.k || 0)), {name: landAt(a.lat, a.lng) || REGION[a.r] || 'At sea', lat: a.lat, lng: a.lng, exact: true, kind: 'pin'}, {t: a.n, d: a.o || '', src: a.by || 'S2 Underground', day: 1});
    for (const e of events) if (e.dn != null && e.dn >= T - days && e.dn <= T && !e.arch && !UA_SKIP.test(e.n) && e.n.length > 24) { const m = e.n.match(/\b(?:in|near|on|of|at|around|captured)\s+((?:\p{Lu}[\p{L}'’-]+)(?:\s\p{Lu}[\p{L}'’-]+)?)(?!.*\b(?:in|near)\s+\p{Lu})/u);
      add(e, Math.max(since, +new Date(e.date + 'T12:00:00')), (e.cat === 'ground' ? 4 : e.cat === 'strike' ? 3 : 1.5) + (KEYW.test(e.n) ? 1.5 : 0), {name: m ? m[1] : 'Ukraine front', lat: e.lat, lng: e.lng, exact: true, kind: 'pin'}, {t: wireSnip(e.n, 130), d: e.d || '', src: e.l[0] ? SRC_NAME[domain(e.l[0])] || domain(e.l[0]) : 'Ukraine map', day: 1}); }
    L.sort((a, b) => b.score - a.score);
    // one story once: the strongest report tells it, at the exact spot if any of them has one
    const one = SameStory.group(L.map(o => ({t: o.t, d: o.d, url: o.url, at: o.at, rank: o.score}))).map(g => { const G = g.map(i => L[i]), at = G.find(o => o.w.exact); return at && !G[0].w.exact ? {...G[0], w: at.w, x: at.x} : G[0]; });
    let ua = 0; stops = Briefing.route(one.sort((a, b) => b.score - a.score).filter(o => o.x.kind !== 'event' || ++ua <= 3), max); if (stops.length >= 8) break;
  }
  // a country is marked at its middle, never at its capital
  for (const {w} of stops) if (w.kind === 'country' && GEO.centre && GEO.centre[w.iso]) [w.lng, w.lat] = GEO.centre[w.iso];
  return stops.map(o => { const land = o.w.iso ? ctryName(o.w.iso) : landAt(o.w.lat, o.w.lng), when = whenTxt(o.day ? o.x.date : new Date(o.at).toISOString());
    return {id: o.x.id, x: o.x, w: o.w, t: wireSnip(o.t, 130).replace(/^\p{Ll}/u, c => c.toUpperCase()), d: Briefing.brief(o.d), meta: relTag(o.x), src: o.src, when, at: o.at, sub: [land && land !== o.w.name ? land : '', when].filter(Boolean).join(', '), also: o.also.length ? wireSnip(o.also[0].t, 110) : '', n: 1 + o.also.length}; });
}
// each kind of report keeps the pin it has in its own view
function reelIcon(s) {
  const x = s.x; if (x.kind === 'event') return x.src === 'uacm' ? {id: 'b' + x.cat + glyphOf(x) + x.side, url: badgeUri(x.cat, glyphOf(x), x.side), width: 64, height: 64, h: 28} : {id: 'p' + x.cat + glyphOf(x), url: pinUri(x.cat, glyphOf(x)), width: 72, height: 96, anchorY: 96, h: 40};
  if (x.kind === 'wire') return {id: 'wire', url: WIRE_ICON, width: 64, height: 64, h: 30};
  const ic = x.kind === 'inc' && INC.ic && s2Icon(x.s === 'dto' ? 'usk' : x.s, x.s === 'dto' ? 'ChemicalWeaponsAttack' : x.tr); if (ic) return {...s2Def(ic[0]), h: 30};
  if (x.kind === 'inc' || x.kind === 'custrike' || (x.kind === 'cuba' && x.c === 'strike')) return {id: 'cubastrike', url: badgeUri('strike', 'blast', ''), width: 64, height: 64, h: 32};
  const i = newsPinIcon(s.n); return {...i, h: i.height / NP_SCALE};
}
// everything the briefing draws, the same few layers from start to end, so nothing is built or dropped while the camera moves
function reelLayers(b) {
  const R = CMDV.reel(), L = S.layers, now = R.now, area = now && !now.w.exact ? now : null, out = [];
  if (S.basemap === 'sat') out.push(new deck.SolidPolygonLayer({id: 'shade', data: REEL_SKY, getPolygon: d => d, getFillColor: [3, 9, 27, [122, 108, 92, 74, 56][b]], transitions: {getFillColor: 700}, updateTriggers: {getFillColor: b}}));
  if (L.borders && M.borders) out.push(new deck.PathLayer({id: 'borders-shadow', data: M.borders, getPath: d => d, getColor: [6, 8, 11, 110], getWidth: 2.6, widthUnits: 'pixels', jointRounded: true, capRounded: true}), new deck.PathLayer({id: 'borders', data: M.borders, getPath: d => d, getColor: [255, 255, 255, 165], getWidth: 1.1, widthUnits: 'pixels', jointRounded: true, capRounded: true}));
  if (L.front) out.push(new deck.PathLayer({id: 'front-glow', data: D.front || [], getPath: d => d.c, getColor: [255, 70, 60, 70], getWidth: 7, widthScale: b ? 1 : .45, widthUnits: 'pixels', capRounded: true, jointRounded: true}), new deck.PathLayer({id: 'front', data: D.front || [], getPath: d => d.c, getColor: [255, 72, 58, 255], getWidth: 2.2, widthScale: b ? 1 : .6, widthUnits: 'pixels', capRounded: true, jointRounded: true}));
  if (area && area.w.kind === 'country' && GEO.cp) { const P = GEO.cp.filter(p => p.code === area.w.iso); out.push(new deck.PolygonLayer({id: 'brief-land', data: P, getPolygon: d => d.rings, filled: true, getFillColor: [121, 216, 238, 26], stroked: true, getLineColor: [255, 255, 255, 235], getLineWidth: 2, lineWidthUnits: 'pixels', lineJointRounded: true})); }
  else if (area) out.push(new deck.PathLayer({id: 'brief-ring', data: Briefing.ring(area.w, Briefing.reach(area.w)), getPath: d => d, getColor: [255, 255, 255, 235], getWidth: 2.4, widthUnits: 'pixels'}));
  out.push(new deck.IconLayer({id: 'brief-pins', data: R.pins, pickable: true, sizeUnits: 'pixels', alphaCutoff: .05, getPosition: d => [d.w.lng, d.w.lat], getIcon: reelIcon, getSize: d => reelIcon(d).h}));
  // the map leans here: without this the ground would cut the pins in half
  return out.map(l => l.clone({parameters: {depthCompare: 'always', depthWriteEnabled: false}}));
}
const REEL_SKY = [-540, -450, -360, -270, -180, -90, 0, 90, 180, 270, 360, 450].map(x => [[x, -85], [x + 90, -85], [x + 90, 85], [x, 85]]);

/* ---------- Command view: the scenes and their timing are in command.js ---------- */
const theatreFront = t => { const {head, rest} = homePick(t), f = y => { const r = y.row(y.x); return {id: y.x.id, t: r.t, at: r.at, meta: `<time>${esc(whenTxt(r.at))}</time>${homeMeta(y.x, r, t)}`}; }; return {head: head && f(head), rest: rest.map(f), week: homeWeek(latest(t), t), weekLbl: t === 'iran' ? irWeekLbl() : 'Last 7 days'}; };
const topFront = n => topItems(null, n).map(o => ({id: o.x.id, t: itemTitle(o.x), meta: `<time>${esc(whenTxt(['event', 'inc'].includes(o.x.kind) ? o.x.date : new Date(o.at).toISOString()))}</time>${relTag(o.x)}<span class="fe">${esc(o.label)}</span>`}));
const CMDV = CommandView({$, S, M, esc, escU, POWER, isPhone, plural, whenTxt: a => whenTxt(a), wireSnip, loadAllSources, closeDetail, setTheatre, setLens, setPane, renderKPI: () => renderKPI(), homeRender: () => homeRender(), demLegend: () => demLegend(),
  ready: () => ready, select: id => select(id, false), reelStops, land: iso => GEO.c && GEO.c[iso], relBadge: r => { const [l, c] = REL[r] || REL.mixed; return `<span class="rt" style="--rc:${c}">${l === 'Unverified' ? l : l + ' reliability'}</span>`; }, bombOutlets: a => bombOutlets(a), theatreFront, topFront, topItems, itemTitle, newsTab: () => newsTab(), markets: () => (NA.d && NA.d.markets) || [], syncText: () => syncText(), marketGroup: () => marketGroup(),
  bomb: {list: () => BOMB.queue, show: i => { BOMB.i = i; bombRender(); }, close: () => bombClose(), item: a => bombItem(a), up: () => !$('#bomb').hidden && !BOMB.list && BOMB.queue.length > 0},
  econ: {load: () => loadEcon(), on: () => !!ECON.d, year: () => econYear(), M: EMET, at: evAt, stat: yStat, name: ctryName, codes: () => ECON.codes || [], ink: inkOf, median, extra: EXTRA_STATS, badge: TBADGE, trust: tOf, weo: () => ECON.d && ECON.d.weo},
  sky: {on: () => (S.layers.mil && LIVE.mil.size > 0) || (S.layers.sea && SEA.ships.size > 0), mil: b => S.layers.mil ? milIn(b) : [], ships: b => S.layers.sea ? navyIn(b) : [], trade: b => S.layers.sea && S.layers.ships ? [...SEA.ships.values()].filter(s => s.trade && shipFresh(s) && inBox(b, s.lat, s.lng)) : [],
    warns: () => S.layers.nota ? warnsNow().length : null, notes: () => S.layers.nota ? notesNow().length : null, ac: a => ({n: acName(a), call: flightOf(a), alt: acAlt(a), cc: countryName(hexCountry(a.hex))}), ship: s => ({n: shipName(s), kind: shipKind(s) === 'navy' ? 'Navy' : 'Coast guard', cc: s.flag || ''})}});
$('#cmdBtn').onclick = () => CMDV.toggle(!wall());

/* While you were away */
const LS = {get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }};
function snapshot() {
  const s = LS.get('vantage.snap', {});
  if (POL.d) s.hog = Object.fromEntries([...Object.entries(POL.d.countries), ...Object.entries(POL.d.regions || {})].map(([c, o]) => [c, o.hog]));
  if (NA.d && NA.d.markets) s.mk = Object.fromEntries(NA.d.markets.map(m => [m.s, m.v]));
  LS.set('vantage.snap', s);
}
function markSeen() { LS.set('vantage.seen', Date.now()); snapshot(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && $('#away').hidden) markSeen(); });
function awayClose() { $('#away').hidden = true; markSeen(); bombRender(); }
function awayOpen(force) {
  const last = LS.get('vantage.seen', 0), since = last || Date.now() - 12 * 36e5;
  if (!force && (!last || Date.now() - last < 3 * 36e5)) { if (!last) markSeen(); return; }
  const hrs = Math.round((Date.now() - since) / 36e5), snap = LS.get('vantage.snap', {});
  const T = topItems(since, 40), KB = {ua: ['event'], news: ['news'], na: ['brief'], cuba: ['cuba']}, by = k => k === 'ir' ? T.filter(o => o.x.kind === 'inc' && o.x.r === 'ir') : k === 'inc' ? T.filter(o => o.x.kind === 'inc' && o.x.r !== 'ir') : T.filter(o => KB[k].includes(o.x.kind));
  const sinceDay = new Date(since).toISOString().slice(0, 10), ua = events.filter(e => e.dn != null && e.dn >= dayNum(sinceDay));
  const sec = (title, sub, rows, empty) => `<section><h3>${title}${sub ? `<span>${sub}</span>` : ''}</h3>${rows.length ? rows.map(itemRow).join('') : `<p class="quiet">${empty}</p>`}</section>`;
  const changes = [];
  if (POL.d && snap.hog) for (const [c, o] of [...Object.entries(POL.d.countries), ...Object.entries(POL.d.regions || {})]) if (snap.hog[c] && o.hog && snap.hog[c] !== o.hog) changes.push(`<div class="chg"><b>${esc(c.includes('-') ? (GEO.r && GEO.r[c] ? GEO.r[c].n : c) : ctryName(c))}</b> ${esc(snap.hog[c])} → ${esc(o.hog)}</div>`);
  const mk = ((NA.d && NA.d.markets) || []).filter(m => snap.mk && snap.mk[m.s]).map(m => { const d = (m.v - snap.mk[m.s]) / snap.mk[m.s] * 100; return `<span class="mkc ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${esc(m.n)} <b>${d > 0 ? '+' : ''}${d.toFixed(2)}%</b></span>`; }).join('');
  $('#awayBody').innerHTML = `<header><div><h2>While you were away</h2><p>Last here ${hrs < 1 ? 'under an hour' : hrs + ' hours'} ago · ${new Date(since).toLocaleString('en-GB', {weekday: 'short', hour: '2-digit', minute: '2-digit'})}</p></div><button class="iconbtn" id="awayX" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
    ${(L => L.length ? `<section class="aw-bomb"><h3>Bombshells</h3>${L.map(b => `<a class="ti" href="${escU(b.url)}" target="_blank" rel="noopener noreferrer"><i></i><span><b>${esc(b.t)}</b><small>${esc(b.label)} · ${ago(b.at)} · ${esc(bombOutlets(b))}</small></span></a>`).join('')}</section>` : '')(BOMB.all.filter(b => new Date(b.at) >= since))}
    <div class="aw-top">${T.slice(0, 5).map(itemRow).join('') || '<p class="quiet">Nothing major since your last visit.</p>'}</div>
    ${sec('Ukraine', `${ua.filter(e => e.cat === 'strike').length} strikes · ${ua.filter(e => e.cat === 'ground').length} ground actions · since ${fmtDate(sinceDay)}`, by('ua').slice(0, 4), 'No new reports on the map.')}
    ${sec('Iran & the Gulf', (n => `${n} ${n === 1 ? 'event' : 'events'} logged`)((INC.ir || []).filter(a => a.at && new Date(a.at) >= since).length), by('ir').slice(0, 3), 'No new events logged.')}
    ${sec('Cuba', '', by('cuba').slice(0, 4), 'Nothing newly confirmed.')}
    ${(WIRE.reports || []).filter(r => new Date(r.at) >= since).length ? `<section><h3>S2 Wire<span>${(n => n + (n === 1 ? ' new report' : ' new reports'))((WIRE.reports || []).filter(r => new Date(r.at) >= since).length)}</span></h3>${(WIRE.reports || []).filter(r => new Date(r.at) >= since).slice(0, 3).map(r => wireCard(r, r.title)).join('')}</section>` : ''}
    ${sec('Incidents', `${(INC.w || []).filter(a => a.at && new Date(a.at) >= since).length} in Europe, the US and elsewhere`, by('inc').slice(0, 3), 'No new incidents logged.')}
    ${sec('News', '', by('news').slice(0, 4), 'No new urgent headlines.')}
    ${sec('North America', mk ? '' : '', by('na').slice(0, 4), 'No new orders or statements.')}${mk ? `<div class="mkrow">Markets since your last visit: ${mk}</div>` : ''}
    ${changes.length ? `<section><h3>Who governs · changes</h3>${changes.join('')}</section>` : ''}
    <button class="aw-done" id="awayDone">Got it</button>`;
  $('#away').hidden = false;
  bombMark(BOMB.all.filter(b => new Date(b.at) >= since).map(b => b.id)); BOMB.queue = []; BOMB.list = false; bombRender();   // already listed here, so no second pop-up
  $('#awayX').onclick = $('#awayDone').onclick = awayClose;
}
$('#awayBtn').onclick = () => { loadAllSources(); Promise.allSettled([incP, wireP, newsP, naP]).then(() => awayOpen(true)); };
$('#away').addEventListener('click', e => { if (e.target.id === 'away') awayClose(); });

/* ---------- News bombshells: a panel that pops up for the few events big enough to interrupt ----------
   data/alerts.json is written by tools/build_alerts.py, which holds the rules for what counts.
   Each one pops up once per device, only while it is fresh; the bell in the top bar reopens the last 30 days. */
const BOMB = {all: [], queue: [], i: 0, list: false, t: 0};
const BOMB_FRESH = 12 * 36e5, BOMB_WALL = 5 * 6e4;   // pops up for 12 hours after the event; on the wall display it steps aside after 5 minutes
// colour and symbol of the block on the left: red for violence, amber for power and disaster, green for peace
const BOMB_KIND = (() => {
  const R = '#ff6b5e', A = '#f7b844', G = '#5fd38d', burst = '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.9 2.9M15.5 15.5l2.9 2.9M18.4 5.6l-2.9 2.9M8.5 15.5l-2.9 2.9"/>';
  return {war: [R, burst], strike: [R, burst], attack: [R, burst], nuclear: [R, '<circle cx="12" cy="12" r="2"/><path d="M12 7a5 5 0 0 1 4.3 2.5L20.7 7A10 10 0 0 0 12 2zM7.7 14.5A5 5 0 0 1 7.7 9.5L3.3 7a10 10 0 0 0 0 10zM16.3 14.5A5 5 0 0 1 12 17v5a10 10 0 0 0 8.7-5z"/>'],
    coup: [R, '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>'], alliance: [R, '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>'], leader: [A, '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>'],
    ties: [A, '<path d="M9 15l-2 2a3.5 3.5 0 0 1-5-5l3-3M15 9l2-2a3.5 3.5 0 0 1 5 5l-3 3M4 4l16 16"/>'], disaster: [A, '<path d="M12 4 2.5 20h19zM12 10v4M12 17v.1"/>'],
    peace: [G, '<path d="M4 12.5l5 5L20 6.5"/>'], wire: ['#e9c46f', '<path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>']};
})();
const bombSeen = () => LS.get('northstar.bomb.seen', []);
const bombMark = ids => LS.set('northstar.bomb.seen', [...new Set([...bombSeen(), ...ids])].slice(-80));
const bombItem = a => (NEWS.items || []).find(n => (a.key && n.keys.includes(a.key)) || n.url === a.url);
const bombOutlets = a => { const o = a.outlets || [], more = a.n - Math.min(3, o.length); return o.slice(0, 3).join(', ') + (more > 0 ? ` and ${more} more` : ''); };
async function bombPoll() {
  try { const r = await fetch('data/alerts.json?' + Math.floor(Date.now() / 6e4), {cache: 'no-store'}); if (!r.ok) return; BOMB.all = (await r.json()).alerts || []; homeRender(); } catch (_) { return; }
  const seen = new Set(bombSeen()), old = BOMB.queue.map(a => a.id).join();
  const fresh = BOMB.all.filter(a => { const age = Date.now() - new Date(a.at); return !seen.has(a.id) && age < BOMB_FRESH && age > -36e5; });
  if (BOMB.list || fresh.map(a => a.id).join() === old) return;
  BOMB.queue = fresh; BOMB.i = 0; BOMB.end = 0; bombRender(); if (fresh.length) CMDV.alert();
}
function bombRender() {
  const el = $('#bomb'), a = BOMB.queue[BOMB.i], X = '<button class="iconbtn" data-b="x" aria-label="Close" title="Close (Esc)"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
  clearTimeout(BOMB.t); document.querySelector('#bombBtn').classList.toggle('on', BOMB.list || !!a);
  if (BOMB.list) {
    el.hidden = false; el.className = 'list';
    el.innerHTML = `<header><b>Bombshells<small>Last 30 days</small></b>${X}</header><div class="bl">${BOMB.all.length ? BOMB.all.map(b => `<button class="ti" data-b="open" data-id="${esc(b.id)}"><i></i><span><b>${esc(b.t)}</b><small>${esc(b.label)} · ${ago(b.at)} · ${esc(bombOutlets(b))}</small></span></button>`).join('') : '<p class="quiet">None in the last 30 days.</p>'}</div>`;
    return;
  }
  if (!a || !$('#away').hidden) { el.hidden = true; return; }
  const n = BOMB.queue.length, k = BOMB_KIND[a.kind] || BOMB_KIND.wire, [lvl, rc] = REL[a.rel] || REL.mixed;
  el.hidden = false; el.className = 'one'; el.style.setProperty('--tc', k[0]);
  el.innerHTML = `<button class="bk" data-b="map" tabindex="-1" aria-hidden="true"><svg viewBox="0 0 24 24">${k[1]}</svg>${esc(a.label)}</button>
    <div class="bt"><button class="bh" data-b="map" title="Open the story">${esc(a.t)}</button>
    <div class="bm"><em style="--rc:${rc}" title="${esc(a.kind === 'wire' ? 'S2 Underground alone so far' : 'Reported by ' + bombOutlets(a))}">${lvl === 'Unverified' ? lvl : lvl + ' reliability'}</em><a href="${escU(a.url)}" target="_blank" rel="noopener noreferrer" title="Open the source">${esc(domain(a.url))}${a.n > 1 ? ` +${a.n - 1}` : ''} ↗</a><time>${ago(a.at)}</time>${n > 1 ? `<button class="bn" data-b="next" title="Next bombshell">${BOMB.i + 1} of ${n} ›</button>` : ''}</div></div>${X}`;
  if (wall()) { BOMB.end = BOMB.end || Date.now() + BOMB_WALL; BOMB.t = setTimeout(() => bombClose(), Math.max(1000, BOMB.end - Date.now())); }
}
function bombClose() {
  BOMB.end = 0; if (BOMB.list) BOMB.list = false; else { bombMark(BOMB.queue.map(a => a.id)); BOMB.queue = []; }
  bombRender();
}
$('#bomb').addEventListener('click', e => {
  const b = e.target.closest('[data-b]'); if (!b) return;
  const a = BOMB.queue[BOMB.i];
  if (b.dataset.b === 'x') bombClose();
  else if (b.dataset.b === 'next') { BOMB.i = (BOMB.i + 1) % BOMB.queue.length; bombRender(); }
  else if (b.dataset.b === 'open') { const o = BOMB.all.find(o => o.id === b.dataset.id); BOMB.list = false; BOMB.queue = [o]; BOMB.i = 0; bombRender(); }
  else if (b.dataset.b === 'map') {
    const it = bombItem(a), p = a.loc; bombClose();
    if (it) openItem(it.id); else if (!p) window.open(safeUrl(a.url), '_blank', 'noopener'); else { setTheatre('world', false); if (ready) M.flyTo({kind: 'news', placed: true, lat: p.lat, lng: p.lng}); }
  }
});
$('#bombBtn').onclick = () => { BOMB.list = !BOMB.list; if (BOMB.list) BOMB.queue = []; bombPoll().then(bombRender); };
setInterval(bombPoll, 2 * 6e4);
addEventListener('storage', e => { if (e.key === 'northstar.bomb.seen' && !BOMB.list) bombPoll(); });   // closed in one tab, closed in all
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') bombPoll(); });

/* ---------- KPI strip: grouped key figures for each theatre ---------- */
let kpiRaf = 0;
function kpiSoon() { cancelAnimationFrame(kpiRaf); kpiRaf = requestAnimationFrame(renderKPI); }
const spark = (vals, col) => {
  if (!vals.length) return '';
  const mx = Math.max(...vals, 1), w = 100 / vals.length;
  return `<svg class="ksp" viewBox="0 0 100 22" preserveAspectRatio="none">${vals.map((v, i) => `<rect x="${(i * w + w * .18).toFixed(2)}" y="${(22 - Math.max(1.5, v / mx * 22)).toFixed(2)}" width="${(w * .64).toFixed(2)}" height="${Math.max(1.5, v / mx * 22).toFixed(2)}" rx="1" fill="${col}" opacity="${i === vals.length - 1 ? 1 : .45}"/>`).join('')}</svg>`;
};
const line = (vals, col) => {
  if (!vals || vals.length < 2) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
  return `<svg class="ksp" viewBox="0 0 100 22" preserveAspectRatio="none"><polyline points="${vals.map((v, i) => `${(i / (vals.length - 1) * 100).toFixed(1)},${(20 - (v - lo) / r * 18).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
};
function delta(cur, prev, unit = '', label = 'vs day before') {
  if (prev == null || cur == null) return '';
  const d = cur - prev, cls = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
  return `<span class="kd ${cls}">${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${Math.abs(d).toLocaleString(undefined, {maximumFractionDigits: 1})}${unit} <em>${label}</em></span>`;
}
const card = (o) => `<div class="kc${o.tone ? ' t-' + o.tone : ''}"${o.open ? ` data-open="${o.open}"` : ''}${o.title ? ` title="${esc(o.title)}"` : ''}><span class="kl">${o.dot ? `<i style="background:${o.dot}"></i>` : ''}${esc(o.l)}</span><b class="kn">${o.v}${o.u ? `<sup>${o.u}</sup>` : ''}</b>${o.d || (o.s ? `<span class="kd flat"><em>${esc(o.s)}</em></span>` : '')}${o.viz || ''}</div>`;
const group = (h, cards) => cards.length ? `<div class="kg"><div class="kgh">${esc(h)}</div><div class="kgc">${cards.join('')}</div></div>` : '';

function kpiUA() {
  const T = dayNum(todayISO), days = {};
  for (const e of events) if (e.dn != null && e.dn <= T) (days[e.dn] = days[e.dn] || []).push(e);
  const cnt = (d, f) => (days[d] || []).filter(f).length;
  const isS = e => e.cat === 'strike', isG = e => e.cat === 'ground', isGeo = e => e.src === 'uacm';
  // the latest day the source map has filled in (geolocations often arrive before the day's reports)
  const filled = Object.keys(days).map(Number).filter(d => d > T - 30 && cnt(d, e => isS(e) || isG(e)) > 0);
  const L = filled.length ? Math.max(...filled) : T - 1;
  const lbl = L === T ? 'Today' : L === T - 1 ? 'Yesterday' : fmtDate(isoOf(L));
  const daily = Array.from({length: 14}, (_, i) => (days[L - 13 + i] || []).length);
  const w1 = daily.slice(7).reduce((a, b) => a + b, 0), w0 = daily.slice(0, 7).reduce((a, b) => a + b, 0);
  const pct = w0 ? Math.round((w1 - w0) / w0 * 100) : null;
  const fires = (LIVE.fires || []).filter(p => p[0] > 44 && p[0] < 53 && p[1] > 22 && p[1] < 41);
  const recent = events.filter(e => e.dn != null && e.dn >= L - 2);
  return group(`${lbl} · latest reports`, [
      card({l: 'Strikes', dot: REP.strike.c, v: cnt(L, isS), d: delta(cnt(L, isS), cnt(L - 1, isS)), tone: cnt(L, isS) > cnt(L - 1, isS) ? 'hot' : ''}),
      card({l: 'Ground actions', dot: REP.ground.c, v: cnt(L, isG), d: delta(cnt(L, isG), cnt(L - 1, isG)), tone: cnt(L, isG) > cnt(L - 1, isG) ? 'warm' : ''}),
      card({l: 'Geolocations', dot: '#8fb3d9', v: cnt(L, isGeo), d: delta(cnt(L, isGeo), cnt(L - 1, isGeo))})])
    + group('Two-week trend', [
      card({l: 'Reports, last 7 days', v: w1, d: pct != null ? `<span class="kd ${pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'}">${pct > 0 ? '▲' : pct < 0 ? '▼' : '•'} ${Math.abs(pct)}% <em>vs week before</em></span>` : '', viz: spark(daily, '#e8a35c'), wide: 1}),
      card({l: 'Active in 72 h', v: recent.length, s: `${new Set(recent.map(e => Math.round(e.lat * 2) + ':' + Math.round(e.lng * 2))).size} separate areas`})])
    + group('Forces & signals', [
      card({l: 'Units on the map', v: units.length.toLocaleString(), s: 'brigades, battalions, HQs'}),
      fires.length ? card({l: 'Heat detections, 48 h', dot: '#ff9a3c', v: fires.length.toLocaleString(), s: 'NASA satellites, front region', tone: fires.length > 150 ? 'warm' : ''}) : card({l: 'Heat detections, 48 h', v: '—', s: 'loading NASA data'})]);
}
// the main markets, for the World strip and Command view's economy scene
function marketGroup() {
  const mk = ((NA.d && NA.d.markets) || []).filter(m => ['^GSPC', '^GSPTSE', 'CL=F', 'GC=F', 'CAD=X'].includes(m.s)).map(m => card({l: m.n, v: m.v >= 1000 ? Math.round(m.v).toLocaleString() : m.v.toFixed(m.v < 10 ? 4 : 2), tone: m.chg > 0 ? 'good' : m.chg < 0 ? 'hot' : '', title: `${m.src} · ${new Date(m.at).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}`,
    d: m.chg != null ? `<span class="kd ${m.chg > 0 ? 'good' : m.chg < 0 ? 'bad' : 'flat'}">${m.chg > 0 ? '▲' : m.chg < 0 ? '▼' : '•'} ${Math.abs(m.chg).toFixed(2)}% <em>day</em></span>` : '', viz: line(m.spark, m.chg >= 0 ? '#5fd38d' : '#ff7b6e')}));
  return group('Markets', mk);
}
function kpiWorld() {
  const T = dayNum(todayISO), t30 = Date.now() - 30 * 864e5, t60 = Date.now() - 60 * 864e5;
  const W_ = INC.w || [], in30 = a => a.at && new Date(a.at) > t30, in60 = a => a.at && new Date(a.at) > t60 && new Date(a.at) <= t30;
  const inc = W_.filter(in30).length, incPrev = W_.filter(in60).length, us30 = W_.filter(a => a.r === 'us' && in30(a)).length, eu30 = W_.filter(a => a.r === 'eu' && in30(a)).length;
  const brief = (NA.brief || []).filter(b => b.dn === T || b.dn === T - 1).length;
  let eu = [];
  if (DEM.d) {
    const ys = yearsOf('tfr'), y = defaultYear('tfr'), EU = DEM.codes.filter(c => c !== 'US' && c !== 'CA'), avg = weightedAvg('tfr', y, EU), prev = weightedAvg('tfr', y - 10, EU);
    const yb = defaultYear('mb'), mb = weightedAvg('mb', yb, EU), mbp = weightedAvg('mb', yb - 3, EU);
    eu = [card({l: `Fertility · ${y}`, v: avg ? avg.toFixed(2) : '–', d: delta(avg && +avg.toFixed(2), prev && +prev.toFixed(2), '', `vs ${y - 10}`), tone: 'hot', open: ''}),
      mb ? card({l: `Immigrant background · ${yb}`, v: mb.toFixed(1), u: '%', d: delta(+mb.toFixed(1), mbp && +mbp.toFixed(1), ' pts', `vs ${yb - 3}`)}) : ''].filter(Boolean);
  }
  return group('Briefing', [card({l: 'Items, last 2 days', v: brief, s: 'White House, US orders, Canada PM'}), card({l: 'Incidents, 30 days', dot: '#ff483a', v: inc, d: delta(inc, incPrev, '', 'vs 30 days before'), tone: inc > incPrev ? 'hot' : ''}), card({l: 'US · Europe, 30 days', v: `${us30} · ${eu30}`, s: 'S2 Underground trackers'})])
    + kpiLive(null, 'worldwide') + kpiNewsGroup() + marketGroup() + group('Europe', eu);
}
function kpiIran() {
  if (!INC.ir) return group('Iran & the Gulf', [card({l: 'Loading', v: '…'})]);
  const T = irBehind() ? irLast() : dayNum(todayISO), I = INC.ir.filter(a => a.dn != null && a.dn <= T), n = (f, a, b) => I.filter(e => f(e) && e.dn > T - a && e.dn <= T - b).length;
  const daily = Array.from({length: 14}, (_, i) => I.filter(e => e.dn === T - 13 + i).length), last = I.length ? I[0] : null;
  const isUS = e => e.c === 'us', isM = e => e.c === 'missile', isSh = e => e.c === 'ship', isL = e => e.c === 'loss';
  return group(irWeekLbl(), [
      card({l: 'US strikes', dot: IR_T.us.hex, v: n(isUS, 7, 0), d: delta(n(isUS, 7, 0), n(isUS, 14, 7), '', 'vs week before')}),
      card({l: 'Iranian missile strikes', dot: IR_T.missile.hex, v: n(isM, 7, 0), d: delta(n(isM, 7, 0), n(isM, 14, 7), '', 'vs week before'), tone: n(isM, 7, 0) > n(isM, 14, 7) ? 'hot' : ''}),
      card({l: 'Ships sunk or struck', dot: IR_T.ship.hex, v: n(isSh, 7, 0), d: delta(n(isSh, 7, 0), n(isSh, 14, 7), '', 'vs week before'), tone: n(isSh, 7, 0) ? 'warm' : ''})])
    + group('Two-week trend', [card({l: irBehind() ? 'Events in those 14 days' : 'Events, last 14 days', v: daily.reduce((a, b) => a + b, 0), viz: spark(daily, '#ff7a59'), s: last ? 'latest ' + fmtDate(last.date) : ''}),
      card({l: 'Aircraft & warships lost', dot: IR_T.loss.hex, v: n(isL, 30, 0), s: irBehind() ? '30 days to ' + fmtDate(isoOf(T)) : 'last 30 days'})])
    + group('Since tracking began', [card({l: 'Events logged', v: INC.ir.length.toLocaleString(), s: `${INC.ir.filter(isUS).length.toLocaleString()} US strikes · ${INC.ir.filter(isM).length} missile strikes`}),
      card({l: 'Vessels sunk', v: INC.ir.filter(e => /sunk/i.test(e.t) && isSh(e)).length, s: 'merchant ships'})]);
}
function kpiUK() {
  if (!ASY.all) return group('Census 2021', [card({l: 'Loading', v: '…'})]);
  const L = [...ASY.all].sort((a, b) => asyRate(a) - asyRate(b)), tot = ASY.all.reduce((s, f) => s + (f.pop || 0), 0);
  const wb = tot ? ASY.all.reduce((s, f) => s + (f.pop || 0) * asyRate(f), 0) / tot : null;
  const lo = L[0], hi = L[L.length - 1];
  return group('England & Wales · Census 2021', [
    card({l: 'White British share', v: wb != null ? wb.toFixed(1) : '–', u: '%', s: `${ASY.all.length} councils`}),
    card({l: 'Councils under 50%', v: L.filter(f => asyRate(f) < 50).length, tone: 'warm', s: `${L.filter(f => asyRate(f) < 75).length} under 75%`})])
    + group('Extremes', [
      card({l: 'Lowest share', v: asyRate(lo).toFixed(1), u: '%', s: lo.n, open: lo.id}),
      card({l: 'Highest share', v: asyRate(hi).toFixed(1), u: '%', s: hi.n, open: hi.id})]);
}
function kpiNewsGroup() {
  const it = NEWS.items || [], now = Date.now(), at = n => new Date(n.at || n.seen).getTime();
  const d1 = it.filter(n => now - at(n) < 864e5), d0 = it.filter(n => now - at(n) >= 864e5 && now - at(n) < 2 * 864e5);
  const places = {}; for (const n of d1) for (const p of n.places || []) places[p.name] = (places[p.name] || 0) + 1;
  const top = Object.entries(places).sort((a, b) => b[1] - a[1])[0];
  return group('News · 24 hours', [card({l: 'Stories', dot: NEWS_HEX, v: d1.length, d: delta(d1.length, d0.length, '', 'vs day before')}),
    top ? card({l: 'Most mentioned', v: esc(top[0]), s: `${top[1]} ${top[1] === 1 ? 'story' : 'stories'}`, tone: 'warm'}) : ''].filter(Boolean));
}
function kpiNews() {
  const it = NEWS.items || [], now = Date.now(), at = n => new Date(n.at || n.seen).getTime();
  const d1 = it.filter(n => now - at(n) < 864e5), d0 = it.filter(n => now - at(n) >= 864e5 && now - at(n) < 2 * 864e5);
  const places = {}; for (const n of it.filter(n => now - at(n) < 3 * 864e5)) for (const p of n.places || []) places[p.name] = (places[p.name] || 0) + 1;
  const top = Object.entries(places).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const daily = Array.from({length: 10}, (_, i) => it.filter(n => { const a = (now - at(n)) / 864e5; return a >= 9 - i && a < 10 - i; }).length);
  const latest = it.length ? it.reduce((m, n) => at(n) > m ? at(n) : m, 0) : null;
  return group('Last 24 hours', [card({l: 'Stories', v: d1.length, d: delta(d1.length, d0.length, '', 'vs day before'), viz: spark(daily, '#ff6b5e')}),
      card({l: 'Places in the news', v: new Set(d1.flatMap(n => (n.places || []).map(p => p.name))).size, s: latest ? 'latest ' + ago(new Date(latest).toISOString()) : ''})])
    + group('Most mentioned · 3 days', top.map(([n, c], i) => card({l: `#${i + 1}`, v: esc(n), s: `${c} ${c === 1 ? 'story' : 'stories'}`, tone: i === 0 ? 'warm' : ''})));
}
function renderKPI() {
  const box = $('#kpi'); if (!box) return;
  let html = '';
  try { html = ['sky', 'news', 'econ'].includes(wallScene()) ? CMDV.kpi(card, group) || (wallScene() === 'news' ? kpiNews() : kpiWorld()) : S.theatre === 'ua' ? kpiUA() : S.theatre === 'world' ? kpiWorld() : S.theatre === 'iran' ? kpiIran() : S.theatre === 'cuba' ? kpiCuba() : S.theatre === 'uk' ? kpiUK() : S.theatre === 'news' ? kpiNews() : ''; } catch (e) { console.warn('kpi', e); }
  if (box.dataset.h !== html) { box.dataset.h = html; const tr = box.querySelector('.ktrack'), x = tr ? tr.scrollLeft : 0;
    box.innerHTML = `<button class="karr l" aria-label="Scroll left"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><div class="ktrack">${html}</div><button class="karr r" aria-label="Scroll right"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`;
    box.querySelector('.ktrack').scrollLeft = x; }
  box.hidden = !html; kpiEdges();
}
function kpiEdges() {
  const box = $('#kpi'), tr = box && box.querySelector('.ktrack'); if (!tr) return;
  // nobody scrolls a wall screen: groups that do not fit whole are left out
  if (wall()) { let w = 0; for (const g of tr.children) { g.hidden = false; w += g.offsetWidth; g.hidden = w > tr.clientWidth + 1; } } else for (const g of tr.children) g.hidden = false;
  const l = tr.scrollLeft > 4, r = tr.scrollLeft + tr.clientWidth < tr.scrollWidth - 4;
  box.classList.toggle('can-l', l); box.classList.toggle('can-r', r);
}
{ const box = document.getElementById('kpi'); let drag = null;
  box.addEventListener('scroll', kpiEdges, true);
  addEventListener('resize', kpiEdges);
  new ResizeObserver(kpiEdges).observe(box);
  box.addEventListener('click', e => { const a = e.target.closest('.karr'); if (!a) return; const tr = box.querySelector('.ktrack'); tr.scrollBy({left: (a.classList.contains('l') ? -1 : 1) * tr.clientWidth * .8, behavior: 'smooth'}); }, true);
  // a mouse wheel scrolls the strip sideways
  box.addEventListener('wheel', e => { const tr = box.querySelector('.ktrack'); if (!tr || tr.scrollWidth <= tr.clientWidth) return; if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tr.scrollLeft += e.deltaY; e.preventDefault(); } }, {passive: false});
  // click-and-drag
  box.addEventListener('pointerdown', e => { const tr = box.querySelector('.ktrack'); if (!tr || e.pointerType !== 'mouse' || e.target.closest('.karr')) return; drag = {x: e.clientX, s: tr.scrollLeft, moved: false}; });
  addEventListener('pointermove', e => { if (!drag) return; const tr = box.querySelector('.ktrack'), d = e.clientX - drag.x; if (Math.abs(d) > 4) { drag.moved = true; box.classList.add('dragging'); } tr.scrollLeft = drag.s - d; });
  addEventListener('pointerup', () => { if (drag && drag.moved) { box.addEventListener('click', ev => ev.stopPropagation(), {capture: true, once: true}); } drag = null; box.classList.remove('dragging'); });
}
document.getElementById('kpi').addEventListener('click', e => { const c = e.target.closest('[data-open]'); if (c && c.dataset.open) { const id = +c.dataset.open; if (byId.has(id)) select(id, true); } });
setInterval(kpiSoon, 60000);
// NASA heat detections feed the Ukraine strip even when the fire layer is off
setTimeout(() => { if (!LIVE.fires) loadData('fires.js').then(() => { if (!LIVE.fires) LIVE.fires = (window.GEO_FIRES || {}).pts || []; kpiSoon(); }).catch(() => {}); }, 2500);

/* ---------- Cuba crisis (temporary tab): everything it needs lives here; data/cuba.js, data/cuba-ref.json, tools/build_cuba.py ---------- */
const CUBA = {}; let cubaP = null;
S.cuFilter = 'all'; S.cuPlace = null;
const CU_REL = {confirmed: {lbl: 'Confirmed', hex: '#5fd38d'}, reported: {lbl: 'One report', hex: '#f7c84a'}, news: {lbl: 'Headline', hex: '#aab4c3'}};
const CU_CAT = {strike: ['Strike', '#ff483a'], mil: ['Military', '#5aa9ff'], air: ['Airspace', '#ffb02e'], power: ['Power & fuel', '#facc15'], dip: ['Diplomacy', '#c9b6ff'], pol: ['Politics', '#8fa8ff']};
const CU_FILT = [['all', 'All'], ['confirmed', 'Confirmed'], ['mil', 'Military'], ['dip', 'Diplomacy'], ['life', 'Power & flights'], ['news', 'Headlines']];
const CU_RX = /\b(cuba|cubans?|havana|guant[aá]namo|d[ií]az-canel)\b/i;
const CU_AMBER = '#ffb02e', CU_SIDE = {cu: ['Cuba', '#ff7a6b'], us: ['United States', '#5aa9ff']};
const isCu = x => /^cu(ba|strike|site|faa|pin)$/.test(x.kind);
const cuCol = x => x.kind === 'cupin' ? '#79d8ee' : x.kind === 'custrike' ? '#ff483a' : x.kind === 'cufaa' ? CU_AMBER : x.kind === 'cusite' ? CU_SIDE[x.side][1] : (CU_CAT[x.c] || CU_CAT.pol)[1];
const cuWhen = s => new Date(s).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
function loadCuba() {
  if (cubaP) return cubaP;
  const ref = CUBA.sites ? Promise.resolve(null) : fetchData('cuba-ref.json').then(r => r.ok ? r.json() : null).catch(() => null);
  const pins = fetchData('cuba-pins.json').then(r => r.ok ? r.json() : null).catch(() => null);
  cubaP = Promise.all([loadData('cuba.js').catch(() => {}), ref, pins]).then(([, R, P]) => {
    const G = window.GEO_CUBA, reg = x => { byId.set(x.id, x); return x; };
    if (P) CUBA.map = {...P, pins: P.pins.map((p, i) => reg({...p, id: -761000 - i, kind: 'cupin', placed: true}))};
    if (R) {
      CUBA.strike = reg({...R.strike, id: -760000, kind: 'custrike', placed: true});
      const f = R.faa;
      CUBA.faa = f && f.n ? reg({...f, id: -760001, kind: 'cufaa', num: f.n, n: 'US flight ban' + (f.area ? ' over part of Cuba' : ' over Cuba'), lat: f.area ? f.area.slice(1).reduce((s, p) => s + p[1], 0) / (f.area.length - 1) : 22.5, lng: f.area ? f.area.slice(1).reduce((s, p) => s + p[0], 0) / (f.area.length - 1) : -80}) : null;
      // when the closed area reaches as far as Havana it is the whole island; otherwise name the side it covers
      if (CUBA.faa) CUBA.faa.where = !f.area ? (f.all ? 'All Cuban airspace' : 'Part of Cuba') : f.area.some(p => p[0] < -82.4) ? 'Most of Cuba' : CUBA.faa.lng > -78.5 ? 'Eastern Cuba' : 'Part of Cuba';
      CUBA.sites = R.sites.map((s, i) => reg({...s, id: -760010 - i, kind: 'cusite', placed: true}));
    }
    if (G) {
      CUBA.meta = G;
      CUBA.items = G.items.map((a, i) => reg({...a, id: -770000 - i, kind: 'cuba', n: a.t, dn: dayNum(a.date), when: a.at || a.date + 'T12:00:00', placed: !!a.p, lat: a.p ? a.p[1] : 22.5, lng: a.p ? a.p[2] : -80, hay: [a.t, a.d, a.src].join(' ').toLowerCase()}));
    } else CUBA.err = !CUBA.items;
    renderLayers(); if (ready) M.draw(); refresh();
  }).catch(e => { cubaP = null; console.warn('cuba', e); });
  return cubaP;
}
// a flight-ban report newer than the hand-checked notice, from the log
const faaNews = () => CUBA.faa && !faaOn() ? (CUBA.items || []).find(x => x.via && x.date > CUBA.faa.asof && /\bfaa\b|airspace/i.test(x.t) && !/routes?\b/i.test(x.t)) : null;
// the volunteer map's pins stand metres apart in the port: they come in once the map is close enough to tell them apart
const cuMapPins = () => S.layers.cu_map && CUBA.map ? CUBA.map.pins : null, cuMapOn = () => !!cuMapPins() && M.zoom >= 14;
const faaOn = () => !!(CUBA.faa && (!CUBA.faa.end || new Date(CUBA.faa.end) > Date.now()));
// the tracker's items plus the Cuba stories the World news feed already holds, each story once
function cubaAll() {
  if (CUBA._all && CUBA._from === CUBA.items && CUBA._news === NEWS.items) return CUBA._all;
  const L = (CUBA.items || []).map(x => ({x, at: x.when, rel: x.rel, c: x.c, src: x.src, p: x.p, rank: {confirmed: 10, reported: 6}[x.rel] || 4}));
  for (const n of NEWS.items || []) if (CU_RX.test(n.t)) L.push({x: n, at: n.at || n.seen, rel: 'news', c: null, src: n.o[0] || domain(n.url), p: n.loc && n.loc.iso === 'CU' ? [n.loc.n, n.loc.lat, n.loc.lng] : null, rank: {high: 5, good: 3}[newsRel(n)] || 1});
  // a report confirmed by the tracker, or carried by several newsrooms, stands for the plain headlines about the same thing
  const out = SameStory.group(L.map(o => ({t: o.x.t, d: o.x.d, url: o.x.u || o.x.url, at: o.at, ev: o.x.ev, rank: o.rank}))).map(g => ({...L[g[0]], p: L[g[0]].p || (g.map(i => L[i].p).find(Boolean) || null)}));
  CUBA._from = CUBA.items; CUBA._news = NEWS.items;
  return CUBA._all = out.sort((a, b) => new Date(b.at) - new Date(a.at));
}
function cubaFiltered(ignorePlace) {
  const r = dayRange(), q = S.q, f = S.cuFilter;
  return cubaAll().filter(o => (!r || (o.x.dn >= r[0] && o.x.dn <= r[1])) && (!q || o.x.hay.includes(q)) && (ignorePlace || !S.cuPlace || (o.p && S.cuPlace.split('|').includes(o.p[0])))
    && (f === 'all' || f === o.rel || (o.rel !== 'news' && (f === 'mil' ? ['mil', 'strike'].includes(o.c) : f === 'dip' ? ['dip', 'pol'].includes(o.c) : f === 'life' && ['air', 'power'].includes(o.c)))));
}
// ships and units stay on the map for two weeks after the report that placed them
const cuSiteOn = d => !d.seen || dayNum(todayISO) - dayNum(d.seen) <= 14;
// one pin per place; places that would overlap on screen share it
function cubaPins() {
  const m = new Map(), z = Math.round(M.zoom || 6), k = 256 * 2 ** z / 360, out = [];
  for (const o of cubaFiltered(true)) if (o.p) { const e = m.get(o.p[0]) || {names: [o.p[0]], lat: o.p[1], lng: o.p[2], n: 0}; e.n++; m.set(o.p[0], e); }
  for (const e of [...m.values()].sort((a, b) => b.n - a.n)) { const c = out.find(c => Math.hypot((c.lng - e.lng) * k, (c.lat - e.lat) * k * 1.08) < 32); if (c) { c.names.push(...e.names); c.n += e.n; } else out.push(e); }
  // the strike marker stands on the port: a pin beside it steps aside so both can be read
  const s = CUBA.strike;
  return out.map(e => ({...e, k: e.names.join('|'), off: s && S.layers.cu_strike && Math.hypot((s.lng - e.lng) * k, (s.lat - e.lat) * k * 1.08) < 34 ? [-38, -12] : [0, 0]}));
}
function cubaLayers(sel) {
  const out = [], L = S.layers;
  if (L.cu_faa && faaOn() && CUBA.faa.area) out.push(new deck.PolygonLayer({id: 'cuba-faa', data: [CUBA.faa], getPolygon: d => d.area, pickable: true, getFillColor: hex(CU_AMBER, sel === CUBA.faa.id ? 60 : 34), getLineColor: hex(CU_AMBER, 230), getLineWidth: 1.8, lineWidthUnits: 'pixels', updateTriggers: {getFillColor: sel}}));
  if (L.cu_sites && CUBA.sites) {
    const D_ = CUBA.sites.filter(cuSiteOn), fixed = D_.filter(d => !d.seen), seen = D_.filter(d => d.seen);
    out.push(new deck.ScatterplotLayer({id: 'cuba-sites', data: fixed, pickable: true, getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 5.5, getFillColor: d => hex(CU_SIDE[d.side][1], 240), stroked: true, getLineColor: [255, 255, 255, 230], getLineWidth: 1.4, lineWidthUnits: 'pixels'}));
    if (seen.length) out.push(new deck.ScatterplotLayer({id: 'cuba-seen', data: seen, pickable: true, getPosition: d => [d.lng, d.lat], radiusUnits: 'pixels', getRadius: 8, getFillColor: d => hex(CU_SIDE[d.side][1], 70), stroked: true, getLineColor: d => hex(CU_SIDE[d.side][1], 255), getLineWidth: 2.6, lineWidthUnits: 'pixels'}));
    if (M.zoom >= 5.5) out.push(labelLayer('cuba-site-names', roomFor([...(CUBA.strike && L.cu_strike ? [{p: [CUBA.strike.lng, CUBA.strike.lat], t: 'strike', r: 9, must: 1, hide: 1}] : []), ...D_.map(d => ({p: [d.lng, d.lat], t: d.seen ? `${d.n}\n${fmtDate(d.seen)}` : d.n, r: d.seen ? 3 : d.side === 'us' ? 1 : 0, dy: d.seen ? 30 : 21, must: d.id === sel}))], M.zoom).filter(d => !d.hide)));
  }
  if (L.cu_pins) { const act = S.cuPlace;
    out.push(new deck.IconLayer({id: 'cuba-pins', data: cubaPins(), pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat], getPixelOffset: d => d.off, getIcon: d => newsPinIcon(d.n, d.k === act), getSize: d => newsPinIcon(d.n, d.k === act).height / NP_SCALE, updateTriggers: {getIcon: act, getSize: act}})); }
  if (L.cu_strike && CUBA.strike) {
    out.push(new deck.IconLayer({id: 'cuba-halo', data: [CUBA.strike], getPosition: d => [d.lng, d.lat], sizeUnits: 'pixels', getIcon: () => ({id: 'glow', url: GLOW, width: 128, height: 128, mask: true}), getSize: 84, getColor: hex('#ff3b30', 210)}));
    const shared = cuMapOn();   // one map pin points at the very same warehouse: the badge stands below it then
    out.push(new deck.IconLayer({id: 'cuba-strike', data: [CUBA.strike], pickable: true, sizeUnits: 'pixels', getPosition: d => [d.lng, d.lat], getIcon: () => ({id: 'cubastrike', url: badgeUri('strike', 'blast', ''), width: 64, height: 64}), getSize: 32, getPixelOffset: shared ? [0, 20] : [0, 0], updateTriggers: {getPixelOffset: shared}}));
  }
  if (cuMapOn()) { const I = CUBA.map.icons;
    out.push(new deck.IconLayer({id: 'cuba-map', data: CUBA.map.pins.filter(d => d.ic != null), pickable: true, sizeUnits: 'pixels', alphaCutoff: .05, getPosition: d => [d.lng, d.lat], getIcon: d => { const i = I[d.ic]; return {id: 'cm' + d.ic, url: i[0], width: i[1], height: i[2], anchorY: d.s === '1899' ? i[2] : i[2] / 2}; }, getSize: d => d.id === sel ? 46 : 32, updateTriggers: {getSize: sel}}));
  }
  return out;
}
function cubaTip(id, o) {
  if (id === 'cuba-pins') return {n: o.names.slice(0, 3).join(', '), kind: 'live', sub: `${plural(o.n, 'report')} · click to filter`};
  if (id === 'cuba-faa') return {n: `US flight ban · ${o.where}`, kind: 'live', sub: `FAA notice ${o.num}${o.end ? ' · until ' + cuWhen(o.end) : ''}`};
  if (id === 'cuba-strike') return {n: o.n, kind: 'live', sub: 'US strike · ' + fmtDate(o.date)};
  if (id === 'cuba-map') return {n: o.n, kind: 'live', sub: 'Volunteer map · ' + CUBA.map.by};
  return {n: o.n, kind: 'live', sub: o.seen ? `${o.where}, reported ${fmtDate(o.seen)}` : o.sub};
}
function setCubaPlace(k) { S.cuPlace = S.cuPlace === k ? null : k; S.feedLimit = 120; if (S.cuPlace) setPanel(true); if (S.pane !== 'feed') setPane('feed'); refresh(); if (ready) M.draw(); }
const cuPower = () => { for (const x of CUBA.items || []) { const m = x.c === 'power' && x.dn > dayNum(todayISO) - 7 && (x.t + ' ' + x.d).match(/(\d[\d.,]*)\s*MW/); if (m) return {x, v: m[1]}; } return null; };
function cubaStatus() {
  const row = (id, col, k, v) => `<button class="custat" data-open="${id}"><i style="background:${col}"></i><span>${esc(k)}</span><b>${esc(v).replace(/(\d+) (?=[A-Z])/g, '$1&nbsp;')}</b></button>`, F = CUBA.faa, P = cuPower(), rows = [];
  if (CUBA.strike) rows.push(row(CUBA.strike.id, '#ff483a', 'US strike', `Port of Havana, ${fmtDate(CUBA.strike.date)}`));
  if (F) { const N = faaNews(); rows.push(N ? row(N.id, CU_AMBER, 'US flight ban', N.t) : row(F.id, faaOn() ? CU_AMBER : '#8b93a3', 'US flight ban', faaOn() ? `${F.where}${F.end ? ', until ' + cuWhen(F.end) : ''}` : `Last notice ran to ${cuWhen(F.end)}`)); }
  if (P) rows.push(row(P.x.id, '#facc15', 'Power shortfall', `${P.v} MW forecast, ${fmtDate(P.x.date)}`));
  return rows.length ? `<div class="custats">${rows.join('')}</div>` : '';
}
function cubaControls() {
  const box = $('#cuCtl'); box.hidden = S.theatre !== 'cuba'; if (box.hidden) return;
  box.innerHTML = `<div class="chips" id="cuFilt">${CU_FILT.map(([k, l]) => `<button data-f="${k}" class="${S.cuFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
$('#cuCtl').addEventListener('click', e => { const b = e.target.closest('button[data-f]'); if (b) { S.cuFilter = b.dataset.f; S.feedLimit = 120; refresh(); if (ready) M.draw(); } });
$('#feedbar').addEventListener('click', e => { if (e.target.closest('#clearCuPlace')) setCubaPlace(S.cuPlace); });
const cubaRow = o => ({id: o.x.id, t: o.x.t, lbl: CU_REL[o.rel].lbl, col: CU_REL[o.rel].hex, sub: o.src, at: o.x.kind === 'cuba' ? o.x.at || o.x.date : o.at});
function renderCuba() {
  $('#feedTitle').textContent = 'Reports'; cubaControls();
  if (!CUBA.items && !NEWS.items) { $('#feed').innerHTML = `<div class="empty">${CUBA.err ? 'No Cuba reports collected yet. The first batch arrives within 30 minutes.' : 'Loading Cuba reports…'}</div>`; return; }
  if (ready) M.draw();
  const L = cubaFiltered(); S.cuList = L.map(o => o.x);
  $('#feedCount').innerHTML = S.cuPlace ? `<button class="linkbtn" id="clearCuPlace">${esc(S.cuPlace.split('|')[0])} · show all</button>` : 'Newest first';
  const top = S.q || S.cuPlace || S.cuFilter !== 'all' ? '' : cubaStatus() + wireCard((WIRE.items || []).find(x => /cuba|havana/i.test(x.place) && x.dn > dayNum(todayISO) - 14), 'S2 Wire · latest on Cuba');
  $('#feed').innerHTML = top + (L.length ? feedRows(L, cubaRow) : '<div class="empty">Nothing in this period.</div>');
  kpiSoon();
}
function kpiCuba() {
  const A = cubaAll(), now = Date.now(), T = dayNum(todayISO), F = CUBA.faa, P = cuPower(), age = o => now - new Date(o.at);
  const news = A.filter(o => o.rel === 'news'), conf = A.filter(o => o.rel === 'confirmed'), n1 = news.filter(o => age(o) < 864e5).length, n0 = news.filter(o => age(o) >= 864e5 && age(o) < 2 * 864e5).length;
  const st = CUBA.strike, days = st ? T - dayNum(st.date) : 0;
  return group('Strikes', st ? [card({l: 'US strike', dot: '#ff483a', v: fmtDate(st.date), s: 'Port of Havana', open: st.id, tone: days < 3 ? 'hot' : ''})] : [])
    + group('Airspace', F ? [card({l: 'US flight ban', dot: CU_AMBER, v: faaOn() ? esc(F.where) : 'Check FAA', s: F.end ? (faaOn() ? 'until ' : 'last notice ran to ') + cuWhen(F.end) : 'FAA ' + F.num, open: (faaNews() || F).id, tone: faaOn() ? 'warm' : ''})] : [])
    + kpiLive(CU_SEA, 'around Cuba')
    + group('Power', P ? [card({l: 'Shortfall forecast', dot: '#facc15', v: esc(P.v), u: ' MW', s: fmtDate(P.x.date) + ' · ' + P.x.src.split(',')[0], open: P.x.id})] : [])
    + group('Reports', [card({l: 'Confirmed, last 7 days', dot: CU_REL.confirmed.hex, v: conf.filter(o => o.x.dn > T - 7).length, s: 'checked against the source'}),
      card({l: 'Headlines, 24 h', v: n1, d: delta(n1, n0, '', 'vs day before'), viz: spark(Array.from({length: 7}, (_, i) => news.filter(o => o.x.dn === T - 6 + i).length), '#ff6b5e')})]);
}
const cuMapIcon = (p, c = '') => p.ic != null ? `<img class="${c}" src="${CUBA.map.icons[p.ic][0]}" alt="">` : '<i style="--c:#79d8ee;--l:#79d8ee;--a:60%"></i>';
function cubaDetail(x) {
  const cta = (u, b, s) => `<a class="cta" href="${escU(u)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>${esc(b)}</b><small>${esc(s)}</small></span>${ARROW}</a>`;
  const day = (iso, sub) => { const d = new Date(iso.length > 10 ? iso : iso + 'T12:00:00'); return `<div class="dhero"><div class="dday">${d.getDate()}</div><div><div class="dmon">${d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${esc(sub)}</div></div></div>`; };
  if (x.kind === 'custrike') return {tag: 'US strike', hero: day(x.date, 'Casablanca, Regla, Havana'), title: x.n,
    bars: `<div class="dsec">What is known</div><div class="cufacts">${x.facts.map(f => `<a href="${escU(f.u)}" target="_blank" rel="noopener noreferrer"><span>${esc(f.k)}</span><b>${esc(f.v)}</b><small>${esc(f.s)}</small></a>`).join('')}</div>` + relHTML('good', `Both governments confirm the strike. What the buildings held is disputed. Facts as of ${fmtDate(x.asof)}.`)
      + (CUBA.map && CUBA.map.pins.length ? `<div class="dsec">Pinned in the port</div>${CUBA.map.pins.map(p => `<button class="warrow" data-open="${p.id}">${cuMapIcon(p)}<span><b>${esc(p.n)}</b></span></button>`).join('')}<div class="lnote">From a volunteer's map, ${esc(CUBA.map.by)}. Not confirmed.</div>` : ''), chips: ''};
  if (x.kind === 'cupin') return {tag: 'Map pin', hero: `<div class="dhero">${cuMapIcon(x, 'dsym')}<div><div class="dmon">${esc(x.n)}</div><div class="dwk">Port of Havana</div></div></div>`, body: x.d || '',
    bars: relHTML('mixed', `Placed by hand by one volunteer, map last changed ${fmtDate(CUBA.map.edited.slice(0, 10))}. Not checked independently.`) + (x.l || []).map((u, i) => srcCard(u, i > 0)).join('') + (x.img ? `<div class="dimgs">${x.img.map(s => `<img src="${escU(s)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm">`).join('')}</div>` : '') + cta(CUBA.map.src, 'Open the source map', CUBA.map.by), chips: ''};
  if (x.kind === 'cusite' && x.seen) return {tag: 'US forces, reported', hero: day(x.seen, `Last reported ${ago(x.seen + 'T12:00:00')}`), title: x.n, body: x.sub,
    bars: `<div class="kv">${kvRow('Where', x.where)}</div>` + relHTML(x.rel || 'good', x.why) + cta(x.u, 'Read the report', x.s), chips: ''};
  if (x.kind === 'cusite') return {tag: x.side === 'us' ? 'US base' : 'Cuban site', hero: `<div class="dhero"><span class="zbig" style="background:${cuCol(x)}"></span><div><div class="dmon">${esc(x.n)}</div><div class="dwk">${esc(x.sub)}</div></div></div>`,
    bars: relHTML('good', 'Public location. Not a sign of activity there.') + cta(x.u, 'Open source', x.s), chips: ''};
  if (x.kind === 'cufaa') return {tag: 'Airspace', hero: `<div class="dhero"><span class="zbig" style="background:${CU_AMBER}"></span><div><div class="dmon">US flight ban</div><div class="dwk">${esc(x.where)} · ${faaOn() ? 'in force' : 'notice has run out'}</div></div></div>`,
    bars: `<div class="kv">${x.start ? `<div><span>From</span><b>${cuWhen(x.start)}</b></div>` : ''}${x.end ? `<div><span>Until</span><b>${cuWhen(x.end)}</b></div>` : ''}<div><span>Applies to</span><b>US airlines and US-registered aircraft</b></div><div><span>Exempt</span><b>Foreign airlines</b></div><div><span>Checked</span><b>${fmtDate(x.asof)}</b></div></div>` + relHTML('high', faaOn() ? 'Official FAA notice. The FAA may extend or end it early.' : 'Official FAA notice, now run out. The FAA may have issued a newer one.') + (faaOn() ? cta(x.u, `FAA notice ${x.num}`, 'faa.gov') : cta('https://www.faa.gov/air_traffic/publications/us_restrictions', 'Check for a newer notice', 'faa.gov')), chips: ''};
  const R = {confirmed: ['good', x.via ? `Checked against ${x.src} by ${x.via}'s editors.` : `Official statement from ${x.src}.`], reported: ['mixed', 'One named source so far. Not confirmed.'], news: ['mixed', `Headline as ${x.src} wrote it. Not checked further.`]}[x.rel];
  return {tag: CU_CAT[x.c][0], hero: day(x.at || x.date, x.at ? `${new Date(x.at).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})} · ${ago(x.at)}` : x.p ? x.p[0] : 'Day only, no time given'), title: x.t, body: x.d || '',
    bars: `<div class="relbl" style="--rc:${CU_REL[x.rel].hex}"><b><i></i>${CU_REL[x.rel].lbl}</b><span>${esc(R[1])}</span></div>` + cta(x.u, 'Read the source', x.src)
      + (x.via ? `<div class="srcl">Found through <a href="https://cubasitrep.com/log" target="_blank" rel="noopener">${esc(x.via)}</a></div>` : ''), chips: ''};
}

/* ---------- front page and bottom bar ----------
   Front page (left): the latest headline for the view, what else just happened, three counts and ways in.
   Bottom bar: the day's top stories across every view, the key figures, and reports per day (click a day to filter). */
const HOME = {i: 0, top: [], play: null};
// everything a view holds, newest first, whatever date range or search is set
function latest(t = S.theatre) {
  const T = dayNum(todayISO), past = x => x.dn != null && x.dn <= T;
  if (t === 'ua') return events.filter(e => past(e) && !e.arch).sort((a, b) => b.dn - a.dn || b.id - a.id).map(x => ({x, row: evRow}));
  if (t === 'iran') return [...irNews().map(x => ({x, row: irNewsRow, dn: newsDay(x)})), ...(INC.ir || []).filter(past).map(x => ({x, row: incLine}))];
  if (t === 'cuba') return cubaAll().map(o => ({x: o.x, row: () => cubaRow(o)}));
  if (t === 'world') return byNewest([...topNews(NEWS.items || []).map(W_ROW.news), ...(WIRE.items || []).map(W_ROW.wire), ...(INC.w || []).filter(past).map(W_ROW.inc), ...(NA.brief || []).map(W_ROW.brief)]).map(o => ({x: o.x, row: () => worldRow(o)}));
  return [];
}
const whenTxt = at => { if (!at) return ''; const d = isoDay(at), n = dayNum(todayISO) - dayNum(d); return rowTime(at) && n === 0 ? rowTime(at) : (n === 0 ? 'Today' : n === 1 ? 'Yesterday' : fmtDate(d)) + (rowTime(at) ? ', ' + rowTime(at) : ''); };
// the front page counts the last seven days, whatever range the feed is set to
function homeWeek(L, t = S.theatre) {
  if (t === 'uk' || econOn() || !L.length) return null;
  // the Iran log runs late: count its last seven days, not an empty week
  const since = (t === 'iran' && irBehind() ? irLast() : dayNum(todayISO)) - 7, W = L.map(o => o.x).filter(x => x.dn != null && x.dn > since && (t !== 'iran' || x.kind === 'inc')), n = f => W.filter(f).length;
  return t === 'ua' ? [[W.length, 'Reports'], [n(e => e.cat === 'strike'), 'Strikes'], [n(e => e.cat === 'ground'), 'Ground']]
    : t === 'iran' ? [[W.length, 'Events'], [n(e => e.c === 'us'), 'US strikes'], [n(e => e.c === 'ship'), 'Ships hit']]
    : t === 'cuba' ? [[W.length, 'Reports'], [n(x => x.rel === 'confirmed'), 'Confirmed'], [n(x => x.kind === 'news' || x.rel === 'news'), 'Headlines']]
    : [[n(x => x.kind === 'news'), 'Top news'], [n(x => x.kind === 'inc'), 'Incidents'], [n(x => x.kind === 'wire'), 'S2 Wire']];
}
// the small line over a headline: when, how far to trust it, what and where. The Cuba view has its own labels, set per row
const homeMeta = (x, r, t = S.theatre) => t === 'cuba' ? `<span class="rt" style="--rc:${r.col}">${esc(r.lbl)}</span><span class="fe">${esc(r.sub)}</span>` : `${relTag(x)}<span class="fe">${esc([r.lbl, r.sub].filter(Boolean).join(' · '))}</span>`;
// the story that leads a view, and what else just happened there
function homePick(t) {
  const L = latest(t), ids = new Set(L.map(o => o.x.id)), top = topItems(null, 80), best = top.find(o => ids.has(o.x.id)),
    // a bombshell from the last day leads its view; otherwise the highest-ranked item, then simply the newest
    bomb = BOMB.all.filter(a => Date.now() - new Date(a.at) < DAY).map(bombItem).find(x => x && ids.has(x.id)),
    head = (bomb && L.find(o => o.x.id === bomb.id)) || (best && L.find(o => o.x.id === best.x.id)) || L[0];
  return {L, top, head, rest: head ? L.filter(y => y.x.id !== head.x.id).slice(0, 7) : []};
}
function homeRender() {
  const {L, top, head} = homePick(S.theatre);
  const week = homeWeek(L), stats = (week || S.stats || []).map(([v, l]) => `<div><b>${esc(v.toLocaleString())}</b><span>${esc(l)}</span></div>`).join('');
  const btns = [['feed', S.theatre === 'uk' ? 'Councils' : warsOn() ? 'War in ' + WARS.title() : 'All reports'], S.theatre === 'world' && !warsOn() ? ['countries', 'Countries'] : null, ['layers', 'Layers']].filter(Boolean).map(([p, l]) => `<button data-pane="${p}">${l}</button>`).join('');
  let h;
  if (S.theatre === 'uk') h = `<h1 class="fh">Who lives where in England and Wales</h1><p class="fm"><span class="rt" style="--rc:${REL.high[1]}">High reliability</span><span>Census 2021, Office for National Statistics</span></p>`;
  else if (!head) h = '<h1 class="fh">Loading the latest…</h1>';
  else {
    const o = head.row(head.x), t = wireSnip(o.t, 120), rest = L.filter(y => y.x.id !== head.x.id).slice(0, 3);
    h = `<h1 class="fh${t.length > 80 ? ' xl' : t.length > 48 ? ' l' : ''}"><button data-item="${head.x.id}">${esc(t)}</button></h1><p class="fm"><time>${esc(whenTxt(o.at))}</time>${homeMeta(head.x, o)}<button class="fw" data-item="${head.x.id}">Source and details</button></p>
      <div class="fs"><b>What just happened</b></div><div class="fl">${rest.map(y => { const r = y.row(y.x); return `<button data-item="${y.x.id}"><span class="fm"><time>${esc(whenTxt(r.at))}</time>${homeMeta(y.x, r)}</span><b>${esc(wireSnip(r.t, 110))}</b></button>`; }).join('')}</div>`;
  }
  const html = `${h}${week ? `<div class="fs"><b>${S.theatre === 'iran' ? irWeekLbl() : 'Last 7 days'}</b></div>` : ''}<div class="fk${week ? ' wk' : ''}" data-w="${S.theatre === 'iran' && irBehind() ? '7 days to ' + fmtDate(isoOf(irLast())) : '7 days'}">${stats}</div><div class="fb">${btns}</div><button class="fup iconbtn" data-pane="feed" aria-label="Open the full list"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>`;
  const box = $('#front'); if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; }
  const shown = new Set(document.body.classList.contains('nopanel') && head ? [head, ...L.filter(y => y.x.id !== head.x.id).slice(0, 3)].map(o => o.x.id) : []);
  HOME.top = top.filter(o => !shown.has(o.x.id)).slice(0, 12); if (HOME.i >= HOME.top.length) HOME.i = 0;
  nowRender(); daysRender(L);
}
function nowRender() {
  const o = HOME.top[HOME.i], el = $('#now');
  el.innerHTML = o ? `<button class="nt" data-open="${o.x.id}"><span class="fm"><span class="nk" style="color:${o.col}">${esc(o.label)}</span><span>${esc(o.x.kind === 'event' || o.x.kind === 'inc' ? whenTxt(o.x.date) : ago(new Date(o.at).toISOString()))}</span>${relTag(o.x)}</span><b>${esc(itemTitle(o.x))}</b></button>` : '<span class="nt"><b>Nothing major in the last day and a half.</b></span>';
}
function nowStep(d) { const n = HOME.top.length; if (n) { HOME.i = (HOME.i + d + n) % n; nowRender(); } }
function nowPlay(on) {
  clearInterval(HOME.play); HOME.play = on ? setInterval(() => { if (!document.hidden) nowStep(1); }, 9000) : null;
  const b = $('#nowPlay'); b.setAttribute('aria-pressed', on); b.title = on ? 'Pause the top stories' : 'Play the top stories, one every 9 seconds';
}
$('#nowPlay').onclick = () => nowPlay(!HOME.play);
$('#nowPrev').onclick = () => { nowPlay(false); nowStep(-1); };
$('#nowNext').onclick = () => { nowPlay(false); nowStep(1); };
// reports per day over two weeks; the days inside the chosen date range are lit
function daysRender(L) {
  const el = $('#days'), T = dayNum(todayISO), n = Array(14).fill(0); el.hidden = !L.length; if (!L.length) return;
  for (const {x, dn = x.dn} of L) { const i = dn == null ? -1 : dn - T + 13; if (i >= 0 && i < 14) n[i]++; }
  const mx = Math.max(...n, 1), r = dayRange(), sum = n.reduce((a, b) => a + b, 0);
  el.innerHTML = `<div class="dn"><b>${sum.toLocaleString()}</b><span>in 14 days</span></div><div class="db">${n.map((v, i) => { const d = T - 13 + i, iso = isoOf(d); return `<button data-day="${iso}" class="${!r || (d >= r[0] && d <= r[1]) ? 'on' : ''}" aria-label="${fmtDate(iso)}: ${plural(v, 'report')}" title="${fmtDate(iso)}: ${plural(v, 'report')}"><i style="height:${v ? Math.max(6, v / mx * 100).toFixed(0) : 0}%"></i></button>`; }).join('')}<div class="dx"><span>${fmtDate(isoOf(T - 13))}</span><span>${fmtDate(isoOf(T - 6))}</span><span>Today</span></div></div>`;
}
$('#days').addEventListener('click', e => {
  const b = e.target.closest('[data-day]'); if (!b) return; const d = b.dataset.day, same = S.when === 'custom' && S.custom[0] === d && S.custom[1] === d;
  S.custom = same ? [null, null] : [d, d]; $('#dFrom').value = $('#dTo').value = same ? '' : d;
  setWhen(same ? 'week' : 'custom'); if (!same) { if (S.pane !== 'feed') setPane('feed'); setPanel(true); }
});
$('#front').addEventListener('click', e => {
  const p = e.target.closest('button[data-pane]'), i = e.target.closest('button[data-item]');
  if (p) { setPane(p.dataset.pane); setPanel(true); } else if (i) select(+i.dataset.item, true);
});
$('#panelX').onclick = () => setPanel(false);
// phone: the panel is a sheet. Tap the handle to switch half and full height, or drag it up and down
{ const g = $('#grab'); let y0 = null;
  g.addEventListener('pointerdown', e => { y0 = e.clientY; g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointerup', e => { if (y0 == null) return; const d = e.clientY - y0, tall = document.body.classList.contains('tall'); y0 = null;
    if (Math.abs(d) < 12) document.body.classList.toggle('tall'); else if (d < 0) document.body.classList.add('tall'); else if (tall) document.body.classList.remove('tall'); else setPanel(false); });
  g.addEventListener('pointercancel', () => { y0 = null; });
  g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.body.classList.toggle('tall'); } });
}
setInterval(homeRender, 60000);
{ const tick = () => { const d = new Date(); $('#clock').innerHTML = `${d.toLocaleTimeString('en-GB')} <span>${esc((d.toLocaleTimeString('en-CA', {timeZoneName: 'short'}).split(' ').pop()) || '')}</span>`; }; tick(); setInterval(tick, 1000); }

/* ---------- theatre switch ---------- */
const THEATRE = {world: {cam: [40, -28, 2.7], phone: [34, 30, 2.4]}, eu: {cam: [53, 15, 4.1]}, na: {cam: [47, -96, 3.7]}, ua: {cam: [48.5, 36.6, 7]}, uk: {cam: [54.6, -3.2, 5.6]}, news: {cam: [32, 25, 2.7]}, iran: {cam: [27.6, 52.5, 5.2]}, cuba: {cam: [22.9, -80.3, 6.3]}};
function setTheatre(t, fly = true) {
  if (S.newsPlace) { S.newsPlace = null; if (S.naFilter === 'news') S.naFilter = 'all'; }
  S.theatre = t; S.q = ''; $('#q').value = ''; S.feedLimit = 120;
  if (!wall()) try { localStorage.setItem('vantage.theatre', t); } catch (_) {}
  S.layers.asylum = t === 'uk';
  document.querySelectorAll('#theatre button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.body.dataset.theatre = t; document.body.classList.toggle('noheat', !heatTab());
  $('#q').title = t === 'world' ? 'Search news, reports, incidents, countries' : t === 'eu' ? 'Search countries and leaders' : t === 'na' ? 'Search orders and statements' : t === 'uk' ? 'Search councils' : t === 'news' ? 'Search every story, outlet or place' : t === 'iran' ? 'Search strikes, ships, places' : t === 'cuba' ? 'Search Cuba reports' : 'Search reports, places, units';
  $('#asyLegend').hidden = t !== 'uk';
  closeDetail();
  if (t === 'uk') loadAsylum();
  if (t === 'news') { loadNews(); loadCuba(); loadWire(); newsTab().load(); } else if (NT) NT.leave();
  if (t === 'iran') { loadInc(); loadNews(); loadRef('iran'); }
  S.cuPlace = null; cubaControls(); if (t === 'cuba') { loadCuba(); loadNews(); loadWire(); }
  if (t === 'eu' || t === 'world') loadDem();
  if (t === 'na' || t === 'world') loadNA();
  $('#lens').hidden = t !== 'world'; HOME.i = 0;
  if (t === 'world' && S.lens === 'econ' && S.pane !== 'countries') { S.lensPrev = S.pane === 'layers' ? 'feed' : S.pane; setPane('countries'); }
  if (t === 'world') { loadEcon(); loadNews(); loadInc(); if (S.layers.w_cab || S.layers.w_pla || S.layers.w_sau) loadRef('world'); if (['us_pow', 'us_grid', 'us_pipe', 'us_mil'].some(k => S.layers[k])) loadRef('us'); }
  if ((t !== 'world' && S.pane === 'countries') || (t === 'news' && S.pane === 'layers')) setPane('feed');
  yrPlay(false, true); demLegend(); euControls(); naControls();
  renderLayers();
  if (warsOn()) { WARS.load(); loadWire(); if (S.pane === 'countries') setPane('feed'); }
  if (ready) { if (fly) { const [la, ln, z] = warsOn() ? WARS.cam() : isPhone() && THEATRE[t].phone || THEATRE[t].cam; M.jump(la, ln, z); } M.renderStatic(); }
  POWER.sync(); refresh();
}
$('#theatre').addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.t !== S.theatre) setTheatre(b.dataset.t); });

/* ---------- date filter ---------- */
function setWhen(w) {
  S.when = w; S.feedLimit = 120;
  document.querySelectorAll('#when button').forEach(b => b.classList.toggle('on', b.dataset.w === w));
  $('#custom').hidden = w !== 'custom';
  $('#whenLbl').textContent = w === 'custom' && (S.custom[0] || S.custom[1]) ? [S.custom[0], S.custom[1]].map(d => d ? fmtDate(d) : '…').join(' – ') : WHEN_LBL[w];
  if (w !== 'custom') whenMenu(false);
  refresh();
}
$('#when').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setWhen(b.dataset.w); });
$('#dFrom').addEventListener('change', e => { S.custom[0] = e.target.value || null; setWhen('custom'); });
$('#dTo').addEventListener('change', e => { S.custom[1] = e.target.value || null; setWhen('custom'); });
$('#dFrom').max = $('#dTo').max = todayISO;

/* ---------- layers & legend ---------- */
function row(k, lbl, sw, ct, hint) {
  return `<button class="lrow" data-k="${k}" aria-pressed="${lOn(k)}" ${hint ? `title="${esc(hint)}"` : ''}>${sw}<span class="lbl">${lbl}</span><span class="ct">${ct}</span><span class="tg"></span></button>`;
}
const imgSw = ic => ic ? `<img class="pinsw patch" src="${iconUri(ic)}" alt="">` : '<span class="pinsw"></span>';
const OPEN = (() => { try { return JSON.parse(localStorage.getItem('vantage.sections') || '{}'); } catch (_) { return {}; } })();
function section(id, title, inner, def = true) {
  const open = OPEN[id] ?? def;
  return `<details class="lsec" data-sec="${id}" ${open ? 'open' : ''}><summary>${title}</summary><div class="lbody">${inner}</div></details>`;
}
const skySection = (open = true) => section('sky', 'Air, sea and bases', skyRows() + skyNote(), open);
/* one-tap layer presets; the individual switches stay below under "Customize" */
const W_CATS = Object.keys(W_T).map(k => 'wc_' + k), I_CATS = Object.keys(IR_T).map(k => 'i_' + k);
const PRESETS = {
  world: [
    {k: 'brief', lbl: 'Briefing', sub: 'News, Wire, incidents', ic: '<path d="M5 4h11v16H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM16 8h3v10a2 2 0 0 1-4 0M7.5 8h5M7.5 12h5M7.5 16h3"/>',
      on: ['w_news', 'w_wire', 'w_inc', 'na_bwt', ...W_CATS], off: ['w_ctry', 'w_cab', 'w_pla', 'w_sau', 'us_pow', 'us_grid', 'us_pipe', 'us_mil']},
    {k: 'threat', lbl: 'Threats', sub: 'Attacks & unrest', ic: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
      on: ['w_inc', 'w_wire', ...W_CATS], off: ['w_news', 'w_ctry', 'w_cab', 'w_pla', 'w_sau', 'us_pow', 'us_grid', 'us_pipe', 'us_mil', 'na_bwt']},
    {k: 'infra', lbl: 'Infrastructure', sub: 'Power, pipes, cables', ic: '<path d="M13 2 5 13h6l-1 9 8-11h-6z"/>',
      on: ['us_pow', 'us_grid', 'us_pipe', 'w_cab'], off: ['w_news', 'w_wire', 'w_inc', 'w_ctry', 'w_pla', 'w_sau', 'us_mil', 'na_bwt']},
    {k: 'mil', lbl: 'Military', sub: 'Aircraft, ships, bases', ic: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/>',
      on: ['mil', 'sea', 'nota', 'bases', 'us_mil', 'w_pla', 'w_sau', 'w_wire'], off: ['w_news', 'w_inc', 'w_ctry', 'w_cab', 'us_pow', 'us_grid', 'us_pipe', 'na_bwt']},
    {k: 'all', lbl: 'Everything', sub: 'Every layer on', ic: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
      on: ['w_news', 'w_wire', 'w_inc', 'na_bwt', 'w_cab', 'w_pla', 'w_sau', 'us_pow', 'us_grid', 'us_pipe', 'us_mil', 'mil', 'sea', 'ships', 'nota', 'bases', ...W_CATS], off: ['w_ctry']},
  ],
  cuba: [
    {k: 'sit', lbl: 'Situation', sub: 'Strike, reports, airspace', ic: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>', on: ['cu_strike', 'cu_map', 'cu_pins', 'cu_faa', 'nota'], off: ['cu_sites', 'mil', 'sea', 'bases']},
    {k: 'forces', lbl: 'Forces', sub: 'Aircraft, ships, bases', ic: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/>', on: ['cu_strike', 'cu_map', 'cu_faa', 'cu_sites', 'mil', 'sea', 'ships', 'nota', 'bases'], off: ['cu_pins']},
    {k: 'all', lbl: 'Everything', sub: 'Reports and forces', ic: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>', on: ['cu_strike', 'cu_map', 'cu_pins', 'cu_faa', 'cu_sites', 'mil', 'sea', 'ships', 'nota', 'bases'], off: []},
  ],
  iran: [
    {k: 'strikes', lbl: 'Strikes', sub: 'Events only', ic: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>', on: I_CATS, off: ['i_sites', 'i_infra', 'i_pipes', 'i_mines']},
    {k: 'targets', lbl: 'Targets', sub: 'Events + military sites', ic: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/>', on: [...I_CATS, 'i_sites', 'i_mines'], off: ['i_infra', 'i_pipes']},
    {k: 'energy', lbl: 'Energy & shipping', sub: 'Rigs, pipelines, ships', ic: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>', on: ['i_ship', 'i_naval', 'i_infra', 'i_pipes', 'i_mines', 'sea', 'ships'], off: ['i_us', 'i_missile', 'i_drone', 'i_loss', 'i_other', 'i_sites']},
    {k: 'all', lbl: 'Everything', sub: 'Every layer on', ic: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>', on: [...I_CATS, 'i_sites', 'i_infra', 'i_pipes', 'i_mines'], off: []},
  ],
};
const lOn = k => (k.startsWith('war_') || k.startsWith('wc_') || k.startsWith('li_') || I_CATS.includes(k)) ? S.layers[k] !== false : !!S.layers[k];
const presetOn = p => p.on.every(lOn) && p.off.every(k => !lOn(k));
function presetBar() {
  const P = PRESETS[S.theatre]; if (!P) return '';
  const cur = P.find(presetOn);
  return `<div class="presets">${P.map(p => `<button data-preset="${p.k}" class="${cur === p ? 'on' : ''}"><svg viewBox="0 0 24 24">${p.ic}</svg><b>${p.lbl}</b><small>${p.sub}</small></button>`).join('')}</div>${cur ? '' : '<div class="pcustom">Custom mix</div>'}`;
}
function applyPreset(k) {
  const p = (PRESETS[S.theatre] || []).find(x => x.k === k); if (!p) return;
  const live = ['mil', 'sea', 'nota', 'bases'].filter(x => (p.on.includes(x) && !S.layers[x]) || (p.off.includes(x) && S.layers[x]));
  for (const x of p.on) S.layers[x] = true;
  for (const x of p.off) S.layers[x] = false;
  try { localStorage.setItem('vantage.layers.v6', JSON.stringify(S.layers)); } catch (_) {}
  if (p.on.some(x => ['w_cab', 'w_pla', 'w_sau'].includes(x))) loadRef('world');
  if (p.on.some(x => x.startsWith('us_'))) loadRef('us');
  if (S.theatre === 'iran') loadRef('iran');
  live.forEach(liveToggle);
  demLegend(); renderDock(); renderLayers(); if (ready) M.draw(); refresh();
  toast(p.lbl + ' view', 1400);
}
function libSection() {
  const L = WIRE.library || []; if (!L.length) return '';
  return section('lib', 'Library', `<div class="lib">${L.map(b => `<a href="${escU(b.u)}" target="_blank" rel="noopener noreferrer"><span class="lk">${esc(b.kind)}</span><b>${esc(b.t)}</b>${b.pdf ? '<em>PDF</em>' : ''}</a>`).join('')}</div><div class="lnote">S2 Underground's reference shelf, including the US Army manual on intelligence analysis (ATP 2-33.4). Opens on their site.</div>`, false);
}
function renderLayers() {
  const dot = h => `<span class="pinsw"><i class="sdot" style="background:${h}"></i></span>`, lsw = h => `<span class="pinsw"><i class="lsw" style="background:${h}"></i></span>`;
  const multi = hs => `<span class="pinsw"><span class="zsw">${hs.map(h => `<i style="background:${h}"></i>`).join('')}</span></span>`;
  const refCt = (k, f) => REF[k] && !REF[k].err ? f(REF[k]).toLocaleString() : '';
  if (S.theatre === 'iran') {
    const c = k => (INC.ir || []).filter(a => a.c === k).length;
    $('#layerList').innerHTML = presetBar() + '<div class="custhead">Customize</div>' + section('iev', 'Events', Object.entries(IR_T).filter(([k]) => c(k) || k !== 'other').map(([k, t]) => row('i_' + k, t.lbl, dot(t.hex), c(k))).join('')
        + `<div class="lnote">Strikes, missile launches, ship losses and naval incidents logged by S2 Underground from open sources, refreshed every 30 minutes. A halo marks the last 3 days. Use the date menu to look back.</div>`)
      + section('isite', 'Sites & infrastructure',
        row('i_sites', 'Iranian military sites', multi([SITE_T.bunker.hex, SITE_T.ammo.hex, SITE_T.air.hex, SITE_T.ad.hex]), refCt('iran', R => R.sites.length), 'Bunker entrances, ammunition dumps, airbases, air defence, ports. Colour shows the type; click one for details')
        + row('i_infra', 'Gulf oil, gas & water', dot(SITE_T.energy.hex), refCt('iran', R => R.infra.length), 'Offshore rigs, petroleum facilities and desalination plants')
        + row('i_pipes', 'Pipelines', lsw('#facc15'), refCt('iran', R => R.pipes.length), 'Existing (solid) and proposed (faint) gas and oil pipelines, Persian Gulf and Caspian')
        + row('i_mines', 'Reported minefields', dot('#ff483a'), refCt('iran', R => R.mines.length), 'Areas S2 marks as mined by the IRGC Navy')
        + `<div class="pinkey">${['nuclear', 'missile', 'air', 'ad', 'naval', 'bunker', 'ammo', 'energy', 'ground'].map(k => `<span><i class="sdot" style="background:${SITE_T[k].hex}"></i>${SITE_T[k].lbl}</span>`).join('')}</div>`)
      + skySection()
      + libSection()
      + section('iabout', 'Source', `<div class="lnote">S2 Underground Common Intelligence Picture, a volunteer OSINT map maintained by hand. Entries often rest on a single social-media post and are not independently verified. Licensed CC BY-NC-SA 4.0.</div>`, false);
    return;
  }
  if (S.theatre === 'cuba') {
    const col = k => CUBA.sites ? CUBA.sites.filter(s => s.side === k).length : '';
    $('#layerList').innerHTML = presetBar() + '<div class="custhead">Customize</div>' + section('cu', 'On the map',
      row('cu_strike', 'US strike', `<img class="pinsw" src="${badgeUri('strike', 'blast', '')}" alt="">`, '', 'The Port of Havana shipyard hit on 28 December')
      + row('cu_pins', 'Reports by place', dot('#ff6b5e'), '', 'Reports pinned to the place they name; click a pin to filter')
      + (CUBA.map && CUBA.map.pins.length ? row('cu_map', 'Port of Havana pins', `<img class="pinsw" src="${CUBA.map.icons[0][0]}" alt="">`, CUBA.map.pins.length, 'Damaged warehouses and sea drones, from the THETI Mapping volunteer map. They appear when you zoom in on the port') : '')
      + row('cu_faa', 'US flight ban area', lsw(CU_AMBER), '', 'The area the FAA closed to US airlines, shown until its notice runs out')
      + row('cu_sites', 'Bases and sites', multi([CU_SIDE.cu[1], CU_SIDE.us[1]]), CUBA.sites ? CUBA.sites.filter(cuSiteOn).length : '', 'Red: Cuban sites. Blue: US bases. A ring marks US ships and units at the exact place news reports last put them')
      + (heatTab() ? row('fires', 'Fires and heat', dot('#ffd60a'), '', 'NASA satellite detections, last 48 hours') : ''))
      + skySection()
      + section('cul', 'Labels', `<div class="lnote"><b style="color:${CU_REL.confirmed.hex}">Confirmed</b>: the named source was opened and says so.</div><div class="lnote"><b style="color:${CU_REL.reported.hex}">One report</b>: a single named source, not confirmed.</div><div class="lnote"><b style="color:${CU_REL.news.hex}">Headline</b>: straight from the outlet, not checked.</div>`)
      + section('cus', 'Sources', '<div class="lnote">Event log: <a href="https://cubasitrep.com/log" target="_blank" rel="noopener">Cuba Sitrep</a>, linked to the original source. Headlines: BBC, France 24, Al Jazeera, NPR, CBS, UN News, The Guardian and the World news feed. Sites: CSIS, DoD. Collected about every 15 minutes. The strike facts and the FAA flight ban are checked by hand. Not for travel or safety decisions.</div>', false);
    return;
  }
  if (S.theatre === 'news') {
    $('#layerList').innerHTML = section('news', 'About', ''
      + `<div class="lnote">Checked every 30 minutes and pinned to the place each story names. Dots are sized by the number of stories; click one to filter. These outlets move fast and have their own slant, so check the original reporting before you rely on a story.</div>`) + skySection();
    return;
  }
  if (warsOn()) { $('#layerList').innerHTML = WARS.switches() + skySection(false); return; }
  if (S.theatre === 'world') {
    const c = k => (INC.w || []).filter(a => a.c === k).length;
    $('#layerList').innerHTML = presetBar() + '<div class="custhead">Customize</div>' + section('wmap', 'On the map',
      row('w_ctry', 'Colour countries', multi(['#b3262e', '#f39a3a', '#e8ecef', '#1f9e8a']), (DEM.codes || []).length || '', 'Shade Europe, the US and Canada by the measure picked in the Countries tab. Off: countries stay clickable without colour')
      + row('w_news', 'Top news', `<span class="pinsw"><i class="sdot" style="background:#112242;box-shadow:0 0 0 2px #e9c46f"></i></span>`, (NEWS.places || []).length || '', 'The biggest stories whose source names an exact place, such as an airport, a port or a small town. Click a pin to filter')
      + row('w_wire', 'S2 Wire reports', `<img class="pinsw" src="${WIRE_ICON}" alt="">`, wireOnMap().length || '', 'Paragraphs from the last 7 days that name an exact place. The rest stay in the briefing')
      + row('w_inc', 'Incidents', dot('#ff483a'), (INC.w || []).length || '', 'Attacks, violent crime and unrest in Europe, the US and elsewhere, logged by S2 Underground')
      + row('na_bwt', 'US–Canada border waits', dot('#34c759'), (NA.border || []).length || '', 'Green under 20 min, amber 20–45, red over 45'))
      + liSection()
      + CAMS.section()
      + skySection()
      + section('winc', 'Incident types', Object.entries(W_T).filter(([k]) => c(k)).map(([k, t]) => row('wc_' + k, t.lbl, dot(t.hex), c(k))).join('')
        + '<div class="lnote">Ukraine war strikes are left out here; they are in the Ukraine view. US locations are rounded to about 100 m and no names or addresses are shown.</div>', false)
      + section('wus', 'US infrastructure',
        row('us_pow', 'Power plants, 100 MW+', multi([FUEL['natural gas'], FUEL.coal, FUEL.nuclear, FUEL.hydroelectric]), refCt('us', R => R.plants.length), 'US Energy Information Administration. Sized by capacity, coloured by fuel')
        + row('us_grid', 'High-voltage grid', multi(['#ffe08a', '#ffb02e', '#ff7ad9']), refCt('us', R => R.tx.length), 'Transmission lines of 345 kV and above; substations appear as you zoom in (HIFLD)')
        + row('us_pipe', 'Pipelines', multi(['#fb7185', '#f59e0b']), refCt('us', R => R.pipes.length), 'Petroleum products (rose) and natural gas liquids (amber), HIFLD')
        + row('us_mil', 'Military installations', dot('#86efac'), refCt('us', R => R.mil.length), 'Bases, ranges and training areas, Department of Defense (MIRTA)'), false)
      + section('wglob', 'Global',
        row('w_cab', 'Submarine internet cables', lsw('#38bdf8'), refCt('world', R => R.cables.length), 'Cable routes; landing stations appear as you zoom in')
        + row('w_pla', 'China · PLA sites', multi([SITE_T.missile.hex, SITE_T.air.hex, SITE_T.ground.hex]), refCt('world', R => R.pla.length), 'Airbases, missile silos, mobile ICBM storage, naval bases (S2 Underground)')
        + row('w_sau', 'Saudi Arabia · sites', multi([SITE_T.air.hex, SITE_T.energy.hex, SITE_T.ground.hex]), refCt('world', R => R.sau.length), 'Military and strategic sites (S2 Underground)'), false)
      + libSection()
      + section('wabout', 'Sources', `<div class="lnote">Briefing: White House presidential actions, documents signed by the President (Federal Register) and the Prime Minister of Canada. Incidents and the China and Saudi sites: S2 Underground's Common Intelligence Picture, hand-logged OSINT, not independently verified (CC BY-NC-SA 4.0). Infrastructure: EIA, HIFLD and DoD public data. Countries: Eurostat, the UN Population Division and Wikipedia's lists of current leaders and ruling parties.</div>`, false);
    return;
  }
  if (S.theatre === 'eu') {
    $('#layerList').innerHTML = section('eu', 'About this view', `<div class="lnote">Switch between <b>Demographics</b> and <b>Who governs</b> above the list. Demographics colours each country by the measure you pick; drag the year slider or press play to watch it change since 1960.</div><div class="lnote">Figures are official statistics: Eurostat for EU and EFTA countries, the UN Population Division (published through the World Bank) for the rest. Who governs comes from Wikidata, cross-checked against current office-holders, refreshed every 6 hours.</div>`);
    return;
  }
  if (S.theatre === 'na') {
    $('#layerList').innerHTML = section('na', 'Layers',
      row('na_gov', 'Governors & premiers', '<span class="pinsw"><span class="zsw"><i style="background:#e9151e"></i><i style="background:#003cba"></i><i style="background:#f58220"></i></span></span>', Object.keys(NA.regions || {}).length || '', 'Each state and province coloured by the governing party\'s official colour')
      + row('na_bwt', 'Border wait times', '<span class="pinsw"><i class="sdot" style="background:#34c759"></i></span>', (NA.border || []).length || '', 'US Customs and Border Protection, entering the US. Green under 20 min, amber 20–45, red over 45')
      + row('na_quake', 'Earthquakes (7 days)', '<span class="pinsw"><i class="sdot" style="background:#ffba3c"></i></span>', (NA.quakes || []).length || '', 'USGS, magnitude 2.5 and up. Sized by magnitude; bright if in the last 24 hours')
      + `<div class="lnote">The briefing merges White House presidential actions, documents signed by the President (Federal Register) and statements from the Prime Minister of Canada. Refreshed every 15 minutes.</div>`);
    return;
  }
  if (S.theatre === 'uk') {
    $('#layerList').innerHTML = section('uk', 'Layers',
      row('asylum', 'Ethnicity by council', '<span class="pinsw"><span class="zsw"><i style="background:#2c5e7a"></i><i style="background:#348c92"></i><i style="background:#8cc46e"></i><i style="background:#f6ce58"></i></span></span>', (ASY.all || []).length || '', 'Census 2021, ONS table TS021')
      + `<div class="lnote">White British share of residents by council, Census 2021 (England and Wales). Click a council for its full ethnic-group breakdown.</div>`) + skySection();
    return;
  }
  const n = c => events.filter(e => e.cat === c).length, evIc = events[0] && events[0].ic;
  const dotSw = '<span class="pinsw"><span class="dots"><i style="background:#a52714"></i><i style="background:#01579b"></i></span></span>';
  const unitIc = (units.find(u => u.ic) || {}).ic, plIc = (places.find(p => p.type === 'Bridge' && p.ic) || {}).ic;
  const u1 = units.filter(u => u.id < 1e7), u2 = units.filter(u => u.id >= 1e7);
  let terr = '';
  for (const g of Object.keys(ZONE_G)) {
    const zs = zones.filter(z => z.g === g); if (!zs.length) continue;
    const cols = [...new Set(zs.map(z => z.col))];
    terr += row('z_' + g, ZONE_G[g].lbl, `<span class="zsw">${cols.slice(0, 4).map(c => `<i style="background:${c}"></i>`).join('')}</span>`, zs.length, ZONE_G[g].desc);
  }
  $('#layerList').innerHTML =
    section('rep', 'Reports',
      row('strike', 'Strikes', `<img class="pinsw" src="${pinUri('strike', 'missile')}" alt="">`, n('strike'), 'Drone, missile, glide bomb and artillery strikes')
      + row('ground', 'Ground actions', `<img class="pinsw" src="${pinUri('ground', 'flag')}" alt="">`, n('ground'), 'Captures, advances and assaults')
      + row('other', 'Other reports', `<img class="pinsw" src="${pinUri('other', 'eye')}" alt="">`, n('other'))
      + row('geo', 'Geolocations', `<img class="pinsw badge" src="${badgeUri('strike', 'drone', 'ru')}" alt="">`, (D.geos || []).length, 'UA Control Map, last ~30 days. Outer ring: red on a Russian-held position, blue on a Ukrainian-held one')
      + row('archive', 'Older geolocations', `<img class="pinsw badge" src="${badgeUri('other', 'eye', 'ua')}" alt="">`, S.archiveCount ? S.archiveCount.toLocaleString() : '20k', 'Jan–Nov 2026, loads on demand')
      + `<div class="pinkey">${[['strike', 'drone', 'Drone'], ['strike', 'missile', 'Missile'], ['strike', 'bomb', 'Glide bomb'], ['strike', 'artillery', 'Artillery'], ['ground', 'flag', 'Ground'], ['other', 'eye', 'Report']].map(([c, g, l]) => `<span><img src="${pinUri(c, g)}" alt="">${l}</span>`).join('')}</div>`
      + '<div class="lnote">Pins: reports. Round badges: geolocations (ring red on Russian-held ground, blue on Ukrainian). A halo marks the last 3 days.</div>')
    + section('front', 'Front & territory', row('front', 'Front line', '<span class="pinsw"><i class="lsw" style="background:#ff483a;height:3px;box-shadow:0 0 6px #ff483a"></i></span>', '', 'Estimated extent of the solid Russian front') + terr)
    + section('forces', 'Forces & places',
      row('belt', 'Fortress belt', '<span class="pinsw"><i class="ring"></i></span>', BELT.length, 'Sloviansk, Kramatorsk, Druzhkivka, Kostiantynivka')
      + row('unit', 'Units & battalions', imgSw(unitIc), u1.length, 'Shown with their own insignia')
      + row('unit2', 'More units', imgSw((u2.find(u => u.ic) || {}).ic), u2.length, 'From the UA Control Map. Appear when you zoom in')
      + row('infra', 'Infrastructure', imgSw(plIc), places.length, 'Bridges, substations, airbases, ports, rail'), false)
    + section('lines', 'Lines',
      row('lines', 'Rail & infrastructure lines', '<span class="pinsw"><i class="lsw" style="background:#ffd600"></i></span>', '')
      + row('forts', 'Fortification lines', '<span class="pinsw"><i class="lsw" style="background:#ffff8d"></i></span>', '', 'Trenches, wire and anti-tank lines. Zoom in to see them'), false)
    + skySection();
}
$('#layerList').addEventListener('click', e => { const b = e.target.closest('#asyMode button'); if (b && b.dataset.m !== S.asyMode) setAsyMode(b.dataset.m); });
$('#layerList').addEventListener('toggle', e => { const d = e.target.closest('details.lsec'); if (d) { OPEN[d.dataset.sec] = d.open; try { localStorage.setItem('vantage.sections', JSON.stringify(OPEN)); } catch (_) {} } }, true);
$('#layerList').addEventListener('click', e => { const pr = e.target.closest('[data-preset]'); if (pr) { applyPreset(pr.dataset.preset); return; } const go = e.target.closest('[data-camgo]'); if (go) { const a = CAMS.go(go.dataset.camgo); if (ready && a) { if (matchMedia('(max-width:900px)').matches) setPanel(false); M.map.gl.flyTo({center: [a[0], a[1]], zoom: a[2], duration: 1800}); } return; } const b = e.target.closest('.lrow[data-k]'); if (b) toggleLayer(b.dataset.k); });
$('#dock').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) toggleLayer(b.dataset.k); });
function toggleLayer(k) {
  S.layers[k] = !lOn(k);
  try { localStorage.setItem('vantage.layers.v6', JSON.stringify(S.layers)); } catch (_) {}
  renderLayers();
  if (k === 'archive' && S.layers.archive) loadArchive();
  if (k === 'asylum') $('#asyLegend').hidden = !S.layers.asylum;
  if (['fires', 'air', 'mil', 'gps', 'net', 'borders', 'sea', 'nota', 'bases'].includes(k)) liveToggle(k);
  if (/^li(_|$)/.test(k)) liToggle();
  if (k === 'cam') CAMS.toggle();
  if (k.startsWith('n_')) { renderLayers(); }
  if (k.startsWith('na_') || k.startsWith('w_')) { renderLayers(); }
  if (k === 'w_ctry') { demLegend(); renderDock(); toast(S.layers.w_ctry ? 'Country colours on' : 'Country colours off', 1600); }
  if (S.layers[k] && ['w_cab', 'w_pla', 'w_sau'].includes(k)) loadRef('world');
  if (S.layers[k] && k.startsWith('us_')) loadRef('us');
  if (/^(i_|wc_|us_)/.test(k)) renderLayers();
  if (ready && (k.startsWith('w_') || k === 'borders' || k === 'asylum' || k.startsWith('z_') || k === 'forts' || k === 'lines' || k === 'belt' || k === 'front')) M.renderStatic();
  if (ready && /^(i_|wc_|us_)/.test(k)) M.draw();
  if (ready && (k === 'w_wire' || k === 'w_news')) M.draw();
  refresh();
}

/* ---------- panel tabs & date menu ---------- */
function setPane(p) {
  if ((p === 'countries' && (S.theatre !== 'world' || warsOn())) || (p === 'layers' && S.theatre === 'news')) p = 'feed';
  S.pane = p; document.body.dataset.pane = p; if (!wall()) try { localStorage.setItem('vantage.pane', p); } catch (_) {}
  document.querySelectorAll('.ptabs [data-p]').forEach(b => { b.classList.toggle('on', b.dataset.p === p); b.setAttribute('aria-selected', b.dataset.p === p); });
  $('#paneLayers').hidden = p !== 'layers'; $('#feed').hidden = p === 'layers'; $('#feedbar').hidden = p !== 'feed';
  document.querySelectorAll('.tctl').forEach(e => e.classList.toggle('paneoff', p === 'layers'));
  if (typeof euControls === 'function' && ready) { S.feedLimit = 120; refresh(); }
}
$('.ptabs').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) setPane(b.dataset.p); });
const WHEN_LBL = {today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'This month', year: 'This year', custom: 'Custom'};
function whenMenu(open) { $('#whenMenu').hidden = !open; $('#whenBtn').setAttribute('aria-expanded', open); }
$('#whenBtn').addEventListener('click', e => { e.stopPropagation(); whenMenu($('#whenMenu').hidden); });
$('#whenMenu').addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => whenMenu(false));
setPane((() => { try { return localStorage.getItem('vantage.pane') || 'feed'; } catch (_) { return 'feed'; } })());

/* ---------- detail ---------- */
const BRAND = {
  x: '<svg viewBox="0 0 24 24"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L1 2h6.4l4.4 5.8L18.9 2zm-1.1 18h1.7L6.3 3.9H4.5L17.8 20z"/></svg>',
  tg: '<svg viewBox="0 0 24 24"><path d="M21.9 4.3 18.7 19.4c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1-1 .2-1.5L20.6 2.8c.9-.3 1.6.2 1.3 1.5z"/></svg>',
  yt: '<svg viewBox="0 0 24 24"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9L15.5 12l-5.8 3.1z"/></svg>',
  link: '<svg viewBox="0 0 24 24" style="fill:none;stroke:currentColor;stroke-width:2"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
};
const ARROW = '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg>';
function srcCard(u, small) {
  const d = domain(u); let p = []; try { p = new URL(u).pathname.split('/').filter(Boolean); } catch (_) {}
  const s = d === 'x.com' || d === 'twitter.com' ? {k: 'x', name: 'View post on X', who: p[0] ? '@' + p[0] : d}
    : d === 't.me' ? {k: 'tg', name: 'Open in Telegram', who: p[0] ? '@' + p[0] + (p[1] ? ' · post ' + p[1] : '') : d}
    : d.endsWith('youtube.com') || d === 'youtu.be' ? {k: 'yt', name: 'Watch on YouTube', who: d} : {k: 'link', name: 'Open source', who: d};
  return `<a class="cta${small ? ' sm' : ''}" href="${escU(u)}" target="_blank" rel="noopener noreferrer"><span class="pi ${s.k}">${BRAND[s.k]}</span><span class="ct"><b>${esc(s.name)}</b><small>${esc(s.who)}</small></span>${ARROW}</a>`;
}
function splitTitle(s) {
  s = (s || '').trim(); if (s.length <= 110) return {t: s, rest: ''};
  const m = s.slice(40).search(/[.!?]\s/);
  return m >= 0 && m + 41 <= 160 ? {t: s.slice(0, m + 41).trim(), rest: s.slice(m + 41).trim()} : {t: s, rest: ''};
}
function select(id, fly) {
  const x = byId.get(id); if (!x) return;
  S.selected = id;
  if (ready) { M.restyle(); if (fly && !(S.theatre === 'iran' && x.kind === 'news')) M.flyTo(x); }   // Iran headlines have no exact spot
  document.querySelectorAll('.item.sel').forEach(n => n.classList.remove('sel'));
  const it = document.querySelector(`.item[data-id="${id}"]`);
  if (it) { it.classList.add('sel'); const f = $('#feed'), top = it.offsetTop - f.offsetTop; if (top < f.scrollTop || top + it.offsetHeight > f.scrollTop + f.clientHeight) f.scrollTo({top: top - 40, behavior: 'smooth'}); }
  renderDetail(x);
}
const RAMP_P = [0, 8, 17, 33, 58, 100];
function markLegend(r) {
  const m = $('#asyMark'); if (!m) return;
  if (r === null || r === undefined) { m.hidden = true; return; }
  const RAMP = ASY_MODES[S.asyMode].stops.map((s, i) => [s, RAMP_P[i]]);
  let p = 100; for (let i = 0; i < RAMP.length - 1; i++) { const [a, pa] = RAMP[i], [b, pb] = RAMP[i + 1]; if (r <= b) { p = pa + (pb - pa) * (r - a) / (b - a); break; } }
  p = Math.max(0, Math.min(100, p)); m.hidden = false; m.style.left = p + '%'; m.style.setProperty('--p', Math.round(p)); m.querySelector('b').textContent = r.toFixed(1);
}
const URLS = s => (s.match(/https?:\/\/[^\s<>"']+/g) || []).slice(0, 3);
/* the detail panel has room for context: related items around the one you opened */
const kmBetween = (a, b) => { const R_ = 6371, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lng - a.lng) * Math.PI / 180, q = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) ** 2; return 2 * R_ * Math.asin(Math.sqrt(q)); };
function relRow(y, col, meta) { return `<button class="rel" data-rel="${y.id}"><i style="background:${col}"></i><span><b>${esc(itemTitle(y))}</b><small>${esc(meta)}</small></span></button>`; }
function relatedHTML(x) {
  let rows = [], head = '';
  const T = dayNum(todayISO);
  if (x.kind === 'news' && x.places && x.places[0]) {
    const p = x.places[0], k = p.k || p.iso;
    rows = (NEWS.items || []).filter(n => n.id !== x.id && n.places.some(q => (q.k || q.iso) === k)).slice(0, 6).map(n => relRow(n, '#e9c46f', ago(n.at || n.seen)));
    head = 'More about ' + p.name;
  } else if (x.kind === 'inc') {
    const pool = x.r === 'ir' ? INC.ir : INC.w, near = (pool || []).filter(y => y.id !== x.id && y.dn != null && y.dn > T - 45 && kmBetween(x, y) < (x.r === 'ir' ? 60 : 80));
    rows = near.slice(0, 6).map(y => relRow(y, incT(y).hex, `${fmtDate(y.date)} · ${y.t} · ${Math.round(kmBetween(x, y))} km away`));
    head = 'Nearby, last 45 days';
  } else if (x.kind === 'wire') {
    rows = (WIRE.items || []).filter(y => y.id !== x.id && y.place.toLowerCase() === x.place.toLowerCase()).slice(0, 5).map(y => relRow(y, '#e9c46f', y.rep.title));
    head = 'Earlier Wire on ' + x.place;
  } else if (x.kind === 'event') {
    rows = events.filter(y => y.id !== x.id && y.dn != null && x.dn != null && Math.abs(y.dn - x.dn) <= 7 && kmBetween(x, y) < 20).sort((a, b) => b.dn - a.dn).slice(0, 6).map(y => relRow(y, REP[y.cat].c, `${fmtDate(y.date)} · ${catLabel(y)} · ${Math.round(kmBetween(x, y))} km`));
    head = 'Nearby that week';
  } else if (x.kind === 'brief') {
    rows = (NA.brief || []).filter(y => y.id !== x.id && y.src_ === x.src_).slice(0, 5).map(y => relRow(y, BRIEF_SRC[y.src_].c, ago(y.at)));
    head = 'Also from ' + BRIEF_SRC[x.src_].lbl;
  }
  return rows.length ? `<div class="dsec">${esc(head)}</div><div class="rels">${rows.join('')}</div>` : '';
}
/* Recent satellite photos (satphoto.js): for reports of something that leaves a mark on the ground, and only when the source
   gives a place. A town is not an exact spot, so its photo carries no ring and says so. */
const SAT_MARK = /\b(air ?strikes?|strikes?|struck|hit|missiles?|drones?|bomb\w*|shell(ed|ing)|blasts?|explo\w+|fires?|blaze|burn\w*|destroy\w*|damag\w*|collaps\w*|flood\w*|landslide|crash\w*|derail\w*)\b/i;
function satSpot(x) {
  const o = {id: x.id, lat: x.lat, lng: x.lng, date: x.date || null, what: 'event', ring: 300, title: x.n};
  if (x.kind === 'fire') return {...o, date: isoOf(Math.floor(Date.parse(x.at) / 864e5)), at: x.at, what: 'detection', ring: 375, title: 'Heat detected', note: 'The ring is the 375 m area the heat sensor reads.'};
  if (x.kind === 'event') return {...o, what: x.cat === 'strike' ? 'strike' : 'report', title: splitTitle(x.n).t, note: x.src === 'uacm' ? 'Spot geolocated by UA Control Map.' : 'Spot placed by hand on the source map, so it can be off.'};
  if (x.kind === 'inc') return {...o, note: 'Spot placed by hand by S2 Underground, so it can be off.'};
  if (x.kind === 'custrike') return {...o, what: 'strike', at: x.hit};
  const p = (x.kind === 'news' || x.kind === 'wire' || x.kind === 'cuba') && x.placed && SAT_MARK.test(x.kind === 'wire' ? x.text : x.n);
  if (!p) return null;
  const place = x.loc ? x.loc.n : x.p ? x.p[0] : x.n;
  return {...o, what: 'report', place};
}
function renderDetail(x) {
  const orig = x;
  if (x.kind !== 'ac') LIVE.sel = null; if (x.kind !== 'ship') SEA.sel = null; if (x.kind !== 'ac' && x.kind !== 'ship') SKY.follow = false;
  const src = SRC[x.src] || SRC.main;
  let tag, hero = '', title = '', body = '';
  if (x.kind === 'event') {
    tag = catLabel(x);
    const sp = splitTitle(x.n); title = sp.t; body = [sp.rest, x.d].filter(Boolean).join('\n\n');
    if (x.side && SIDE[x.side]) body = (body ? body + '\n\n' : '') + SIDE[x.side] + '.';
    if (x.date) {
      const d = new Date(x.date + 'T12:00:00'), ago = dayNum(todayISO) - x.dn;
      hero = `<div class="dhero"><img class="dsym" src="${x.src === 'uacm' ? badgeUri(x.cat, glyphOf(x), x.side) : pinUri(x.cat, glyphOf(x))}" alt=""><div class="dday">${d.getDate()}</div><div><div class="dmon">${d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${d.toLocaleDateString('en-GB', {weekday: 'long'})} · ${ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : ago + ' days ago'}</div></div></div>`;
    } else hero = `<div class="dhero und"><div class="dday">Undated</div><div><div class="dwk">No date given on the source map</div></div></div>`;
  } else if (x.kind === 'unit') {
    tag = 'Unit';
    const [w, h] = iconSize(x.ic, 64);
    hero = `<div class="dhero">${x.ic ? `<img src="${iconUri(x.ic)}" width="${w}" height="${h}" alt="">` : ''}<div><div class="dmon">${esc(x.n)}</div><div class="dwk">${x.side === 'ua' ? 'Ukrainian unit' : x.side === 'ru' ? 'Russian unit' : 'Unit'} · last sighted here</div></div></div>`;
    const lastLinks = URLS(x.last || '');
    body = [x.sub, x.num ? 'Military unit number: ' + x.num : '', x.last ? 'Last known location: ' + x.last.replace(/https?:\/\/\S+/g, '').trim() : ''].filter(Boolean).join('\n');
    x = {...x, l: lastLinks};
  } else if (x.kind === 'asylum') {
    tag = 'Census 2021';
    hero = `<div class="dhero stat"><div class="dmon">${esc(x.n)}</div><div class="srow"><div class="big"><i class="key" style="background:rgb(${ASY.color(x.wb).slice(0, 3).join(',')})"></i>${x.wb.toFixed(1)}%</div><div class="dwk">of residents are White British</div></div><div class="srow"><div class="big sm">${Math.round(x.pop).toLocaleString()}</div><div class="dwk">residents · #${ASY.list.indexOf(orig) + 1} of ${ASY.list.length} by White British share</div></div></div>`;
    markLegend(x.wb);
    body = '';
    x = {...x, _bars: `<div class="dsec">Ethnic groups</div><div class="bars">${x.parts.map(([l, v, p]) => `<div class="bar"><span>${l}</span><b>${p.toFixed(1)}% · ${Math.round(v).toLocaleString()}</b><i style="width:${p}%"></i></div>`).join('')}</div>
      <div class="srcl">Census 2021 · ONS TS021 · England and Wales</div>`};
  } else if (x.kind === 'fire') {
    tag = 'Heat detected';
    const d = new Date(x.at), hrs = Math.round((Date.now() - d) / 36e5);
    hero = `<div class="dhero"><div class="dday">${d.getUTCDate()}</div><div><div class="dmon">${d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'})}</div><div class="dwk">${d.toISOString().slice(11, 16)} UTC · ${hrs < 1 ? 'within the hour' : hrs + ' h ago'}</div></div></div>`;
    title = `${x.frp} MW fire radiative power`;
    body = `${x.sat === 'N' ? 'Suomi NPP' : x.sat === '1' || x.sat === 'N20' ? 'NOAA-20' : x.sat === 'N21' ? 'NOAA-21' : x.sat} satellite (VIIRS), ${x.dn_ === 'N' ? 'night' : 'day'} pass, ${x.conf === 'h' ? 'high' : 'nominal'} confidence.`;
  } else if (LV_KIND[x.kind]) {
    const g = LV_KIND[x.kind](x); tag = g.tag; hero = g.hero; title = g.title || ''; body = g.body || '';
    x = {...x, l: [], img: [], _bars: g.bars, _col: g.col, _chips: ''};
  } else if (x.kind === 'net') {
    const o = x.o; tag = 'Internet outage';
    hero = `<div class="dhero"><div class="dday" style="font-size:34px">${o.ev.length}</div><div><div class="dmon">${esc(o.name)}</div><div class="dwk">outage signal${o.ev.length > 1 ? 's' : ''} in the last 24 hours</div></div></div>`;
    x = {...x, _bars: `<div class="bars">${o.ev.slice(0, 8).map(e => `<div class="bar"><span>${esc({'ping-slash24': 'Active probing', bgp: 'Routing (BGP)', 'merit-nt': 'Telescope traffic', gtr: 'Google traffic'}[e.datasource] || e.datasource)}</span><b>${new Date(e.start * 1000).toUTCString().slice(5, 22)} · ${e.duration < 3600 ? Math.max(1, Math.round(e.duration / 60)) + ' min' : Math.round(e.duration / 3600) + ' h'}</b><i style="width:0"></i></div>`).join('')}</div>
      <a class="cta" href="https://ioda.inetintel.cc.gatech.edu/country/${esc(o.cc)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>Open the IODA dashboard</b><small>Georgia Tech Internet Outage Detection</small></span>${ARROW}</a>`};
  } else if (x.kind === 'gps') {
    const o = x.o; tag = 'GPS interference';
    hero = `<div class="dhero"><div class="dday" style="font-size:38px">${Math.round(o.pct)}%</div><div><div class="dmon">of aircraft degraded</div><div class="dwk">${o.bad} of ${o.n} aircraft in this 1° square</div></div></div>`;
    body = 'Aircraft broadcast how accurate their GPS position is. When many in one area report poor accuracy at once, it usually means jamming or spoofing. Based only on aircraft currently loaded on the map.';
  } else if (x.kind === 'inc') {
    tag = x.t;
    const ago_ = x.dn !== null ? dayNum(todayISO) - x.dn : null;
    const icI = INC.ic ? (x._ic || s2Icon(x.s === 'dto' ? 'usk' : x.s, x.s === 'dto' ? 'ChemicalWeaponsAttack' : x.tr)) : null, icH = icI ? `<img class="dsym" src="${INC.ic.icons[icI[0]].u}" alt="">` : `<span class="dsym dot" style="background:${incT(x).hex}"></span>`;
    hero = x.date ? `<div class="dhero">${icH}<div class="dday">${new Date(x.date + 'T12:00:00').getDate()}</div><div><div class="dmon">${new Date(x.date + 'T12:00:00').toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${REGION[x.r]} · ${ago_ === 0 ? 'today' : ago_ === 1 ? 'yesterday' : ago_ + ' days ago'}</div></div></div>`
      : `<div class="dhero und">${icH}<div class="dday">Date unclear</div><div><div class="dwk">${x.dx ? `Entered as ${esc(fmtLong(x.dx))}, which hasn't happened yet: likely a typo at the source` : 'No date given by the source'}</div></div></div>`;
    title = x.n !== x.t ? x.n : ''; body = x.o && x.o.replace(/\.$/, '') !== x.n ? x.o : ''; if (x.nm && /^warning\b/i.test(x.nm)) body = (body ? body + '\n\n' : '') + 'UKMTO ' + x.nm.toLowerCase() + '.';
    if (x.dt) body = (body ? body + '\n\n' : '') + `S2 entered this as ${fmtLong(x.dt)}. The post it links to is a month older, so the month is corrected here.`;
    const CL = {civilian: 'Civilians', friendly: 'Friendly', enemy: 'Enemy', neutral: 'Neutral', unknown: 'Unknown'};
    const cas = Object.entries(x.cas || {});
    x = {...x, l: x.u || [], img: [], _bars: (cas.length ? `<div class="dsec">Reported casualties</div><div class="wxgrid">${cas.map(([g, [k, w]]) => `<div><span>${CL[g] || g}</span><b>${k} killed</b><small>${w} wounded</small></div>`).join('')}</div>` : '')
      + `<div class="kv">${x.pts > 1 ? `<div><span>Impact points</span><b>${x.pts} within 2 km, shown as one</b></div>` : ''}${x.m ? `<div><span>Motive (S2's label)</span><b>${esc(x.m)}</b></div>` : ''}<div><span>Tracker</span><b>${{irk: 'Iran kinetic events', euk: 'Kinetic activity · Europe', ock: 'Kinetic activity · outside the US', usk: 'Kinetic activity · United States', cct: 'Cultural crime tracker'}[x.s]}</b></div>${x.by ? `<div><span>Reported by</span><b>${esc(x.by)}</b></div>` : ''}</div>`
      + `<p class="ddesc"><small>Logged by hand by S2 Underground from open sources, often a single post; not independently verified. Casualty groups use S2's own labels.${x.r === 'us' ? ' Location rounded to about 100 m; addresses and names are not shown.' : ''} CC BY-NC-SA 4.0.</small></p>`};
  } else if (x.kind === 'wire' || x.kind === 'wirerep') {
    const r = x.kind === 'wire' ? x.rep : x, d = new Date(r.d + 'T12:00:00');
    tag = 'S2 Wire';
    hero = `<div class="dhero"><img class="dsym" src="${WIRE_ICON}" alt=""><div class="dday">${d.getDate()}</div><div><div class="dmon">${d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${esc(r.z)}Z · ${esc((r.prio || '').toLowerCase() || 'report')}${x.kind === 'wire' ? ' · ' + esc(x.place) : ''}</div></div></div>`;
    if (x.kind === 'wire') {
      title = x.place; body = x.text;
      x = {...x, l: [], img: [], _bars: (x.loc ? `<div class="kv"><div><span>Pinned at</span><b>${esc(x.loc.n)}</b></div></div>` : '') + (x.cmt ? `<div class="acmt"><span>Analyst comment</span>${esc(x.cmt).replace(/\n\n/g, '<br><br>')}</div>` : '')
        + `<div class="dsec">Report headline</div><p class="ddesc bluf">${esc((r.blufS || r.bluf))}</p>`
        + `<a class="cta" href="${escU(r.url)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>Read the full Wire</b><small>${esc(r.title)} · S2 Underground</small></span>${ARROW}</a>`};
    } else {
      title = (x.blufS || x.bluf);
      x = {...x, l: [], img: [], _bars: `<div class="dsec">In this report</div><div class="wlist">${r.items.map((it, j) => { const w = (WIRE.items || []).find(y => y.rep === r && y.place === it.place && y.text === it.text); return `<button data-wire="${w ? w.id : ''}"><b>${esc(it.place)}</b><span>${esc(wireSnip(it.text, 110))}</span></button>`; }).join('')}</div>`
        + (r.comment ? `<div class="acmt"><span>Analyst comment</span>${esc(wireSnip(r.comment, 600))}</div>` : '')
        + `<a class="cta" href="${escU(r.url)}" target="_blank" rel="noopener noreferrer"><span class="pi link">${BRAND.link}</span><span class="ct"><b>Read the full Wire</b><small>S2 Underground · Obsidian</small></span>${ARROW}</a>`};
    }
  } else if (x.kind === 'ref') {
    tag = x.tag;
    hero = `<div class="dhero">${x.ic && INC.ic ? `<img class="dsym" src="${INC.ic.icons[x.ic[0]].u}" alt="">` : `<span class="zbig" style="background:${x.col}"></span>`}<div><div class="dmon">${esc(x.n || x.tag)}</div><div class="dwk">${esc(x.sub || '')}</div></div></div>`;
    body = {site: x.src === 's2' ? 'Location and type as mapped by S2 Underground from open sources. Not independently verified.' : '', plant: 'Generating capacity from the US Energy Information Administration (EIA-860). Plants of 100 MW and more.', sub: 'Substations of 345 kV and above, from HIFLD public data.', tx: 'High-voltage lines of 345 kV and above, from HIFLD public data.', pipe: x.src === 's2' ? 'Existing and proposed pipelines around the Persian Gulf and Caspian Sea.' : 'From HIFLD public data. Routes are approximate at this zoom.', mil: 'Military installations, ranges and training areas reported by the Department of Defense (MIRTA). Pinned at the centre of the site.', cable: 'Route of a submarine telecommunications cable. Routes are schematic.', landing: 'Where a submarine cable comes ashore.', mine: 'Area S2 Underground marks as mined by the IRGC Navy. An estimate, not an official chart.'}[x.rk] || '';
    x = {...x, l: x.u ? [x.u] : [], img: []};
  } else if (x.kind === 'wx') {
    tag = 'Weather';
    if (x.loading) { hero = '<div class="dhero"><div class="dwk">Fetching the forecast…</div></div>'; }
    else if (x.err || !x.w || !x.w.current) { hero = '<div class="dhero"><div class="dwk">Forecast unavailable for this spot right now.</div></div>'; }
    else {
      const c = x.w.current, [cond, ic] = WMO[c.weather_code] || ['—', ''], H = x.w.hourly;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], dir = dirs[Math.round(c.wind_direction_10m / 45) % 8];
      hero = `<div class="dhero wx"><div class="wxic">${ic}</div><div><div class="dday">${Math.round(c.temperature_2m)}°</div><div class="dmon">${esc(cond)}</div><div class="dwk">${esc(x.place || `${x.lat.toFixed(2)}, ${x.lng.toFixed(2)}`)} · feels ${Math.round(c.apparent_temperature)}°</div></div></div>`;
      const tmin = Math.min(...H.temperature_2m), tmax = Math.max(...H.temperature_2m), rng = Math.max(1, tmax - tmin);
      x = {...x, _bars: `<div class="wxgrid">
          <div><span>Wind</span><b>${Math.round(c.wind_speed_10m)} km/h ${dir}</b><small>gusts ${Math.round(c.wind_gusts_10m)}</small></div>
          <div><span>Humidity</span><b>${c.relative_humidity_2m}%</b><small>cloud ${c.cloud_cover}%</small></div>
          <div><span>Visibility</span><b>${c.visibility >= 1000 ? Math.round(c.visibility / 1000) + ' km' : c.visibility + ' m'}</b><small>precip ${c.precipitation} mm</small></div>
        </div>
        <div class="dsec">Next 24 hours</div>
        <div class="wxhours">${H.time.map((t, i) => i % 2 ? '' : `<div><small>${t.slice(11, 13)}h</small><i style="height:${18 + (H.temperature_2m[i] - tmin) / rng * 46}px"></i><b>${Math.round(H.temperature_2m[i])}°</b><em>${H.precipitation_probability[i] ?? 0}%</em></div>`).join('')}</div>
        <p class="ddesc">Forecast by Open-Meteo. Bars show temperature; percentages are the chance of rain.</p>`};
    }
  } else if (x.kind === 'news') {
    tag = 'News';
    const d = x.at ? new Date(x.at) : null;
    hero = d && !isNaN(d) ? `<div class="dhero"><div class="dday">${d.getDate()}</div><div><div class="dmon">${d.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</div><div class="dwk">${d.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})} · ${ago(x.at)}</div></div></div>` : '';
    title = x.t; body = x.d;
    const nimg = x.img;
    x = {...x, l: [], img: [], _bars: `${nimg ? `<img class="newsimg" src="${escU(nimg)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm">` : ''}
      <a class="cta" href="${escU(x.url)}" target="_blank" rel="noopener noreferrer"><span class="pi ${/(^|\.)x\.com|twitter\.com/.test(x.url) ? 'x' : 'link'}">${/(^|\.)x\.com|twitter\.com/.test(x.url) ? BRAND.x : BRAND.link}</span><span class="ct"><b>Read the full story</b><small>${esc(x.url.replace(/^https?:\/\//, ''))}</small></span>${ARROW}</a>
      <button class="more" data-read="${orig.id}">Who is behind this outlet: bias, leaning, funders</button>
      ${x.also ? `<div class="dsec">Also reported</div><div class="cufacts">${x.also.slice(0, 5).map(r => `<a href="${escU(r.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(r.o.slice(0, 2).join(', ') || (r.src === 'afpost' ? 'AF Post' : 'Disclose.tv'))}</span><b>${esc(wireSnip(r.t, 110))}</b></a>`).join('')}</div>` : ''}
      ${x.loc ? `<div class="kv"><div><span>Pinned at</span><b>${esc(x.loc.n)}</b></div></div>` : ''}
      ${x.places.length ? `<div class="dsec">Places mentioned</div><div class="dlinks">${x.places.map(p => `<button class="chip" data-place="${esc(p.k || p.iso)}">${esc(p.name)}</button>`).join('')}</div>` : ''}`};
  } else if (['ctry', 'fed', 'region', 'quake', 'bwt', 'brief'].includes(x.kind)) {
    const g = geoDetail(x); tag = g.tag; hero = g.hero; title = g.title || ''; body = g.body || '';
    x = {...x, l: [], img: [], _bars: g.bars + (x.verified ? `<p class="ddesc"><small>Corrected by hand while Wikidata catches up · <a href="${escU(x.verified)}" target="_blank" rel="noopener">source</a></small></p>` : ''), _chips: g.chips};
  } else if (isCu(x)) {
    const g = cubaDetail(x); tag = g.tag; hero = g.hero; title = g.title || ''; body = g.body || '';
    x = {...x, l: [], img: [], _bars: g.bars, _chips: g.chips};
  } else if (x.kind === 'belt') {
    tag = 'Fortress belt';
    hero = `<div class="dhero"><span class="beltbig"></span><div><div class="dmon">${esc(x.n)}</div><div class="dwk">Fortress belt city · key objective</div></div></div>`;
    body = 'One of the four fortified cities on Ukraine\'s main defensive line in Donetsk oblast: Sloviansk, Kramatorsk, Druzhkivka and Kostiantynivka. Highlighted by Vantage because these are major objectives; the outline is not from the source map.';
  } else if (x.kind === 'zone') {
    const G = ZONE_G[x.g]; tag = 'Territory';
    if (ZFLAG.has(x.flag)) {  // the DPR and LPR: their own flag, framed as self-proclaimed and unrecognised
      hero = `<div class="dhero stat"><div class="dctry"><img class="dflag" src="flags/${x.flag}.svg" alt="" decoding="sync" data-hide-on-error><div class="dmon">${esc(x.n)}</div></div><div class="dwk">Self-proclaimed · not recognised by Ukraine or the UN</div></div>`;
      body = 'The ground it held on 23 February 2022, the day before the full-scale invasion. Russian-held ground beyond this line was taken after that.';
    } else {
      hero = `<div class="dhero"><span class="zbig" style="background:${x.col}"></span><div><div class="dmon">${esc(G.lbl)}</div><div class="dwk">${esc(x.region)} sector</div></div></div>`;
      title = x.n; body = G.desc;
    }
  } else {
    tag = x.type || 'Place';
    hero = `<div class="dhero">${x.ic ? `<img src="${iconUri(x.ic)}" height="48" alt="">` : ''}<div><div class="dmon">${esc(x.n)}</div><div class="dwk">${esc(x.type)}${x.date ? ' · ' + fmtDate(x.date) : ''}</div></div></div>`;
    body = x.d || '';
  }
  const ll = `${x.lat.toFixed(4)}, ${x.lng.toFixed(4)}`, links = x.l || [], imgs = x.img || [], sat = satSpot(orig);
  $('#dTag').className = 'tag ' + (x.cat || x.kind); $('#dTag').style.cssText = x.kind === 'inc' || x.kind === 'ref' ? `--tc:${x.kind === 'inc' ? incT(x).hex : x.col}` : x.kind === 'event' && REP[x.cat] ? `--tc:${REP[x.cat].c}` : isCu(x) ? `--tc:${cuCol(x)}` : x._col ? `--tc:${x._col}` : ''; $('#dTag').textContent = tag;
  if (orig.id !== $('#dBody').dataset.id) { $('#dBody').scrollTop = 0; $('#dBody').dataset.id = orig.id; }   // a new item opens at its top
  $('#dBody').innerHTML = `${hero}
    ${title ? `<h2 class="dtitle">${esc(title)}</h2>` : ''}
    ${body ? `<p class="ddesc">${esc(body)}</p>` : ''}
    ${sat ? '<div class="dsec">Satellite photos</div><div id="satp"></div>' : ''}
    ${analysisHTML(orig)}
    ${x._bars || ''}
    ${links.length ? srcCard(links[0]) + links.slice(1).map(u => srcCard(u, true)).join('') : ''}
    ${relatedHTML(orig)}
    ${imgs.length ? `<div class="dimgs">${imgs.map(s => `<img src="${escU(s)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-err="rm">`).join('')}</div>` : ''}
    <div class="dfoot">
      <button class="chip mono" id="copyLL"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>${ll}</button>
      ${['event', 'inc', 'ref', 'fire', 'unit', 'infra', 'belt'].includes(x.kind) || ((x.kind === 'wire' || isCu(x)) && x.placed) ? `<a class="chip sat" href="https://browser.dataspace.copernicus.eu/?zoom=14&lat=${x.lat}&lng=${x.lng}&themeId=DEFAULT-THEME&datasetId=S2_L2A_CDAS&fromTime=${isoOf(dayNum(todayISO) - 30)}T00%3A00%3A00.000Z&toTime=${todayISO}T23%3A59%3A59.999Z&layerId=1_TRUE_COLOR" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M4 10l6-6 4 4-6 6zM14 14l6-6M9 15l-3 3 3 3 3-3M17 3l4 4"/></svg>${sat ? 'Copernicus Browser' : 'Latest satellite image'}</a>` : ''}
      <a class="chip" href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}" target="_blank" rel="noopener">Google Maps</a>
      ${x._chips != null ? x._chips : x.kind === 'asylum' ? `<a class="chip" href="https://www.ons.gov.uk/datasets/TS021/editions/2021/versions/3" target="_blank" rel="noopener">ONS Census data</a>` : x.kind === 'fire' ? `<a class="chip" href="https://firms.modaps.eosdis.nasa.gov/map/" target="_blank" rel="noopener">NASA FIRMS</a>` : x.kind === 'ac' || x.kind === 'net' || x.kind === 'gps' ? '' : x.kind === 'wire' || x.kind === 'wirerep' ? `<a class="chip" href="https://publish.obsidian.md/s2underground" target="_blank" rel="noopener">S2 GhostNotes</a>` : x.kind === 'inc' ? `<a class="chip" href="${REF_SRC.s2[1]}" target="_blank" rel="noopener">S2 Underground CIP</a>` : x.kind === 'ref' ? `<a class="chip" href="${REF_SRC[x.src][1]}" target="_blank" rel="noopener">${esc(REF_SRC[x.src][0])}</a>` : x.kind === 'wx' ? `<a class="chip" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>` : x.kind === 'asylum' ? `<a class="chip" href="https://www.gov.uk/government/statistical-data-sets/immigration-system-statistics-regional-and-local-authority-data" target="_blank" rel="noopener">Home Office data</a>` : `<a class="chip" href="${escU(src.url)}" target="_blank" rel="noopener" title="${esc(src.name)}">${x.src === 'uacm' ? 'UA Control Map' : 'Source map'}</a>`}
    </div>`;
  if (sat) SatPhotos.mount($('#satp'), sat, (lite => ({auto: !lite, lite}))(isPhone() || !!(navigator.connection || {}).saveData));   // on a phone it waits for a tap and reads the small pictures, since a sharp pair can be over 10 MB
  // long text folds to a few lines with a toggle, so the card stays compact
  document.querySelectorAll('#dBody p.ddesc').forEach(dd => { if (dd.textContent.length > 1100 && !dd.querySelector('small')) { dd.classList.add('clamp'); const b = document.createElement('button'); b.className = 'more'; b.textContent = 'Show more'; b.onclick = () => { const c = dd.classList.toggle('clamp'); b.textContent = c ? 'Show more' : 'Show less'; }; dd.after(b); } });
  document.querySelectorAll('#dBody [data-place]').forEach(b => b.onclick = () => { if (S.theatre === 'cuba') setTheatre('world', false); const p = placeOf(b.dataset.place); setNewsPlace(b.dataset.place); if (p && ready) { M.map.panTo({lat: p.lat, lng: p.lng}); M.map.setZoom(p.lvl === 'country' ? 4.5 : 7); } });
  $('#copyLL').onclick = () => navigator.clipboard?.writeText(ll).then(() => toast('Coordinates copied'), () => {});
  const tc = getComputedStyle($('#dTag')).getPropertyValue('--tc').trim();   // the panel's glow takes the story's colour
  $('#detail').style.setProperty('--gl', tc ? `color-mix(in srgb, ${tc} 42%, #1f469a)` : '');
  $('#detail').classList.add('open'); $('#detail').setAttribute('aria-hidden', 'false');
  document.querySelectorAll('#dBody [data-read]').forEach(b => b.onclick = () => { const y = byId.get(+b.dataset.read); setTheatre('news', false); newsTab().open(y); });
  $('#dPrev').style.visibility = $('#dNext').style.visibility = x.kind === 'event' || (x.kind === 'inc' && S.theatre === 'iran') || (S.theatre === 'cuba' && (S.cuList || []).some(a => a.id === x.id)) ? 'visible' : 'hidden';
  if (x.kind === 'wirerep' || ((x.kind === 'news' || x.kind === 'wire' || isCu(x)) && !x.placed)) $('#copyLL').parentElement.style.display = 'none'; else $('#copyLL').parentElement.style.display = '';
  document.querySelectorAll('#dBody [data-wire]').forEach(b => b.onclick = () => { const id = +b.dataset.wire; if (id) select(id, true); });
  document.querySelectorAll('#dBody [data-rel]').forEach(b => b.onclick = () => select(+b.dataset.rel, true));
}
function closeDetail() { LIVE.sel = SEA.sel = null; SKY.follow = false; markLegend(null); setTimeout(() => { if (typeof demLegend === 'function') demLegend(); }, 0); S.selected = null; if (ready) M.restyle(); $('#detail').classList.remove('open'); $('#detail').setAttribute('aria-hidden', 'true'); document.querySelectorAll('.item.sel').forEach(n => n.classList.remove('sel')); }
function step(d) {
  if (S.theatre === 'iran' || S.theatre === 'cuba') { const L = (S.theatre === 'cuba' ? S.cuList : S.incList) || [], i = L.findIndex(a => a.id === S.selected), n = L[Math.max(0, Math.min(L.length - 1, (i < 0 ? 0 : i) + d))]; if (n) select(n.id, true); return; }
  const i = S.list.findIndex(e => e.id === S.selected), n = S.list[Math.max(0, Math.min(S.list.length - 1, (i < 0 ? 0 : i) + d))];
  if (n) { const k = S.list.indexOf(n); if (k >= S.feedLimit) { S.feedLimit = k + 20; renderFeed(); } select(n.id, true); }
}
$('#dClose').onclick = closeDetail; $('#dPrev').onclick = () => step(-1); $('#dNext').onclick = () => step(1);

/* ---------- tooltip / toast ---------- */
function showTip(x, ev) {
  if (!x || !ev) return;
  const sub = x.kind === 'live' ? x.sub : x.kind === 'wire' ? `S2 Wire · ${fmtDate(x.date)} · ${wireSnip(x.text, 70)}` : x.kind === 'inc' ? `${x.date ? fmtDate(x.date) : 'date unclear'} · ${x.t}${casTxt(x) ? ' · ' + casTxt(x) : ''}` : x.kind === 'newsplace' ? `${x.cnt} ${x.cnt === 1 ? 'story' : 'stories'} · click to filter` : x.kind === 'asylum' ? `${x.wb.toFixed(1)}% White British · ${Math.round(x.pop).toLocaleString()} residents` : x.kind === 'event' ? fmtDate(x.date) + ' · ' + catLabel(x) : x.kind === 'unit' ? 'Unit' : x.kind === 'belt' ? 'Fortress belt city' : x.kind === 'zone' ? ZONE_G[x.g].lbl : x.type;
  const t = $('#tip');
  t.innerHTML = `${x.ic && x.kind !== 'event' ? `<img src="${iconUri(x.ic)}" alt="" style="height:28px;float:left;margin:0 9px 0 0">` : ''}${esc(x.n || ZONE_G[x.g]?.lbl || '')}<small>${esc(sub)}</small>`;
  t.style.left = Math.min(innerWidth - 300, ev.clientX + 14) + 'px';
  t.style.pointerEvents = 'none'; t.style.top = (ev.clientY + 14) + 'px'; t.classList.add('on');
}
function hideTip() { $('#tip').classList.remove('on'); }
let toastT;
function toast(msg, ms = 3200) {
  if (wall()) msg = '';
  const t = $('#toast'); clearTimeout(toastT);
  if (!msg) { t.classList.remove('on'); return; }
  t.textContent = msg; t.classList.add('on'); if (ms) toastT = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- controls ---------- */
let qT;
$('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); S.feedLimit = 120; if (S.q && S.theatre !== 'news') setPanel(true); refresh(); }, 120); });
function pickBasemap(b) {
  S.basemap = b; try { localStorage.setItem('northstar.basemap', b); } catch (_) {}
  document.querySelectorAll('#bmRail button').forEach(x => x.classList.toggle('on', x.dataset.bm === b));
  if (ready) M.setBasemap(b);
}
$('#bmRail').addEventListener('click', e => { const b = e.target.closest('button[data-bm]'); if (b) pickBasemap(b.dataset.bm); });
pickBasemap(S.basemap);
$('#fullBtn').onclick = () => { const on = document.body.classList.toggle('bare'); $('#fullBtn').classList.toggle('on', on); $('#fullBtn').setAttribute('aria-pressed', on); };
$('#zoomIn').onclick = () => ready && M.map.zoomBy(1);
$('#zoomOut').onclick = () => ready && M.map.zoomBy(-1);
addEventListener('keydown', e => {
  if (e.target.matches('input')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  else if (e.key === 'Escape') { if (!$('#bomb').hidden) bombClose(); else if (!POWER.closeCard()) { if (wall() && $('#detail').hidden !== false && !$('#detail').classList.contains('open')) CMDV.toggle(false); else closeDetail(); } }
  else if (wall() && !S.selected && CMDV.key(e)) e.preventDefault();
  else if (e.key === 'ArrowRight' && S.selected) step(1);
  else if (e.key === 'ArrowLeft' && S.selected) step(-1);
});
addEventListener('error', e => { if (e.message && !/ResizeObserver/.test(e.message)) toast('Error: ' + e.message, 7000); });
addEventListener('unhandledrejection', e => toast('Error: ' + ((e.reason && e.reason.message) || e.reason), 7000));

/* ---------- helpers ---------- */
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = () => { s.remove(); res(); }; s.onerror = () => { s.remove(); rej(new Error('Could not load ' + src)); }; document.head.append(s); }); }
/* ---------- fresh data ----------
   data/status.json (tools/collect.py) says when the last round of collecting ended and gives every data file a version that changes only with its content.
   Files are asked for by that version: a new one always comes from the site, an unchanged one from the browser's own copy. */
function freshRead() {
  FRESH.read = Date.now();
  return fetch('data/status.json?' + Math.floor(Date.now() / 15e3), {cache: 'no-store'}).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(j => { FRESH.v = j.v || {}; FRESH.src = j.src || {}; FRESH.at = j.at; FRESH.ok = true; }).catch(() => { FRESH.ok = false; });
}
const freshReady = () => Promise.race([FRESH.p, new Promise(r => setTimeout(r, 2500))]);   // a slow status file holds nothing up
const stampOf = f => FRESH.got[f] = FRESH.v[f] || Math.floor(Date.now() / 6e5);
const tried = f => e => { FRESH.got[f] = ''; throw e; };   // did not load: asked for again at the next look
const loadData = f => freshReady().then(() => loadScript(`data/${f}?${stampOf(f)}`)).catch(tried(f));
const fetchData = f => freshReady().then(() => fetch(`data/${f}?${stampOf(f)}`)).then(r => { if (!r.ok) throw new Error(r.status); return r; }).catch(tried(f));
function bootError(msg) { const b = $('#boot'); if (!b) return; b.classList.remove('gone'); b.classList.add('err'); $('#bootMsg').textContent = msg; }
const READ_NAME = {map: 'Ukraine map', news: 'News', wire: 'S2 Wire', s2: 'S2 incidents', cuba: 'Cuba', na: 'White House, orders, borders, markets', airspace: 'Airspace', articles: 'Articles', fires: 'NASA heat detections', alerts: 'Bombshells'};
function syncText() {
  const since = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4)); return m < 60 ? `${m}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  const late = Object.entries(FRESH.src).filter(([k, o]) => READ_NAME[k] && (!o.ok || Date.now() - new Date(o.ok) > 36e5));
  $('#syncText').textContent = 'Synced ' + since(FRESH.at || D.meta.built);
  $('#syncText').parentElement.title = [`Ukraine map last changed ${since(D.meta.built)}: ${events.length.toLocaleString()} reports from 2 maps`, ...late.map(([k, o]) => `${READ_NAME[k]}: ${o.ok ? 'last read ' + since(o.ok) : 'not read yet'}`), D.meta.title, D.meta.credit].join('\n');
}

/* ---------- boot ---------- */
document.body.dataset.theatre = S.theatre; document.querySelectorAll('#when button').forEach(b => b.classList.toggle('on', b.dataset.w === S.when)); $('#whenLbl').textContent = WHEN_LBL[S.when]; renderLayers(); syncText(); refresh(true);
if (S.layers.archive) loadArchive();
if (S.theatre === 'uk') loadAsylum();
if (S.theatre === 'iran') { loadInc(); loadNews(); }
if (S.theatre === 'news') { loadNews(); loadCuba(); loadWire(); newsTab().load(); }   // text needs no map, so it does not wait for one
// map text (pin counts, labels) is drawn once into canvases, so wait for the font first (at most 2 s)
const wallBoot = !!LS.get('vantage.cmd', '') && !isPhone();
const fontsP = Promise.race([document.fonts.load('600 13px Geist'), new Promise(r => setTimeout(r, 2000))]).catch(() => {});
fontsP
  .then(() => M.init())
  .then(() => { ready = true; M.setBasemap(S.basemap); setTheatre(S.theatre); loadAllSources(); if (S.layers.li) liToggle(); if (S.layers.cam) CAMS.toggle(); freshReady().then(() => whenStill(takeFresh)); const bombP = bombPoll(); Promise.allSettled([incP, wireP, newsP, naP, bombP]).then(() => setTimeout(() => { if (!wallBoot) awayOpen(false); }, 1200)); ['fires', 'air', 'mil', 'gps', 'net', 'sea', 'nota', 'bases'].forEach(k => S.layers[k] && liveToggle(k)); renderDock();
    // a screen left in Command view comes straight back to it, behind the loading screen
    const show = () => $('#boot').classList.add('gone'); if (wallBoot) Promise.race([Promise.allSettled([incP, wireP, newsP, naP]).then(() => CMDV.toggle(true)), new Promise(r => setTimeout(r, 12000))]).then(show); else setTimeout(show, 300); })
  .catch(err => { console.error(err); bootError((err && err.message) || 'The map failed to load.'); });
})();
