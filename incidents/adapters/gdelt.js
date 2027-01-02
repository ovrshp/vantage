// GDELT 2.0: software that reads the world's news and notes who did what to whom, and where. A new file every 15 minutes.
// Its GEO 2.0 API is gone (404) and the DOC 2.0 API gives no places, so this reads the event files themselves, from GDELT's own open bucket.
//
// A single GDELT entry is often wrong: a firefighter "fights", a novel's killer is an attack, Geneva in New York lands in Switzerland.
// So an entry counts only when several outlets, each in its own article, report the same kind of event in the same town. Even then it is a lead, never an exact place.
import {feature, MIN} from '../types.js?v=1798870913';
import {get, SourceError} from '../http.js?v=1798870913';
import {unzip} from '../unzip.js?v=1798870913';

const BUCKET = 'https://storage.googleapis.com/data.gdeltproject.org/gdeltv2/';
const WINDOW = 12;          // files kept in memory: three hours
const OUTLETS = 3;          // this many different outlets, and articles, before an event counts
const CAPITALS = 'data/countries.json';      // {"US": [lat, lon, name]}: the capital of each country
const VAGUE = new Set(['180', '190']);      // "violence" or "force" and nothing more
const SURE = 50;            // GDELT's own confidence in having read the sentence right, 10 to 100
// CAMEO event codes: what it is called here, and how serious
const ROOT = {14: ['Protest', 'LOW'], 18: ['Violent attack', 'HIGH'], 19: ['Fighting', 'HIGH'], 20: ['Mass violence', 'CRITICAL']};
const CODE = {
  143: ['Strike or boycott', 'LOW'], 144: ['Blockade by protesters', 'MEDIUM'], 145: ['Riot', 'MEDIUM'],
  181: ['Abduction', 'HIGH'], 183: ['Bombing', 'CRITICAL'], 185: ['Attempted assassination', 'HIGH'], 186: ['Assassination', 'CRITICAL'],
  191: ['Blockade', 'MEDIUM'], 192: ['Armed occupation', 'HIGH'], 193: ['Shooting or small-arms fighting', 'HIGH'], 194: ['Shelling or rocket fire', 'CRITICAL'], 195: ['Air strike', 'CRITICAL'], 196: ['Ceasefire violation', 'HIGH'],
};
// GDELT's place codes (FIPS) against its actor codes, for the countries most often in such news. When the one attacked belongs to another
// country than the place, the place is only where somebody spoke: "Washington strikes Iran" is not fighting in Washington.
const ACTOR = Object.fromEntries(('US USA,CA CAN,UK GBR,FR FRA,GM DEU,IT ITA,SP ESP,PL POL,UP UKR,RS RUS,BO BLR,TU TUR,GR GRC,RO ROU,HU HUN,RI SRB,BE BEL,NL NLD,SW SWE,FI FIN,NO NOR,AU AUT,SZ CHE,IS ISR,IR IRN,IZ IRQ,SY SYR,LE LBN,JO JOR,' +
  'SA SAU,YM YEM,AE ARE,QA QAT,KU KWT,BA BHR,MU OMN,EG EGY,LY LBY,TS TUN,AG DZA,MO MAR,SU SDN,OD SSD,ET ETH,ER ERI,SO SOM,KE KEN,UG UGA,CG COD,RW RWA,NI NGA,NG NER,ML MLI,UV BFA,CD TCD,CM CMR,MZ MOZ,SF ZAF,' +
  'PK PAK,AF AFG,IN IND,BG BGD,CE LKA,NP NPL,BM MMR,TH THA,VM VNM,RP PHL,ID IDN,MY MYS,CH CHN,TW TWN,JA JPN,KS KOR,KN PRK,AS AUS,NZ NZL,MX MEX,CU CUB,HA HTI,VE VEN,CO COL,EC ECU,PE PER,BR BRA,CI CHL,AR ARG').split(',').map(p => p.split(' ')));
const elsewhere = r => (r[45] && r[45] !== r[53]) || (r[17] && ACTOR[r[53]] && r[17] !== ACTOR[r[53]]);
const rows = t => t.split('\n').filter(Boolean).map(l => l.split('\t'));
const utc = s => s.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:$6Z');
const stamp = ms => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14);

/** The few columns we use. Kept: protests and violence, happening now, placed in a town (not just a country or state), the article's main events. */
export function parse(events, mentions) {
  const E = rows(events).filter(r => r.length >= 61 && ROOT[r[28]] && r[25] === '1' && (r[51] === '3' || r[51] === '4') && !elsewhere(r) && Date.parse(utc(r[59])) - Date.parse(utc(r[1] + '000000')) < 48 * 60 * MIN)
    .map(r => ({id: r[0], day: r[1], code: r[27], root: r[28], place: r[52], country: r[53], lat: +r[56], lon: +r[57], town: r[58], own: !!ACTOR[r[53]] && r[7] === ACTOR[r[53]], at: utc(r[59])}));
  const M = rows(mentions).filter(r => r[3] === '1' && +r[11] >= SURE).map(r => ({id: r[0], outlet: r[4].toLowerCase(), url: r[5], sure: +r[11], sentence: +r[6]}));
  return {events: E, mentions: M};
}

