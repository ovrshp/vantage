/* The News tab: every story as text, read in the app where the publisher allows it, with who pays for the outlet and how it leans underneath.
   app.js creates it once with NewsTab({...}) and calls render() whenever the view or its data change.
   Data: the merged stories app.js already holds, data/articles.json (whole articles, tools/build_articles.py) and data/publishers.json (hand-kept research). */
(function (root) {
'use strict';
root.NewsTab = function (A) {
  const {$, S, esc, escU} = A, box = $('#news'), list = $('#newsList'), read = $('#newsRead');
  const N = {sel: null, filt: 'all', limit: 80, arts: null, artP: null, pubs: null, pubP: null, bodies: new Map(), pub: null, list: []};
  const LINK = '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg>', BACK = '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>';
  const json = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  const stamp = () => '?' + Math.floor(Date.now() / 6e5);

  /* ---------- loading ---------- */
  function load(fresh) {
    if (fresh) N.artP = null;
    N.artP = N.artP || A.fetchData('articles.json').then(r => r.json()).then(d => { N.arts = d; N.all = null; render(); }).catch(() => { N.artP = null; N.arts = N.arts || {pubs: {}, items: []}; render(); });
    N.pubP = N.pubP || json('data/publishers.json' + stamp()).then(d => { N.pubs = book(d); N.all = null; render(); }).catch(() => { N.pubP = null; N.pubs = N.pubs || book({publishers: {}}); render(); });
  }
  // look an outlet up by its web address first, then by any name it goes under
  function book(d) {
    const dom = new Map(), name = new Map(), by = new Map(Object.entries(d.publishers || {}));
    for (const [id, p] of by) { p.id = id; for (const x of p.domains || []) dom.set(x.toLowerCase(), p); for (const x of [p.name, ...(p.aliases || [])]) name.set(x.toLowerCase(), p); }
    return {...d, dom, name, by};
  }
  function outlet(name, url) {
    const P = N.pubs; let h = url ? A.domain(url) : '';
    if (P) { while (h.includes('.')) { if (P.dom.has(h)) return P.dom.get(h); h = h.slice(h.indexOf('.') + 1); } const n = (name || '').toLowerCase(), p = P.name.get(n) || P.name.get(n.split(/ via |, citing /)[0]); if (p) return p; }
    return {id: '', name: name || (url ? A.domain(url) : 'Unknown outlet')};
  }

  /* ---------- the stories, one shape for every source ---------- */
  function stories() {
    const src = [A.news(), A.cuba(), A.wire(), N.arts, N.pubs];
    if (N.all && src.every((s, i) => s === N.from[i])) return N.all;
    const out = [];
    const viaTracker = x => x.src !== 'afpost' && !(x.o || []).length;
    for (const x of src[0]) { const names = x.o.length ? x.o : [viaTracker(x) ? 'Disclose.tv' : 'AF Post'], first = outlet('', x.url), lead = first.id ? first : outlet(names[0]);
      out.push({id: 'n' + x.keys[0], x, t: x.t, d: x.d, url: x.url, at: x.at || x.seen, lead, names, rel: A.relTag(x), top: !!x.top, places: x.places.map(p => p.name), also: x.also || [],
        // the short text comes from the aggregator that found the story, unless it is the outlet's own page description
        by: /^dlive:/.test(x.key || '') || /disclose\.tv/.test(x.url) ? 'Disclose.tv' : ''}); }
    for (const {x} of src[1]) if (x.kind === 'cuba') { const lead = outlet(x.src, x.u); out.push({id: 'c' + x.u + x.t, x, t: x.t, d: x.d, url: x.u, at: x.when, lead, names: [x.src], rel: A.relTag(x), places: ['Cuba'], also: []}); }
    for (const r of src[2]) { const words = r.items.reduce((n, i) => n + i.text.split(/\s+/).length, 0);
      out.push({id: 'w' + r.d + r.z, x: r, t: r.blufS || r.bluf, d: '', url: r.url, at: r.at, lead: outlet('S2 Underground', r.url), names: ['S2 Underground'], rel: A.relTag(r), places: [], also: [], full: true, w: words,
        lic: ['CC BY-NC-SA 4.0', 'https://creativecommons.org/licenses/by-nc-sa/4.0/'], body: r.items.flatMap(i => [['h', [i.place]], ...i.text.split(/\n\n+/).map(t => ['p', [t]]), ...(i.comment ? [['q', ['Analyst comment: ' + i.comment]]] : [])]).concat(r.comment ? [['h', ['Analyst comment']], ...r.comment.split(/\n\n+/).map(t => ['p', [t]])] : [])}); }
    for (const a of (N.arts || {items: []}).items) { const p = N.arts.pubs[a.pub];
      out.push({id: 'a' + a.id, art: a, t: a.t, d: a.d, url: a.u, at: a.at, by_: a.by, lead: outlet(p.name, a.u), names: [p.name], rel: '', places: a.places || [], also: [], full: a.whole, w: a.w, lic: [p.lic, p.licu]}); }
    for (const o of out) { o.time = new Date(o.at).getTime() || 0; o.hay = (o.t + ' ' + o.d + ' ' + o.names.join(' ') + ' ' + o.lead.name + ' ' + o.places.join(' ')).toLowerCase(); }
    N.from = src; return N.all = out.filter(o => o.time <= Date.now() + 36e5).sort((a, b) => b.time - a.time);
  }
  const mins = w => Math.max(1, Math.round(w / 230));
  const FILT = {all: ['All', () => true], top: ['Big stories', o => o.top], full: ['Read in full', o => o.full]};
  const shown = () => stories().filter(o => FILT[N.filt][1](o) && (!S.q || o.hay.includes(S.q)));

  /* ---------- the list ---------- */
  const last = new Map();
  const put = (el, html) => { if (last.get(el) === html) return false; const y = el.scrollTop; last.set(el, html); el.innerHTML = html; el.scrollTop = y; return true; };
  const mark = () => { let hit = null; for (const n of list.querySelectorAll('[data-story]')) if (n.classList.toggle('sel', n.dataset.story === N.sel)) hit = n; return hit; };
  const rowHTML = o => `<button class="item line" data-story="${esc(o.id)}"><span><span class="t">${esc(o.t)}</span><span class="m"><span class="k">${esc(o.lead.name)}</span>${o.names.length > 1 ? `<em>+${o.names.length - 1}</em>` : ''}${o.full ? `<em class="nfull">Full text, ${mins(o.w)} min</em>` : ''}<time>${esc(A.rowTime(o.at))}</time></span></span></button>`;
  function render() {
    if (S.theatre !== 'news') return;
    const all = stories(), L = N.list = shown(), chips = Object.entries(FILT).filter(([k]) => k === N.filt || k === 'all' || all.some(FILT[k][1]));
    put($('#newsFilt'), chips.map(([k, [l]]) => `<button data-nf="${k}" class="${k === N.filt ? 'on' : ''}" aria-pressed="${k === N.filt}">${l}</button>`).join(''));
    let day = null;
    put(list, L.length ? L.slice(0, N.limit).map(o => { const d = A.isoDay(o.at), h = d !== day ? `<div class="dayh">${A.dayLabel(d)}</div>` : ''; day = d; return h + rowHTML(o); }).join('') + (L.length > N.limit ? '<button class="more" data-more>Show more</button>' : '')
      : `<div class="empty">${!N.arts ? 'Loading the news…' : S.q ? 'No story matches that search.' : 'No stories here yet.'}</div>`);
    if (!all.some(o => o.id === N.sel)) { N.sel = null; if (!A.isPhone() && L[0]) { open(L[0].id, true); return; } }
    mark(); article();
  }

  /* ---------- the reader ---------- */
  const seg = s => typeof s === 'string' ? esc(s) : `<a href="${escU(s[1])}" target="_blank" rel="noopener noreferrer">${esc(s[0])}</a>`;
  function bodyHTML(B) {
    let out = '', li = false;
    for (const [k, s] of B) { const h = s.map(seg).join('');
      if (li !== (k === 'l')) { out += li ? '</ul>' : '<ul>'; li = !li; }
      out += k === 'h' ? `<h2>${h}</h2>` : k === 'q' ? `<blockquote>${h}</blockquote>` : k === 'l' ? `<li>${h}</li>` : `<p>${h}</p>`; }
    return out + (li ? '</ul>' : '');
  }
  // summaries are cut to length when they are collected: stop at the last whole sentence rather than in the middle of one
  const whole = d => { if (!/…$/.test(d)) return d; const m = d.match(/^[\s\S]{70,}[.!?]["'”’)]?(?=\s)/); return m ? m[0] : d; };
  function article() {
    const o = stories().find(x => x.id === N.sel); box.classList.toggle('reading', !!o && N.opened);
    if (!o) { put(read, '<div class="empty">Pick a story to read it here.</div>'); return; }
    let text;
    if (o.body) text = bodyHTML(o.body);
    else if (o.art) { const b = N.bodies.get(o.art.id);
      if (b && b.b) text = bodyHTML(b.b) + (b.px ? `<img class="npx" src="${escU(b.px)}" alt="" width="1" height="1">` : '');
      else { text = `<p>${esc(o.d)}</p><p class="nnote">${b ? 'The text could not be loaded. Use the link to the original.' : 'Loading the article…'}</p>`;
        if (!b) { N.bodies.set(o.art.id, {}); json(`data/articles/${o.art.id}.json`).then(d => N.bodies.set(o.art.id, d)).catch(() => N.bodies.set(o.art.id, {err: 1})).then(article); } } }
    else text = (o.d ? `<p>${esc(whole(o.d))}</p>` : '') + `<p class="nnote">${o.by ? `Short summary by ${esc(o.by)}. ` : o.d ? 'The outlet\'s own short description. ' : ''}${esc(o.lead.name)} has not opened its articles for republishing, so the full text is on its site.</p>`;
    const names = o.names.filter(n => outlet(n) !== o.lead && n !== o.lead.name);
    const lic = o.lic ? `<p class="nnote">${o.full ? 'Republished' : 'Introduction republished'} from ${esc(o.lead.name)} under <a href="${escU(o.lic[1])}" target="_blank" rel="noopener noreferrer">${esc(o.lic[0])}</a>. Pictures and embeds left out.</p>` : '';
    const html = `<button class="nback" data-back>${BACK}All stories</button>
      <div class="fm"><b class="npub">${esc(o.lead.name)}</b><time>${esc(A.whenTxt(o.at))}</time>${o.rel}${o.full ? `<span>${mins(o.w)} min read</span>` : ''}</div>
      <h1>${esc(o.t)}</h1>${o.by_ ? `<p class="nby">${esc(o.by_)}</p>` : ''}
      <div class="ntext">${text}</div>${lic}
      <a class="cta" href="${escU(o.url)}" target="_blank" rel="noopener noreferrer"><span class="ct"><b>${o.full ? 'Open the original' : `Read the full article at ${esc(o.lead.name)}`}</b><small>${esc(A.domain(o.url))}</small></span>${LINK}</a>
      ${o.also.length ? `<h3>Other reports of this story</h3><div class="nalso">${o.also.slice(0, 8).map(r => `<a href="${escU(r.url)}" target="_blank" rel="noopener noreferrer"><b>${esc((r.o || []).slice(0, 2).join(', ') || (r.src === 'afpost' ? 'AF Post' : 'Disclose.tv'))}</b><span>${esc(r.t)}</span></a>`).join('')}</div>`
        : names.length ? `<p class="nnote">Also reported by ${esc(names.join(', '))}.</p>` : ''}
      ${behind(o)}${more(o)}`;
    if (put(read, html) && N.shown !== o.id) { read.scrollTop = 0; N.shown = o.id; }
  }
  function more(o) {
    const L = stories().filter(y => y.id !== o.id && y.places.some(p => o.places.slice(0, 2).includes(p))).sort((a, b) => !!b.full - !!a.full || b.time - a.time).slice(0, 5);
    return L.length ? `<h3>More about ${esc(o.places.slice(0, 2).filter(p => L.some(y => y.places.includes(p))).join(' and '))}</h3><div class="nmore">${L.map(rowHTML).join('')}</div>` : '';
  }

  /* ---------- who is behind the outlet: bias, leaning, money ---------- */
  const BIAS = ['No signs found', 'Slight', 'Some', 'Clear', 'Strong', 'Very strong'];
  const LEAN = {center: 'Centre', 'lean left': 'Leans left', 'lean right': 'Leans right'};
  const KIND = {owner: 'Owner', shareholder: 'Shareholder', state: 'State money', licence_fee: 'Licence fee', grant: 'Grant', donation: 'Donation', subscribers: 'Subscribers', advertising: 'Advertising', commercial: 'Commercial income'};
  const src = s => s && s.url ? `<a href="${escU(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label || A.domain(s.url))}</a>` : '';
  const money = f => f.text || (f.amount != null ? (() => { try { return new Intl.NumberFormat('en-GB', {style: 'currency', currency: f.currency || 'USD', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1}).format(f.amount); } catch (_) { return f.amount.toLocaleString() + ' ' + (f.currency || ''); } })() : f.share != null ? `${f.share}% owned` : 'Amount not published');
  function behind(o) {
    const P = [o.lead, ...o.names.map(n => outlet(n))].filter((p, i, L) => L.findIndex(q => (q.id || q.name) === (p.id || p.name)) === i), have = P.filter(p => p.id), p = have.find(q => q.id === N.pub) || o.lead;
    const tabs = have.length > 1 || (have.length && !o.lead.id) ? `<div class="chips npubs" role="group" aria-label="Outlets that reported this story">${[...new Set([o.lead, ...have])].map(q => `<button data-pub="${esc(q.id)}" class="${q === p ? 'on' : ''}">${esc(q.name)}</button>`).join('')}</div>` : '';
    if (!p.id) return `<section class="who"><h3>Who is behind ${esc(p.name)}</h3>${tabs}<p class="nnote">${N.pubs ? 'Not researched yet, so no bias, leaning or funding is shown.' : 'Loading…'}</p></section>`;
    const M = N.pubs, how = (q, L) => L.length ? `<details class="nhow"><summary>${q}</summary>${L.length > 1 ? `<ul>${L.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(L[0])}</p>`}</details>` : '';
    const le = p.leaning || {}, sc = le.score, sig = p.bias ? p.bias.signals || [] : null, pts = sig ? Math.min(5, sig.reduce((s, x) => s + (x.points || 0), 0)) : 0;
    const bias = `<div class="nmeter"><div class="nmh"><span>Bias</span><b>${sig ? BIAS[Math.round(pts)] : 'Not assessed'}</b></div>
      <div class="nseg s${Math.round(pts)}" role="img" aria-label="${sig ? `Bias ${pts} out of 5` : 'Bias not assessed'}">${[1, 2, 3, 4, 5].map(i => `<i class="${sig && i <= Math.round(pts) ? 'on' : ''}"></i>`).join('')}</div>
      ${sig && sig.length ? `<ul>${sig.map(x => `<li><b>+${x.points}</b><span>${esc(x.text)}${x.source && x.source.url ? ` ${src(x.source.label && x.text.includes(x.source.label.replace(/ \d{4}$/, '')) ? {...x.source, label: 'source'} : x.source)}` : ''}</span></li>`).join('')}</ul>` : `<p class="nnote">${sig ? 'We found no signs. That does not make it neutral.' : 'Not enough public evidence to score it.'}</p>`}${how('How is this scored?', M.bias_rules || (M.bias_method ? [M.bias_method] : []))}</div>`;
    const lean = `<div class="nmeter"><div class="nmh"><span>Political leaning</span><b>${sc == null ? 'Not rated' : esc(LEAN[(le.label || '').toLowerCase()] || le.label || (Math.abs(sc) < 1 ? 'Centre' : sc < 0 ? 'Left' : 'Right'))}</b></div>
      <div class="nlean${sc == null ? ' none' : le.approx ? ' soft' : ''}" role="img" aria-label="${sc == null ? 'Leaning not rated' : `Leaning ${sc} on a scale from -6, left, to 6, right`}">${sc == null ? '' : `<i style="left:${((Math.max(-6, Math.min(6, sc)) + 6) / 12 * 100).toFixed(1)}%"></i>`}</div><div class="nlx"><span>Left</span><span>Centre</span><span>Right</span></div>
      ${(le.ratings || []).length ? `<ul>${le.ratings.map(r => `<li><span>${esc(r.by)}: ${esc(r.label)}${r.year ? ', ' + esc(r.year) : ''} ${r.source && r.source.url ? `<a href="${escU(r.source.url)}" target="_blank" rel="noopener noreferrer">see rating</a>` : ''}</span></li>`).join('')}</ul>` : `<p class="nnote">${esc(le.basis || 'No rater we can quote has scored this outlet.')}</p>`}${how('How is this rated?', M.leaning_method ? [M.leaning_method] : [])}</div>`;
    const F = p.funders || [], cur = F.find(f => f.amount) && F.find(f => f.amount).currency, yearly = f => !/since|total|[-–]\d{4}/i.test(f.year || ''), mx = Math.max(...F.filter(f => f.currency === cur && yearly(f)).map(f => f.amount || 0), 0);
    const cash = `<h4>Top funders and donors</h4>${p.summary ? `<p class="nsum">${esc(p.summary)}</p>` : ''}
      ${F.length ? `<ol class="nfund">${F.map(f => `<li><div class="nf1"><b>${esc(f.name)}</b><span class="nk2">${esc(KIND[f.kind] || f.kind || '')}</span><em>${esc(money(f))}</em></div>${mx && f.amount && f.currency === cur && yearly(f) ? `<div class="nbar"><i style="width:${Math.max(1, f.amount / mx * 100).toFixed(1)}%"></i></div>` : ''}<div class="nf2">${[f.year && esc(f.year), f.amount != null && f.share != null && `${f.share}% owned`, f.note && esc(f.note), src(f.source)].filter(Boolean).join(' · ')}</div></li>`).join('')}</ol>` : '<p class="nnote">No public record names its funders.</p>'}
      ${p.undisclosed ? `<p class="nund"><b>Not published</b>${esc(p.undisclosed)}</p>` : ''}`;
    const G = p.political || [], pol = G.length ? `<h4>Owners' political donations</h4><p class="nnote">Paid to politics, not to the outlet.</p><ol class="nfund">${G.map(g => `<li><div class="nf1"><b>${esc(g.who)}</b><span class="nk2">to ${esc(g.to)}</span><em>${esc(money(g))}</em></div><div class="nf2">${[g.year && esc(g.year), g.note && esc(g.note), src(g.source)].filter(Boolean).join(' · ')}</div></li>`).join('')}</ol>` : '';
    const chk = M.updated ? `<p class="nnote nchk">Checked ${esc(A.fmtDate(M.updated))}. Amounts are the latest each source publishes.</p>` : '';
    const credit = M.credit ? `<p class="nnote"><a href="${escU(M.credit.url)}" target="_blank" rel="noopener noreferrer">${esc(M.credit.text)}</a></p>` : '';
    return `<section class="who"><h3>Who is behind ${esc(p.name)}</h3>${tabs}<div class="nmeters">${bias}${lean}</div>${cash}${pol}${chk}${credit}</section>`;
  }

  /* ---------- opening and moving between stories ---------- */
  function open(id, quiet) { N.sel = id; N.pub = null; N.opened = !quiet; const b = mark(); if (b && !quiet) b.scrollIntoView({block: 'nearest'}); article(); }
  const close = () => { N.opened = false; box.classList.remove('reading'); };
  const step = d => { const i = N.list.findIndex(o => o.id === N.sel), o = N.list[Math.max(0, Math.min(N.list.length - 1, i + d))]; if (o && o.id !== N.sel) open(o.id); };
  box.addEventListener('click', e => {
    const c = q => e.target.closest(q); let b;
    if ((b = c('[data-story]'))) open(b.dataset.story);
    else if (c('[data-back]')) close();
    else if (c('[data-more]')) { N.limit += 80; render(); }
    else if ((b = c('[data-nf]'))) { N.filt = b.dataset.nf; N.limit = 80; list.scrollTop = 0; render(); }
    else if ((b = c('[data-pub]'))) { N.pub = b.dataset.pub; article(); }
  });
  // arrow keys move through the list; Escape goes back to it on a phone
  addEventListener('keydown', e => { if (S.theatre !== 'news' || e.target.matches('input,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (read.contains(document.activeElement) || e.target === read) return; e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'Escape') close(); });
  /* ---------- Command view: the day's biggest stories, large, with who reported them and how that outlet leans ---------- */
  function wall(n) {
    const day = Date.now() - 36 * 36e5, all = stories().filter(o => !o.art && o.t), big = all.filter(o => o.top && o.time > day), rest = all.filter(o => !o.top && o.time > day && o.lead.id && o.names.length > 1);
    return [...big, ...rest, ...all.filter(o => o.top && o.time <= day)].slice(0, n);
  }
  function wallCard(o) {
    const p = o.lead, le = p.leaning || {}, sc = le.score, sig = p.bias ? p.bias.signals || [] : null, pts = sig ? Math.round(Math.min(5, sig.reduce((s, x) => s + (x.points || 0), 0))) : 0, f = (p.funders || [])[0], more = o.names.filter(n => n !== p.name && outlet(n) !== p);
    const met = p.id ? `<div class="cnm"><div class="nmeter"><div class="nmh"><span>Bias</span><b>${sig ? BIAS[pts] : 'Not assessed'}</b></div><div class="nseg s${pts}">${[1, 2, 3, 4, 5].map(i => `<i class="${sig && i <= pts ? 'on' : ''}"></i>`).join('')}</div></div>
      <div class="nmeter"><div class="nmh"><span>Political leaning</span><b>${sc == null ? 'Not rated' : esc(LEAN[(le.label || '').toLowerCase()] || le.label || (Math.abs(sc) < 1 ? 'Centre' : sc < 0 ? 'Left' : 'Right'))}</b></div><div class="nlean${sc == null ? ' none' : le.approx ? ' soft' : ''}">${sc == null ? '' : `<i style="left:${((Math.max(-6, Math.min(6, sc)) + 6) / 12 * 100).toFixed(1)}%"></i>`}</div><div class="nlx"><span>Left</span><span>Centre</span><span>Right</span></div></div>
      ${f ? `<div class="nmeter"><div class="nmh"><span>Top funder</span></div><p class="cnf">${esc(f.name)}<small>${esc([KIND[f.kind] || f.kind, money(f), f.year].filter(Boolean).join(', '))}</small></p></div>` : ''}</div>` : '';
    return `<div class="fm"><b class="npub">${esc(p.name)}</b><time>${esc(A.whenTxt(o.at))}</time>${o.rel}</div><h1><button data-wall="${esc(o.id)}">${esc(o.t)}</button></h1>${o.d ? `<p class="cnd">${esc(whole(o.d))}</p>` : ''}${more.length ? `<p class="cns">Also reported by ${esc(more.slice(0, 4).join(', '))}${more.length > 4 ? ` and ${more.length - 4} more` : ''}</p>` : ''}${met}${credit()}`;
  }
  const credit = () => N.pubs && N.pubs.credit ? `<p class="cnc">Bias, leaning and funding describe the outlet, not this story. ${esc(N.pubs.credit.text)}</p>` : '';
  return {load, render, wall, wallCard, ready: () => !!N.pubs && stories().length > 0, open: x => { const o = stories().find(s => s.x === x); if (o) { N.filt = 'all'; open(o.id); } }, leave: close};
};
})(window);
