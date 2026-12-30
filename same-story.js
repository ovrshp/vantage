/* One story, one entry. Finds reports of the same event among headlines from different outlets and feeds,
   and picks the most solid one to keep. Used by app.js; checked with: node tools/test_same_story.js */
(function (root) {
'use strict';
const STOP = new Set(('a an the of in on at to for from by with and or as is are was were be been it its his her their he she they this that these those than then after before over amid into out up down off about against ' +
  'has have had will would could may might not no new more most also but who which when where while during near between across under within least some says say said saying tells told reports report reported reportedly ' +
  'announces announced according officials official sources claims claim warns warn us').split(' '));
// one spelling per name, one word per idea
const SAME = {'u.s': 'usa', american: 'usa', americans: 'usa', america: 'usa', washington: 'usa', pentagon: 'usa', russian: 'russia', moscow: 'russia', kremlin: 'russia', ukrainian: 'ukraine', israeli: 'israel', iranian: 'iran', tehran: 'iran',
  cuban: 'cuba', cubans: 'cuba', havana: 'cuba', chinese: 'china', beijing: 'china', british: 'uk', britain: 'uk', saudi: 'saudiarabia', houthis: 'houthi', yemeni: 'yemen', lebanese: 'lebanon', hezbollah: 'hezbollah', french: 'france', german: 'germany',
  polish: 'poland', turkish: 'turkey', indian: 'india', pakistani: 'pakistan', japanese: 'japan', korean: 'korea', syrian: 'syria', iraqi: 'iraq', serbian: 'serbia', nigerian: 'nigeria', zelenskiy: 'zelensky', zelenskyy: 'zelensky',
  killed: 'kill', kills: 'kill', killing: 'kill', dead: 'kill', dies: 'kill', died: 'kill', deaths: 'kill', death: 'kill', fatal: 'kill', fatally: 'kill', airstrike: 'strike', airstrikes: 'strike', attack: 'strike', attacks: 'strike', attacked: 'strike', struck: 'strike', hit: 'strike', hits: 'strike', hitting: 'strike',
  bombing: 'strike', bombed: 'strike', strikes: 'strike', wounded: 'injure', injured: 'injure', hurt: 'injure', blast: 'explosion', explosions: 'explosion', explodes: 'explosion', explode: 'explosion', blaze: 'fire', gunman: 'shoot', gunmen: 'shoot', shooting: 'shoot', shot: 'shoot', shootings: 'shoot',
  truce: 'ceasefire', severs: 'cut', cuts: 'cut', cutting: 'cut', ties: 'relation', relations: 'relation', refuses: 'refuse', cannot: 'refuse', "can't": 'refuse', back: 'support', backs: 'support', supports: 'support', condemns: 'condemn', denounces: 'condemn', denounce: 'condemn',
  stolen: 'steal', stole: 'steal', theft: 'steal', steals: 'steal', president: '', pm: '', minister: '', prime: '', government: '', military: '', forces: '', people: '', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12'};
const PLACES = new Set(Object.values(SAME).filter(v => /^(usa|russia|ukraine|israel|iran|cuba|china|uk|saudiarabia|houthi|yemen|lebanon|hezbollah|france|germany|poland|turkey|india|pakistan|japan|korea|syria|iraq|serbia|nigeria)$/.test(v)));
const words = s => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").replace(/\bU\.?S\.?(?![a-z])/g, 'usa').replace(/\bU\.?N\.?(?![a-z])/g, 'unitednations').toLowerCase().replace(/(\d),(\d)/g, '$1$2').match(/[a-z0-9][a-z0-9.']*/g) || [];
const stem = w => w.length > 5 ? w.replace(/(?:ing|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w;
function toks(s) {
  const out = [];
  for (let w of words(s)) { w = w.replace(/'s$|[.']+$/g, ''); if (STOP.has(w)) continue; const c = SAME[w]; if (c === '') continue; const t = c || (/^\d/.test(w) ? w : stem(w)); if (t && t.length > 1 || /^\d$/.test(t)) out.push(SAME[t] || t); }
  return [...new Set(out)];
}
// people and organisations in a headline: capitalised words that are not countries
const COMMON = new Set('three two four five six seven eight nine ten police army oil tanker christma new year secretary house senate congress explosion fire shoot strike kill man woman judge court bill official emergency security council summit meet'.split(' '));
const names = t => new Set(toks((String(t).match(/[A-Z][\w'’.-]+/g) || []).join(' ')).filter(n => !PLACES.has(n) && !COMMON.has(n) && !/^\d/.test(n)));
const REACT = /\b(condemns?|denounces?|urges?|backs?|supports?|refuses?|cannot support|defends?|praises?|criticizes?|warns?|calls?|accuses?|reacts?|responds?|demands?|vows?|says|tells|rejects?|voices|questions?|protests?|celebrate|threatens?|presses|breaks with)\b/i;
const URLKEY = u => (u || '').replace(/^https?:\/\/(www\.|edition\.|m\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
function prep(o) {      // o: {t, d, url, at, loc, ev}
  const T = toks(o.t), D = toks((o.d || '').slice(0, 260));
  return {T: new Set(T), A: new Set([...T, ...D]), first: T.find(t => PLACES.has(t)) || '', lead: T[0] || '', react: REACT.test(o.t), more: /\b(another|more|again|second|third)\b/i.test(o.t), nums: T.filter(t => /^\d+$/.test(t)), url: /news\.google|trib\.al/.test(o.url || '') ? '' : URLKEY(o.url), at: new Date(o.at).getTime() || 0, loc: o.loc || '', ev: o.ev || '', names: names(o.t)};
}
function weigher(P) {
  const df = new Map(); for (const p of P) for (const t of p.A) df.set(t, (df.get(t) || 0) + 1);
  return t => Math.log(1 + P.length / (1 + (df.get(t) || 0)));
}
const sum = (S, w) => { let s = 0; for (const t of S) s += w(t); return s; };
function overlap(a, b, w) { let c = 0; for (const t of a) if (b.has(t)) c += w(t); const A = sum(a, w), B = sum(b, w); return {j: c / (A + B - c || 1), c: c / (Math.min(A, B) || 1)}; }
// 0..1: how sure we are that two reports are about the same event and say the same thing about it
function score(a, b, w) {
  if (a.url && a.url === b.url && /\/.*\w{6}/.test(a.url)) return overlap(a.T, b.T, w).c > .55 ? 1 : .2;
  const t = overlap(a.T, b.T, w), x = overlap(a.A, b.A, w);
  let s = .35 * t.j + .3 * t.c + .35 * Math.min(1, x.j * 2);
  // differently worded reports of one strike ("US strikes Havana port", "Cuba says US aircraft attacked a facility")
  if (a.ev && a.ev === b.ev && Math.abs(a.at - b.at) < 20 * 36e5) return .8;
  // somebody speaks whom the other report never mentions: "Macron says", "UN chief says"
  const an = [...a.names].some(n => !b.A.has(n)), bn = [...b.names].some(n => !a.A.has(n));
  if ((an && bn) || (an && a.react) || (bn && b.react)) s *= .8;
  // a reaction belongs to whoever reacts: "China condemns" and "Brazil condemns" are two stories
  // (unless the same person speaks in both)
  if (a.first !== b.first && (a.react || b.react) && !(a.lead === b.lead && [...a.names].filter(n => b.names.has(n)).length > 1)) s *= .6;
  if (a.react !== b.react) s *= .85;
  // "two tankers" and "three more tankers", a gas carrier and an oil tanker, a veto and its override: alike in words, not in fact
  if (x.j < .44 && a.nums.length && b.nums.length && !a.nums.some(n => b.nums.includes(n))) s *= .7;
  for (const t of DIFFER) if (a.T.has(t) !== b.T.has(t)) s *= .75;
  if (a.more !== b.more && x.j < .44) s *= .75;
  // the same exact place, hours apart, and both headlines report what happened there rather than what someone said about it
  if (a.loc && a.loc === b.loc && !a.react && !b.react && s > .2) s = Math.max(s, .6);
  if (HARD.some(t => a.T.has(t)) !== HARD.some(t => b.T.has(t))) s *= .82;
  return s;
}
const DIFFER = ['overrid', 'override', 'gas', 'deny', 'denie', 'denied'], HARD = ['strike', 'kill', 'shoot', 'explosion'];
// reports hours apart need a closer match than two that came out together
const HOURS = 36, limit = h => h <= 3 ? .42 : h <= 12 ? .5 : .53;
/* items: [{t, d, url, at, rank}], any order. Returns groups of indexes, the one to keep first.
   rank says how solid a report is; between equals the newer one wins, since it carries the latest figures. */
function group(items) {
  const P = items.map(prep), w = weigher(P), order = items.map((_, i) => i).sort((i, j) => P[j].at - P[i].at), G = [];
  for (const i of order) {
    let best = null, bs = 0;
    for (let k = G.length - 1; k >= 0; k--) {
      const g = G[k]; if (P[g[g.length - 1]].at - P[i].at > HOURS * 36e5 || P[g[0]].at - P[i].at > 72 * 36e5) continue;
      // it has to match the group as a whole, so a chain of near misses never joins two different stories
      const s = g.reduce((m, j) => m + score(P[i], P[j], w), 0) / g.length; if (s > bs && s >= limit((P[g[g.length - 1]].at - P[i].at) / 36e5)) { bs = s; best = g; }
    }
    if (best) best.push(i); else G.push([i]);
  }
  return G.map(g => g.sort((i, j) => (items[j].rank || 0) - (items[i].rank || 0) || P[j].at - P[i].at));
}
// two official titles for one document: "Protecting Americans from Foreign Extremism" on whitehouse.gov and in the Federal Register
const CODE = s => (s.match(/\b(?:NSPM|PPD|EO)[-\s]?\d+/i) || [''])[0];
function sameTitle(a, b) {
  if (CODE(a) || CODE(b)) return CODE(a).toUpperCase() === CODE(b).toUpperCase();
  const A = new Set(toks(a)), B = new Set(toks(b)); let c = 0; for (const t of A) if (B.has(t)) c++;
  return c >= 2 && c / (A.size + B.size - c) >= .7;
}
/* Pins for one event entered many times over, such as every crater of one strike.
   same(a, b) decides; key(x) limits what is compared; the richest entry is kept and gets .pts, the number of points it stands for. */
function mergePoints(items, key, same, worth) {
  const by = new Map(), dropped = new Map();
  for (const x of items) {
    const k = key(x); if (k == null) continue;
    const L = by.get(k) || by.set(k, []).get(k), g = L.find(g => same(g[0], x)); if (g) g.push(x); else L.push([x]);
  }
  for (const L of by.values()) for (const g of L) if (g.length > 1) {
    const lead = g.reduce((m, x) => worth(x) > worth(m) ? x : m); lead.pts = g.length; lead.rest = g.filter(x => x !== lead);
    for (const x of lead.rest) dropped.set(x, lead);
  }
  return dropped;      // entry left out -> the one that stands for it
}
root.SameStory = {sameTitle, mergePoints, group, prep, score, weigher, toks, URLKEY};
})(typeof window !== 'undefined' ? window : module.exports);