// One article on many sites (agency copy, station groups, sister sites) keeps the last part of its address: it counts once.
const article = u => u.replace(/[?#].*$/, '').split('/').filter(Boolean).pop() || u;
const many = (L, f) => { const c = new Map(); for (const x of L) c.set(f(x), (c.get(f(x)) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0][0]; };

function one(group, capitals, now) {
  // A capital's name often stands for its government, so there a report counts only when it says what happened
  // (shelling, a riot) and the one doing it is not that country itself ("Washington launches air strikes").
  const capital = capitals.some(([lat, lon]) => Math.abs(lat - group[0].lat) < .2 && Math.abs(lon - group[0].lon) < .2);
  const reports = group.filter(e => !capital || (!VAGUE.has(e.code) && !e.own)).flatMap(e => e.reports.map(m => ({...m, e}))), outlets = [...new Set(reports.map(m => m.outlet))];
  if (outlets.length < OUTLETS || new Set(reports.map(m => article(m.url))).size < OUTLETS) return null;
  const {town, root, day, lat, lon, country} = group[0];
  const [label, severity] = CODE[many(reports, m => m.e.code)] || ROOT[root];
  const parts = group[0].place.split(',').map(s => s.trim()), name = [...new Set([parts[0], parts.at(-1)])].join(', ');
  const best = reports.sort((a, b) => a.sentence - b.sentence || b.sure - a.sure)[0];     // the article that opens with it
  const named = outlets.slice(0, 3).join(', ') + (outlets.length > 3 ? ` and ${outlets.length - 3} more` : '');
  return feature([lon, lat], {
    id: `GDELT_${town}_${root}_${day}`,
    title: `${label} reported, ${name}`,
    description: `${outlets.length} outlets: ${named}. Found by software that reads the news (GDELT), which can misread a story. The exact place is not given, only the town.`,
    category: 'CONFLICT',
    severity,
    source: 'GDELT',
    timestamp: new Date(Math.min(now, Math.max(...group.map(e => Date.parse(e.at))))).toISOString(),      // the latest report, not the moment it happened; files carry the end of their quarter, which can lie ahead
    region: country === 'CA' ? 'CANADA' : country === 'US' ? 'US' : 'GLOBAL',
    url: /^https?:\/\//.test(best.url) ? best.url : null,
  }, {precision: 'city', name});
}

/** @returns {import('../types.js').Adapter} */
export function gdelt() {
  let capitals = null;
  const files = new Map();        // file time -> what parse() kept of it
  async function load(fetch, t) {
    const [e, m] = await Promise.all(['export', 'mentions'].map(k => get(fetch, `${BUCKET}${t}.${k}.CSV.zip`, 'arrayBuffer').then(unzip)));
    files.set(t, parse(e, m));
  }
  return {
    source: 'GDELT', every: 15 * MIN, dropAfter: 3 * 60 * MIN,
    credit: 'The GDELT Project (gdeltproject.org)',
    async read({fetch}) {
      capitals ||= Object.values(await get(fetch, CAPITALS, 'json', {cache: 'default'}));
      const last = /\/(\d{14})\.export/.exec(await get(fetch, BUCKET + 'lastupdate.txt', 'text'))?.[1];
      if (!last) throw new SourceError('no newest file named');
      const want = Array.from({length: WINDOW}, (_, i) => stamp(Date.parse(utc(last)) - i * 15 * MIN));
      for (const t of files.keys()) if (!want.includes(t)) files.delete(t);
      const miss = want.filter(t => !files.has(t));
      let error = null;
      for (let i = 0; i < miss.length; i += 4) for (const r of await Promise.allSettled(miss.slice(i, i + 4).map(t => load(fetch, t)))) if (r.status === 'rejected') error = r.reason;
      if (!files.size) throw error;      // a gap is normal: GDELT skips a quarter now and then
      return {parsed: [...files.values()], capitals};
    },
    normalize({parsed, capitals}, now) {
      const reports = new Map(), groups = new Map();
      for (const m of parsed.flatMap(p => p.mentions)) { if (!reports.has(m.id)) reports.set(m.id, []); reports.get(m.id).push(m); }
      for (const e of parsed.flatMap(p => p.events)) {
        const r = reports.get(e.id), k = `${e.town}|${e.root}|${e.day}`;
        if (!r) continue;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push({...e, reports: r});
      }
      return [...groups.values()].map(g => one(g, capitals, now)).filter(Boolean);
    },
  };
}
