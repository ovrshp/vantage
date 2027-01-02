/* Recent satellite photos of one spot (the strike, fire or blast that is open in the detail panel).
   Source: Copernicus Sentinel-2, 10 m per pixel, as cloud-optimised GeoTIFFs in the public AWS bucket "sentinel-cogs"
   (Element 84). No key and open to browsers. Only the few blocks around the spot are read, never a whole scene.
   - list: one folder listing per month says on which days a satellite passed
   - SCL.tif: the scene classification (20 m) says whether the spot itself was under cloud that day
   - TCI.tif: the true-colour picture
   The credit "Contains modified Copernicus Sentinel data [year]" is a condition of use. See docs/HANDOFF.md. */
(root => {
  const BUCKET = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/', ROOT = 'sentinel-s2-l2a-cogs/';
  const DAY = 864e5, dayOf = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY), isoOf = n => new Date(n * DAY).toISOString().slice(0, 10);
  const BACK = 120, AFTER = 30, RECENT = 30;   // days: how far back to look for a clear "before", how long after the event, and what counts as recent
  const CLEAR = .1, PART = .5, SNOW = .3;      // share of the 2 km around the spot under cloud or its shadow, or under snow (which shows as plain white)

  /* ---------- where the spot is in the satellite's own grid (MGRS squares of 100 km, UTM metres) ---------- */
  function utm(lat, lng) {
    let z = Math.min(60, Math.floor((lng + 180) / 6) + 1);
    if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) z = 32;   // the two exceptions to the 6-degree rule: Norway and Svalbard
    if (lat >= 72 && lng >= 0 && lng < 42) z = lng < 9 ? 31 : lng < 21 ? 33 : lng < 33 ? 35 : 37;
    const f = 1 / 298.257223563, n = f / (2 - f), A = 6378137 / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), r = Math.PI / 180;
    const a = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
    const e = 2 * Math.sqrt(n) / (1 + n), s = Math.sin(lat * r), t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s)), l = (lng - (z * 6 - 183)) * r;
    const xi = Math.atan2(t, Math.cos(l)), et = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
    let E = et, N = xi;
    a.forEach((c, i) => { const k = 2 * (i + 1); E += c * Math.cos(k * xi) * Math.sinh(k * et); N += c * Math.sin(k * xi) * Math.cosh(k * et); });
    return {z, E: 500000 + .9996 * A * E, N: .9996 * A * N + (lat < 0 ? 1e7 : 0)};
  }
  const BANDS = 'CDEFGHJKLMNPQRSTUVWX', COLS = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'], ROWS = 'ABCDEFGHJKLMNPQRSTUV';
  /* The square that holds the spot with the most room around it: each reaches 9.8 km past its east and south edge, so a spot
     close to the west or north edge is better seen in the neighbour's picture. Best first. */
  function squares(lat, lng) {
    if (lat < -80 || lat >= 84) return [];
    const p = utm(lat, lng), band = BANDS[Math.min(19, Math.floor(lat / 8) + 10)], out = [];
    for (const [dx, dy] of [[0, 0], [-1, 0], [0, 1], [-1, 1]]) {
      const c = Math.floor(p.E / 1e5) + dx, r = Math.floor(p.N / 1e5) + dy, col = COLS[p.z % 3][c - 1];
      if (!col) continue;
      const room = Math.min(p.E - c * 1e5, c * 1e5 + 109800 - p.E, (r + 1) * 1e5 - p.N, p.N - ((r + 1) * 1e5 - 109800));
      if (room < 0) continue;
      const row = ROWS[(r + (p.z % 2 ? 0 : 5)) % 20];
      out.push({z: p.z, band, sq: col + row, room});
    }
    return out.sort((a, b) => b.room - a.room);
  }

  /* ---------- reading ---------- */
  const memo = new Map();
  // one request per thing, shared by everyone who asks; a failure is forgotten so the next look tries again
  function once(key, f) { if (!memo.has(key)) memo.set(key, f().catch(e => { memo.delete(key); throw e; })); return memo.get(key); }
  async function get(url, range) {
    const r = await fetch(url, {...(range ? {headers: {Range: `bytes=${range[0]}-${range[1]}`}} : {}), signal: AbortSignal.timeout(45000)});
    if (!r.ok) throw new Error(r.status); return r;
  }
  const month = (q, y, m) => once(`l/${q.z}${q.band}${q.sq}${y}-${m}`, async () => {
    const pre = `${ROOT}${q.z}/${q.band}/${q.sq[0] + q.sq[1]}/${y}/${m}/`, t = await (await get(`${BUCKET}?list-type=2&delimiter=/&prefix=${pre}`)).text();
    return [...t.matchAll(/<Prefix>([^<]*\/(S2[A-Z])_\w+?_(\d{4})(\d\d)(\d\d)_\d+_L2A)\/<\/Prefix>/g)].map(a => ({dir: a[1], sat: a[2], date: `${a[3]}-${a[4]}-${a[5]}`}));
  });
  async function between(q, a, b) {   // day numbers, both included
    const ms = new Set(); for (let d = a; d <= b + 27; d += 27) ms.add(isoOf(Math.min(d, b)).slice(0, 7));
    const all = await Promise.all([...ms].map(k => month(q, +k.slice(0, 4), +k.slice(5))));
    return all.flat().map(s => ({...s, d: dayOf(s.date)})).filter(s => s.d >= a && s.d <= b);
  }

  /* A small GeoTIFF reader for exactly these files: 8 bits, tiled, deflate, each pixel stored as the difference to the one
     on its left. Gives every size of the picture held in the file, largest first. */
  const TIFF = url => once('t/' + url, async () => {
    const v = new DataView(await (await get(url, [0, 4095])).arrayBuffer()), le = v.getUint16(0) === 0x4949, u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le), out = [];
    if (u16(2) !== 42) throw new Error('not a plain TIFF');
    let geo = null;
    for (let o = u32(4); o;) {
      const n = u16(o), t = {};
      for (let i = 0; i < n; i++) { const p = o + 2 + i * 12, ty = u16(p + 2), c = u32(p + 4), sz = {3: 2, 4: 4, 12: 8}[ty] || 1, at = sz * c <= 4 ? p + 8 : u32(p + 8);
        t[u16(p)] = {c, v: i2 => ty === 3 ? u16(at + i2 * 2) : ty === 4 ? u32(at + i2 * 4) : v.getFloat64(at + i2 * 8, le)}; }
      const num = (k, d) => t[k] ? t[k].v(0) : d, lv = {w: num(256), h: num(257), b: num(322), n: num(277, 1), off: t[324], len: t[325], pred: num(317, 1)};
      if (num(259) !== 8 && num(259) !== 32946 || !lv.b) throw new Error('unexpected packing');
      if (!geo) geo = {res: t[33550].v(0), x: t[33922].v(3), y: t[33922].v(4), w: lv.w};
      out.push({...lv, res: geo.res * geo.w / lv.w, x: geo.x, y: geo.y}); o = u32(o + 2 + n * 12);
    }
    return out;
  });
  async function block(url, L, i) {
    const len = L.len.v(i), at = L.off.v(i), n = L.n, W = L.b * n; if (!len) return null;   // an empty block: outside the picture
    const z = (await get(url, [at, at + len - 1])).body.pipeThrough(new DecompressionStream('deflate')), a = new Uint8Array(await new Response(z).arrayBuffer());
    if (L.pred === 2) for (let y = 0; y < L.b; y++) for (let p = y * W + n, e = (y + 1) * W; p < e; p++) a[p] += a[p - n];
    return a;
  }
  // a square of 2 x half metres around E, N; pixels outside the file stay 0
  async function crop(url, E, N, half, res) {
    const Ls = await TIFF(url), L = [...Ls].reverse().find(l => l.res <= res * 1.1) || Ls[0];
    const size = Math.round(2 * half / L.res), x0 = Math.round((E - half - L.x) / L.res), y0 = Math.round((L.y - N - half) / L.res), n = L.n, across = Math.ceil(L.w / L.b), out = new Uint8Array(size * size * n), jobs = [];
    for (let by = Math.max(0, Math.floor(y0 / L.b)); by * L.b < Math.min(L.h, y0 + size); by++) for (let bx = Math.max(0, Math.floor(x0 / L.b)); bx * L.b < Math.min(L.w, x0 + size); bx++) jobs.push((async () => {
      const a = await block(url, L, by * across + bx); if (!a) return;
      const xa = Math.max(x0, bx * L.b), xb = Math.min(x0 + size, (bx + 1) * L.b, L.w);
      for (let y = Math.max(y0, by * L.b); y < Math.min(y0 + size, (by + 1) * L.b, L.h); y++) { const p = ((y - by * L.b) * L.b + xa - bx * L.b) * n; out.set(a.subarray(p, p + (xb - xa) * n), ((y - y0) * size + xa - x0) * n); }
    })());
    await Promise.all(jobs); return {size, n, a: out, res: L.res};
  }
  const file = (s, f) => BUCKET + s.dir + '/' + f;
  // how much of the 2 km around the spot was hidden that day; null when the picture does not reach it
  const hidden = (s, p) => once(`c/${s.dir}/${p.E | 0},${p.N | 0}`, async () => {
    const c = await crop(file(s, 'SCL.tif'), p.E, p.N, 1000, 20), mid = c.a[(c.size >> 1) * c.size + (c.size >> 1)];
    let none = 0, cloud = 0, snow = 0; for (const k of c.a) if (k === 0) none++; else if (k === 3 || k >= 8 && k <= 10) cloud++; else if (k === 11) snow++;   // 3 shadow, 8 and 9 cloud, 10 thin cloud
    return !mid || none > c.a.length * .3 ? null : {cloud: cloud / (c.a.length - none), snow: snow / (c.a.length - none)};
  });
  const takenAt = s => once('i/' + s.dir, async () => (await (await get(file(s, 'tileinfo_metadata.json'))).json()).timestamp);
  const pictures = new Map();
  async function picture(s, p, km, res) {
    const k = `${s.dir}/${p.E | 0},${p.N | 0}/${km}/${res}`; let c = pictures.get(k);
    if (!c) { c = crop(file(s, 'TCI.tif'), p.E, p.N, km * 500, res).catch(e => { pictures.delete(k); throw e; }); pictures.set(k, c); if (pictures.size > 12) pictures.delete(pictures.keys().next().value); }
    return c;
  }

  /* ---------- which days to show ---------- */
  const state = h => h.cloud > PART ? 'cloud' : h.snow > SNOW ? 'snow' : h.cloud < CLEAR ? 'clear' : 'part';
  async function pool(list, f, n = 6) { let i = 0; await Promise.all(Array.from({length: Math.min(n, list.length)}, async () => { while (i < list.length) await f(list[i++]); })); }
  /* ev = {lat, lng, date (the day it happened, or null), at (the exact moment, only when it is known)}. tell(days) is called as
     days come in; stop() true ends it. Resolves to {p, days, next}: days oldest first, each {date, d, s, hide, state, side}. */
  async function look(ev, tell = () => {}, stop = () => false, today = Math.floor(Date.now() / DAY)) {
    const p = utm(ev.lat, ev.lng), ev0 = ev.date ? dayOf(ev.date) : null; let q = null, recent = [], failed = 0, asked = 0;
    for (const c of squares(ev.lat, ev.lng)) { recent = await between(c, today - 45, today); q = c; if (recent.length) break; }
    const days = new Map();
    const check = async s => {
      if (stop()) return; asked++; let h; try { h = await hidden(s, p); } catch (_) { failed++; return; }
      if (h == null) return;
      const old = days.get(s.date); if (old && old.hide <= h.cloud) return;
      let side = ev0 == null ? 'after' : s.d > ev0 ? 'after' : s.d < ev0 ? 'before' : 'same';
      if (side === 'same' && ev.at) try { side = Date.parse(await takenAt(s)) > Date.parse(ev.at) ? 'after' : 'before'; } catch (_) {}
      days.set(s.date, {date: s.date, d: s.d, s, hide: h.cloud, state: state(h), side}); tell([...days.values()].sort((a, b) => a.d - b.d));
    };
    const list = () => [...days.values()].sort((a, b) => a.d - b.d);
    if (!q) return {p, days: [], next: null, failed: false};
    const newest = recent.filter(s => s.d > today - RECENT && (ev0 == null || s.d >= ev0));
    const near = ev0 == null ? [] : (await between(q, ev0, Math.min(today, ev0 + AFTER))).filter(s => !newest.some(r => r.dir === s.dir));
    await pool([...near, ...newest], check);
    // backwards from the event (or from today when it has no date) until one day is clear
    const from = ev0 == null ? today - RECENT : ev0 - 1, want = ev0 == null ? 'after' : 'before';
    for (let b = from; b > from - BACK && !stop(); b -= 15) {
      if (list().some(x => x.side === want && x.state === 'clear')) break;
      await pool(await between(q, b - 14, b), check);
    }
    // each satellite is back over the same ground ten days later. Sentinel-2A is left out: it was due to stop at the end of 2026
    const seen = new Set(list().map(x => x.date)), next = recent.filter(s => s.sat !== 'S2A' && seen.has(s.date) && s.d + 10 > today).map(s => s.d + 10).sort((a, b) => a - b)[0];
    return {p, days: list(), next: next ? isoOf(next) : null, failed: asked > 0 && failed === asked};
  }
  // the pair to open with: the first good day after it, and the last good day before it (two days' distance, since reports run late)
  function choose(days, ev0) {
    const good = l => l.find(x => x.state === 'clear') || l.filter(x => x.state === 'part').sort((a, b) => a.hide - b.hide)[0] || l.find(x => x.state === 'snow') || null;
    const before = days.filter(x => x.side === 'before').reverse();
    if (ev0 == null) return {before: null, after: good([...days].reverse())};
    return {after: good(days.filter(x => x.side === 'after')), before: good(before.filter(x => ev0 - x.d >= 2)) || good(before)};
  }

  /* ---------- the view ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const dm = (iso, y) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', ...(y ? {year: 'numeric'} : {}), timeZone: 'UTC'});
  const gap = n => n === 0 ? 'same day' : `${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'} ${n < 0 ? 'before' : 'after'}`;
  const SKY = {clear: 'clear', part: 'some cloud', cloud: 'cloudy', snow: 'snow cover'};
  const saved = new Map();   // per spot, so the panel can be drawn again without starting over

  function paint(cv, c) {
    cv.width = cv.height = c.size; const im = new ImageData(c.size, c.size);
    for (let i = 0, j = 0; i < c.a.length; i += 3, j += 4) { im.data[j] = c.a[i]; im.data[j + 1] = c.a[i + 1]; im.data[j + 2] = c.a[i + 2]; im.data[j + 3] = c.a[i] || c.a[i + 1] || c.a[i + 2] ? 255 : 0; }
    cv.getContext('2d').putImageData(im, 0, 0);
  }

  /* el: an empty element. ev: {id, lat, lng, date, at, what: 'strike', place: name when only the town is known, ring: metres, note} */
  function mount(el, ev, {auto = true, lite = false} = {}) {
    let st = saved.get(ev.id);
    if (!st) { saved.set(ev.id, st = {km: 4, x: 50, days: [], open: false}); if (saved.size > 30) saved.delete(saved.keys().next().value); }
    st.lite = lite;
    if (st.open || st.done) return run(el, ev, st);
    if (auto) { el.innerHTML = '<p class="satmsg" role="status">Looking for satellite photos…</p>'; setTimeout(() => { if (el.isConnected) run(el, ev, st); }, 600); return; }   // flicking through reports should not load every one
    el.innerHTML = '<button class="satgo" type="button">Show satellite photos</button>'; el.firstChild.onclick = () => run(el, ev, st);
  }
  async function run(el, ev, st) {
    st.open = true; draw(el, ev, st);
    if (st.done) return;
    try {
      const r = await look(ev, days => { if (el.isConnected) { st.days = days; draw(el, ev, st); } }, () => !el.isConnected);
      if (!el.isConnected) return;
      if (r.failed) throw new Error('unreadable');
      Object.assign(st, {days: r.days, next: r.next, p: r.p, done: Date.now()});
      const c = choose(r.days, ev.date ? dayOf(ev.date) : null); st.before = c.before; st.after = c.after;
      draw(el, ev, st);
    } catch (_) {
      if (!el.isConnected) return;
      el.innerHTML = '<p class="satmsg" role="status">The satellite archive did not answer.</p><button class="satgo" type="button">Try again</button>'; el.querySelector('button').onclick = () => run(el, ev, st);
    }
  }
  // what the reader should know before trusting the picture
  function verdict(ev, st) {
    const aft = st.days.filter(x => x.side === 'after'), what = ev.what, next = st.next ? ` Next pass about ${dm(st.next)}.` : '';
    if (!st.days.length) return `No satellite photo of this spot in the last months. In the far north, winter is too dark for one.`;
    if (!ev.date) return st.after ? 'The report has no date, so this is the latest clear photo, not a before and after.' : `Cloud hid this spot on every recent pass.${next}`;
    if (!aft.length) { const same = st.days.find(x => x.side === 'same'); return same ? `The only pass since was on the day of the ${what} itself, and may have come first.${next}` : `No satellite has passed since the ${what}.${next}`; }
    if (!st.after) return `Cloud hid this spot on ${aft.length === 1 ? 'the only pass' : `all ${aft.length} passes`} since the ${what}.${next}`;
    if (!st.before) return `No clear photo from the ${BACK} days before the ${what}.`;
    return '';
  }
  function draw(el, ev, st, big) {
    const on = x => x && (x === st.before || x === st.after || x.date === (st.before || {}).date || x.date === (st.after || {}).date), two = st.before && st.after, ev0 = ev.date ? dayOf(ev.date) : null;
    const cap = (x, side) => x ? `<span class="satcap ${side}"><b>${dm(x.date, true)}</b><small>${ev0 == null ? SKY[x.state] : (x.d === ev0 && x.side !== 'same' ? (x.side === 'after' ? 'later that day' : 'earlier that day') : gap(x.d - ev0)) + (ev.what === 'report' && x.d !== ev0 ? ' the report' : '')}${ev0 != null && x.state !== 'clear' ? ' · ' + SKY[x.state] : ''}</small></span>` : '';
    const msg = st.done ? verdict(ev, st) : '', one = two ? null : st.after || st.before, at = el.querySelector('.satdays')?.scrollLeft;
    const pct = m => Math.max(5, m / (st.km * 10));   // ring width as a share of the picture
    el.innerHTML = `${msg ? `<p class="satmsg" role="status">${esc(msg)}</p>` : ''}
      ${!st.done ? `<div class="satview wait"><p role="status">Checking each pass for cloud…</p></div>` : two || one ? `<div class="satview${two ? ' two' : ''}" style="--x:${st.x}%">
        ${two ? '<canvas data-side="before"></canvas><canvas data-side="after"></canvas>' : `<canvas data-side="${one === st.after ? 'after' : 'before'}"></canvas>`}
        ${ev.place ? '' : `<i class="satring" style="width:${pct(ev.ring || 300)}%"></i>`}
        ${two ? `<i class="satbar"></i><input type="range" min="0" max="100" value="${st.x}" aria-label="Slide between the photo before and the photo after">${cap(st.before, 'l')}${cap(st.after, 'r')}` : cap(one, 'l')}
        <span class="satload">Loading photo…</span><span class="satkm">${st.km} km across</span>
        ${big ? '' : '<button class="satbig" type="button" aria-label="Enlarge the photo" title="Enlarge"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>'}</div>` : ''}
      ${st.days.length ? `<div class="satdays" role="group" aria-label="Days a satellite passed">${st.days.map((x, i) => `<button type="button" class="${x.state}${on(x) ? ' on' : ''}" data-i="${i}" aria-pressed="${!!on(x)}" aria-label="${dm(x.date, true)}, ${SKY[x.state]}"><i></i>${dm(x.date)}</button>${ev0 != null && x.side === 'before' && st.days[i + 1] && st.days[i + 1].side !== 'before' ? `<span>${esc(ev.what)} ${dm(ev.date)}</span>` : ''}`).join('')}</div>` : ''}
      <p class="satnote">${esc(ev.place ? `Shows ${ev.place}, the place the report names. The exact spot is not given.` : ev.note || '')} One pixel is 10 m: burn scars and large damage show, vehicles do not.
      <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener noreferrer">Contains modified Copernicus Sentinel data ${esc([...new Set([st.before, st.after].filter(Boolean).map(x => x.date.slice(0, 4)))].join(', ') || new Date().getFullYear())}</a></p>`;
    const V = el.querySelector('.satview'), R = el.querySelector('input'), D = el.querySelector('.satdays');
    if (D) { if (at != null) D.scrollLeft = at; const b = [...D.querySelectorAll('.on')].pop(); if (b && (at == null || st.fresh !== b.textContent)) { D.scrollLeft = b.offsetLeft - D.clientWidth / 2; st.fresh = b.textContent; }
      D.onclick = e => { const b = e.target.closest('button'); if (!b || !st.done) return; const x = st.days[b.dataset.i]; st[x.side === 'before' || (x.side === 'same' && !st.before) ? 'before' : 'after'] = x; st.fresh = b.textContent; draw(el, ev, st, big); el.querySelector(`[data-i="${b.dataset.i}"]`).focus({preventScroll: true}); }; }
    if (R) { R.oninput = () => { st.x = +R.value; V.style.setProperty('--x', st.x + '%'); }; R.onkeydown = e => e.stopPropagation(); }   // arrow keys move the slider, not the report
    const B = el.querySelector('.satbig'); if (B) B.onclick = () => enlarge(el, ev, st);
    if (!st.done || !V) return;
    // the 20 m picture is a tenth of the download and comes first; the full 10 m one replaces it, on a phone only when enlarged
    const show = res => Promise.all([...V.querySelectorAll('canvas')].map(async cv => { const c = await picture(st[cv.dataset.side].s, st.p, st.km, res); if (cv.isConnected) paint(cv, c); }));
    show(20).then(() => { V.classList.add('ready'); if (st.km <= 5 && (big || !st.lite)) return show(10).catch(() => {}); }, () => { const l = V.querySelector('.satload'); if (l) l.textContent = 'This photo did not load. Pick a day to try again.'; });
  }
  function enlarge(el, ev, st) {
    const d = document.createElement('dialog'), km = st.km; d.className = 'satdlg'; d.setAttribute('aria-label', 'Satellite photos');
    d.innerHTML = `<div class="satdh"><b>${esc(ev.title || 'Satellite photos')}</b><div class="satz" role="group" aria-label="Width of the photo">${[2, 4, 8].map(k => `<button type="button" data-km="${k}" aria-pressed="${k === km}">${k} km</button>`).join('')}</div><button class="iconbtn" type="button" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="satin"></div>`;
    document.body.append(d); const box = d.querySelector('.satin');
    d.querySelector('.satz').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.km = +b.dataset.km; d.querySelectorAll('.satz button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(box, ev, st, true); };
    d.querySelector('.iconbtn').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); }; d.onkeydown = e => e.stopPropagation();
    d.onclose = () => { d.remove(); st.km = km; if (el.isConnected) { draw(el, ev, st); el.querySelector('.satbig')?.focus(); } };
    d.showModal(); draw(box, ev, st, true);
  }

  const api = {mount, core: {utm, squares, between, crop, hidden, look, choose, picture, file, dayOf, isoOf, state}};
  if (typeof module !== 'undefined') module.exports = api; else root.SatPhotos = api;
})(globalThis);
