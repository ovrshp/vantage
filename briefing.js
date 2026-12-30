/* North Star briefing: what Command view shows by itself (command.js runs it). The camera goes from place to place wherever
   something happened in the last day, circles slowly over each one and tells the story there, like a news report.
   This file decides where a story happened and draws the report over the map.
   A place is a PIN only when the source gave an exact spot. A story that names only a city, a region, a sea or a country is shown
   as an AREA: a wide dashed ring or the country's outline, and it says that no exact spot was given. */
(root => {
'use strict';
const same = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = (t, n) => new RegExp('(^|[^\\p{L}])' + rx(same(n)) + '(?![\\p{L}])', 'iu').test(same(t));

// seas and other stretches headlines name but place lists do not hold: name, lat, lng, zoom
const WATERS = [['Strait of Hormuz', 26.45, 56.4, 6.6, 'Hormuz'], ['Bab el-Mandeb', 12.6, 43.4, 7], ['Red Sea', 19.5, 38.8, 5], ['Gulf of Aden', 12.5, 47.8, 5.6], ['Gulf of Oman', 24.6, 58.6, 6.2], ['Persian Gulf', 26.8, 51.6, 5.8],
  ['Black Sea', 43.6, 34.2, 5.4], ['Sea of Azov', 46.1, 36.6, 6.8], ['Baltic Sea', 57.2, 19.4, 5.2], ['Taiwan Strait', 24.4, 119.4, 6.2], ['South China Sea', 13.5, 114.5, 4.8], ['East China Sea', 28.8, 125.2, 5.2], ['Sea of Japan', 39.6, 134.5, 5],
  ['Mediterranean', 35.2, 19, 4.6], ['Aegean', 38.4, 25.2, 6.2], ['Caribbean', 15.4, -74, 4.7], ['Florida Straits', 24, -81.2, 6.8], ['Straits of Florida', 24, -81.2, 6.8], ['Gulf of Mexico', 25.2, -90, 5], ['Suez Canal', 30.6, 32.35, 7.6], ['Panama Canal', 9.1, -79.7, 8], ['English Channel', 50.2, -.8, 6.4], ['Barents Sea', 73.5, 36, 4.2],
  ['Kerch', 45.3, 36.5, 8], ['Crimea', 45.2, 34.3, 6.8], ['West Bank', 32, 35.25, 8], ['Donbas', 48.3, 38, 7], ['Kashmir', 34.2, 75.4, 6.4], ['East Coast', 38.6, -75.4, 5.2]];

// towns in the news that the place lists of the collectors often miss
const TOWNS = [['Kryvyi Rih', 47.91, 33.39, 'UA'], ['Zaporizhzhia', 47.84, 35.14, 'UA'], ['Odesa', 46.48, 30.73, 'UA'], ['Kharkiv', 49.99, 36.23, 'UA'], ['Dnipro', 48.46, 35.05, 'UA'], ['Kherson', 46.64, 32.61, 'UA'], ['Sumy', 50.91, 34.8, 'UA'], ['Mykolaiv', 46.97, 32, 'UA'], ['Lviv', 49.84, 24.03, 'UA'],
  ['Poltava', 49.59, 34.55, 'UA'], ['Chernihiv', 51.49, 31.29, 'UA'], ['Pokrovsk', 48.28, 37.18, 'UA'], ['Kramatorsk', 48.74, 37.58, 'UA'], ['Belgorod', 50.6, 36.59, 'RU'], ['Rafah', 31.29, 34.25, 'PS'], ['Khan Younis', 31.35, 34.3, 'PS'], ['Hodeidah', 14.8, 42.95, 'YE'], ['Sanaa', 15.35, 44.21, 'YE'], ['Basra', 30.51, 47.78, 'IQ'], ['Erbil', 36.19, 44.01, 'IQ']];

// something happened, rather than somebody said, warned, planned or worked something out
const HAPPENED = /\b(kill\w*|dead|deadl\w+|die[sd]?|deaths?|wound\w*|injur\w*|attack\w*|strikes?|struck|hits?|shell\w*|fires?|explo\w+|blasts?|bomb\w*|crash\w*|collid\w*|collision|storms?|floods?|flooding|\w*quakes?|hurricane|typhoon|cyclone|tornado\w*|wildfires?|erupt\w*|landslides?|evacuat\w*|shoot\w*|shot|gunm[ae]n|raid\w*|seiz\w*|captur\w*|arrest\w*|detain\w*|protest\w*|riot\w*|clash\w*|coup|blackouts?|outages?|shutdown|derail\w*|s[iau]nk\w*|drones?|missiles?|troops|invad\w*|hostages?|kidnap\w*|abduct\w*|launch\w*|down(?:s|ed)|collaps\w*)\b/i;
const TALKED = /\b(warn\w*|urge\w*|condemn\w*|accus\w*|vow\w*|voic\w+|denounc\w*|solidarity|cannot|can't|could|may|might|would|wants?|prepar\w*|stud(?:y|ies)|experts?|envoy|calls? (?:for|on)|lies|meets?|to meet|talks|scrutiny|ready for|risks?|weigh\w*|plan(?:s|ned|ning)?|threat\w*|fears?|consider\w*|offer\w*|propos\w*|analysis|opinion|explain\w*|why|how|what|poll|bill|court|lawsuit|sanction\w*|reportedly told|desperate|must|should|hopes?|video of|defends?|slams?|charg\w+|convict\w+|jailed|sentenced?|extradit\w*|probes?|investigat\w*|intelligence|assess\w*|likely|commemorat\w*|anniversary|marks?|monument|strategy|consulted|involved|refus\w*|signs?|deals?|deadline|orders|questions?|question(?:ed|ing)|cyber\w*|bodies|prosecut\w*|confirms|since|records?|celebrat\w*|walks free|budget|citing|seek\w*|reaches|restrict\w*|unveil\w*|to hold|can|greenlight\w*|calls new)\b/i;
const SPOKE = /\b(trump|rubio|vance|hegseth|putin|lavrov|zelensk\w+|netanyahu|starmer|carney|macron|merz|xi|erdogan|modi|kim|pentagon|kremlin|white house|un chief|minister|president|chancellor|senator|official)\b[^,;]*\b(says?|said|tells?|told|claims?|announces?)\b/i;

// a country counts only when the headline puts the event there ("floods in Peru", "Peru landslide"), not when the country is the one acting
const inside = (t, n) => { const c = rx(same(n)); return new RegExp('(?:\\b(?:in|across|off|near|over|inside|hits?|strikes?|shakes?|rocks?)\\s+(?:\\p{L}+(?:ern)\\s+)?(?:the\\s+)?)' + c + "(?![\\p{L}]|['’]s (?:president|leader|government|minister))|^" + c + '\\s+(?:flood|quake|earthquake|landslide|storm|wildfire|protest|blackout|explosion|blast|shooting|crash)', 'iu').test(same(t)); };

// the same city in another spelling (Jazan, Jizan): same letters once the vowels are gone
const bones = s => same(s).toLowerCase().replace(/[^a-z]/g, '').replace(/[aeiouy]/g, '');
const spelt = (t, n) => { const b = bones(n); return b.length > 2 && (t.match(/\p{Lu}[\p{L}-]{3,}/gu) || []).find(w => w[0] === n[0] && bones(w) === b); };

/* where a story happened: {name, lat, lng, exact, kind, zoom, iso} or null when its headline does not say */
function where(x) {
  if (x.loc && Number.isFinite(x.loc.lat)) return {name: x.loc.n, lat: x.loc.lat, lng: x.loc.lng, exact: true, kind: 'pin', iso: x.loc.iso};
  const t = x.t || ''; if (!HAPPENED.test(t) || TALKED.test(t) || SPOKE.test(t)) return null;
  // what the headline is about comes before its "after …" or "amid …": a place named only there is background
  const main = t.split(/\s(?:after|amid|ahead of|following|before|despite|over (?!\p{Lu}))\s?/u)[0], about = HAPPENED.test(main) ? main : '';
  const w = WATERS.find(w => named(t, w[4] || w[0])); if (w) return {name: w[0], lat: w[1], lng: w[2], zoom: w[3], exact: false, kind: 'sea'};
  const all = x.places || [], alike = about && !all.some(p => p.lvl !== 'country' && named(about, p.name)) ? all.filter(p => p.lvl === 'city' && spelt(about, p.name)) : [];
  if (alike.length === 1) return {name: spelt(about, alike[0].name), lat: alike[0].lat, lng: alike[0].lng, exact: false, kind: 'city', iso: alike[0].iso, zoom: 7.4};
  const P = all.filter(p => Number.isFinite(p.lat) && named(about, p.name) && (p.lvl !== 'country' || inside(about, p.name))), city = P.filter(p => p.lvl === 'city'), reg = P.filter(p => p.lvl === 'region'), ctry = P.filter(p => p.lvl === 'country');
  const T = !P.some(p => p.lvl === 'city') && about ? TOWNS.filter(w => named(about, w[0])) : []; if (T.length === 1) return {name: T[0][0], lat: T[0][1], lng: T[0][2], exact: false, kind: 'city', iso: T[0][3], zoom: 7.4};
  const one = city.length === 1 ? city[0] : !city.length && reg.length === 1 ? reg[0] : !city.length && !reg.length && ctry.length === 1 ? ctry[0] : null; if (!one) return null;
  return {name: one.name, lat: one.lat, lng: one.lng, exact: false, kind: one.lvl, iso: one.iso, zoom: {city: 7.4, region: 5.4, country: 4.4}[one.lvl]};
}

const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
/* one stop per place, the strongest story first and the next stop preferably far from the last, so the camera really travels.
   L: [{at, score, w: where(), ...}] */
function route(L, max = 12) {
  const stops = [];
  for (const o of [...L].sort((a, b) => b.score - a.score)) {
    const near = stops.find(s => s.w.name === o.w.name || km(s.w, o.w) < (s.w.exact && o.w.exact ? 30 : 60));
    if (near) near.also.push(o); else stops.push({...o, also: []});
  }
  const left = stops.slice(0, max), out = [];
  while (left.length) { const last = out[out.length - 1], v = s => s.score - (last && km(last.w, s.w) < 1200 ? 2 : 0); let k = 0; left.forEach((s, i) => { if (v(s) > v(left[k]) + 1e-9) k = i; }); out.push(left.splice(k, 1)[0]); }
  return out;
}
// one or two whole sentences that fit
function brief(t, n = 230) {
  t = (t || '').replace(/\s+/g, ' ').trim();
  // a text the source cut off ends with its last whole sentence
  if (/(…|\.\.\.)$/.test(t)) { const w = t.replace(/(…|\.\.\.)$/, '').match(/^.*[.!?]["”’']?(?=\s)/); if (w && w[0].length > 60) t = w[0]; }
  if (t.length <= n) return t.replace(/\s*(?:…|\.\.\.)$/, '…');
  const S = t.match(/[^.!?]+[.!?]+(?=\s|$)/g) || []; let out = ''; for (const s of S) { if ((out + s).length > n) break; out += s; }
  return out.trim().length > 60 ? out.trim() : t.slice(0, n).replace(/\s+\S*$/, '').replace(/[,;:]$/, '') + '…';
}

/* ---------- the report over the map ----------
   el: the #brief element. shot() writes a report, out() wipes it away, at() keeps the marker on its place while the camera moves. */
function screen(el, esc) {
  const q = k => el.querySelector(k), mark = q('.brmark'), text = q('.brtext'), title = q('.brtitle'); let where = null, runs = 0;
  // the headline is cut into the lines it really has on this screen, so each can be uncovered by its own white bar
  function lines(h, t) {
    h.innerHTML = t.split(' ').map(w => `<span>${esc(w)} </span>`).join(''); const L = []; let y = null;
    for (const w of h.children) { if (y === null || Math.abs(w.offsetTop - y) > 4) { L.push(''); y = w.offsetTop; } L[L.length - 1] += w.textContent; }
    h.innerHTML = L.map((l, i) => `<span class="ln" style="--i:${i}"><span>${esc(l.trim())}</span></span>`).join(' '); return L.length;
  }
  return {
    // o: {kick, tone, t, d, meta, src, also, id, place, sub, area, lat, lng}
    shot(o) {
      runs++; title.classList.remove('on'); text.classList.remove('in', 'bye'); mark.classList.remove('in', 'bye');
      text.innerHTML = `${o.kick ? `<div class="brk${o.tone ? ' ' + o.tone : ''}">${esc(o.kick)}</div>` : ''}<h1 class="${o.t.length > 100 ? 's' : o.t.length > 62 ? 'm' : ''}"></h1>${o.d ? `<p class="brd">${esc(o.d)}</p>` : ''}<p class="brs">${o.meta || ''}${o.src ? `<span>${esc(o.src)}</span>` : ''}${o.id != null ? `<button data-brief="${o.id}">Source and details</button>` : ''}</p>${o.also ? `<p class="bra">${esc(o.also)}</p>` : ''}`;
      text.style.setProperty('--n', lines(q('.brtext h1'), o.t));
      where = o.place ? o : null; mark.hidden = !where;
      if (where) { mark.className = 'brmark' + (o.area ? ' area' : ''); q('.brplate b').textContent = o.place; q('.brplate small').textContent = o.sub || ''; }
      void el.offsetWidth; text.classList.add('in'); mark.classList.add('in');
    },
    out() { text.classList.add('bye'); mark.classList.add('bye'); where && setTimeout((k => () => { if (k === runs) where = null; })(runs), 450); },
    clear() { runs++; where = null; text.innerHTML = ''; mark.hidden = true; mark.classList.remove('in', 'bye'); text.classList.remove('in', 'bye'); title.classList.remove('on'); },
    title(date, time) { q('.brtitle b').textContent = date; q('.brtitle small').textContent = time; title.classList.add('on'); },
    untitle() { title.classList.remove('on'); },
    clock(time, date) { const c = q('.brclock'); if (c.dataset.t !== time + date) { c.dataset.t = time + date; c.innerHTML = `<b>${esc(time)}</b><span>${esc(date)}</span>`; } },
    bar(p, secs) { const i = q('.brbar i'); i.style.transition = `transform ${secs}s linear`; i.style.transform = `scaleX(${Math.max(0, Math.min(1, p)).toFixed(4)})`; },
    // gl: the MapLibre map. The world repeats sideways, so the copy nearest to the middle is the one to mark
    at(gl) {
      if (!where) return; const c = gl.getCenter().lng, p = gl.project([where.lng + 360 * Math.round((c - where.lng) / 360), where.lat]);
      mark.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
    },
  };
}
// a circle of so many km as short strokes, drawn on the ground so it leans with the map
function ring({lat, lng}, r, n = 40) {
  const out = [], k = Math.PI / 180, at = a => [lng + r / 111.32 / Math.cos(lat * k) * Math.cos(a), lat + r / 111.32 * Math.sin(a)];
  for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, w = 2 * Math.PI / n * .58; out.push([0, .5, 1].map(t => at(a + w * t))); }
  return out;
}
const reach = w => ({city: 15, region: 90, sea: w.zoom > 6.5 ? 45 : 130}[w.kind] || 60);   // km
root.Briefing = {where, route, brief, km, screen, ring, reach};
if (typeof module !== 'undefined') module.exports = root.Briefing;
})(typeof window !== 'undefined' ? window : globalThis);
