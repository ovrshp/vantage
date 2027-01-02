// node tools/test_incidents.mjs          with made-up answers, no network
// node tools/test_incidents.mjs --live   also reads the real sources (the machine must be allowed to reach them)
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {problem, MIN} from '../incidents/types.js';
import {merge, createFeed} from '../incidents/feed.js';
import {unzip} from '../incidents/unzip.js';
import {inside} from '../incidents/geometry.js';
import {tps} from '../incidents/adapters/tps.js';
import {nws} from '../incidents/adapters/nws.js';
import {gdelt, parse} from '../incidents/adapters/gdelt.js';
import {createIncidentFeed} from '../incidents/index.js';
import {kindOf, ART} from '../incidents/icons.js';

const NOW = Date.UTC(2027, 0, 2, 4, 15), fits = L => { for (const f of L) assert.equal(problem(f), '', JSON.stringify(f)); return L; };
const answer = (body, status = 200, headers = {}) => new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), {status, headers});

// --- Toronto Police
const call = (type, code, streets, o = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-79.2417478, 43.7743299]}, properties: {OCCURRENCE_TIME: 1798858327000, DIVISION: 'D43', CALL_TYPE: type, CALL_TYPE_CODE: code, CROSS_STREETS: streets, ...o}});
{
  const [a, b, c, d, e] = fits(tps().normalize({features: [call('THEFT', 'THE', 'BELLAMY RD N - CONFEDERATION PARK TRL'), call('SOUND OF GUNSHOTS', 'SOUGU', 'JANE ST - JANE ST'), call('HAZARD', 'HAZ', null, {DIVISION: 'HP'}), call('FIRE ALARM', 'FIRAL', "O'CONNOR DR - ST CLAIR AVE E"), call('FIRE', 'FIR', 'A ST - B ST'), {...call('THEFT', 'THE', 'X - Y'), geometry: null}]}));
  assert.equal(a.properties.title, 'Theft');
  assert.match(a.properties.description, /near Bellamy Rd N and Confederation Park Trl, 43 Division\./);
  assert.equal(a.properties.timestamp, '2027-01-02T02:52:07.000Z');
  assert.equal(a.properties.severity, 'LOW');
  assert.equal(a.where.precision, 'intersection');
  assert.equal(b.where.name, 'Jane St');
  assert.equal(b.properties.severity, 'HIGH');
  assert.equal(c.properties.category, 'INFRASTRUCTURE');
  assert.equal(d.where.name, "O'Connor Dr and St Clair Ave E");
  assert.deepEqual([d, e].map(f => f.properties.severity), ['LOW', 'HIGH']);
  const twice = (div, min, o = {}) => call('PERSONAL INJURY COLLISION', 'PIACC', 'X ST - 4315 KINGSTON RD', {DIVISION: div, OCCURRENCE_TIME: 1798858327000 + min * MIN, ...o});
  const one = tps().normalize({features: [twice('HP', 50), twice('D43', 0)]});
  assert.deepEqual([one.length, one[0].properties.timestamp, one[0].where.name], [1, '2027-01-02T02:52:07.000Z', 'X St and Kingston Rd'], 'highway patrol logs the same collision again; no house numbers');
  assert.equal(tps().normalize({features: [twice('D43', 0), twice('D43', 50)]}).length, 2, 'two calls to one division are two calls');
  const again = tps().normalize({features: [{...call('THEFT', 'THE', 'BELLAMY RD N - CONFEDERATION PARK TRL'), id: 99}]})[0];
  assert.equal(again.properties.id, a.properties.id, 'same call, same id, after the source renumbers its rows');
  await assert.rejects(tps().read({fetch: async () => answer({error: {message: 'Service down'}})}), /Service down/);
}

// --- US weather service
const SQUARE = {type: 'Polygon', coordinates: [[[-100, 30], [-98, 30], [-98, 32], [-100, 32], [-100, 30]]]};
const alert = (event, severity, o = {}, geometry = null) => ({id: 'x', type: 'Feature', geometry, properties: {'@id': 'https://api.weather.gov/alerts/urn:1', id: 'urn:' + event, event, severity, areaDesc: 'Southwest Utah; Zion', affectedZones: ['https://api.weather.gov/zones/forecast/UTZ122', 'https://api.weather.gov/zones/forecast/UTZ123', 'https://api.weather.gov/zones/forecast/UTZ124'],
  sent: '2027-01-01T20:39:00-07:00', expires: '2027-01-02T02:00:00-07:00', ends: null, description: '* WHAT...South winds\n35 mph.', parameters: {NWSheadline: ['HIGH WIND WARNING UNTIL 2 AM']}, ...o}});
const zones = {forecast: {UTZ122: [-113, 37], UTZ123: [-112, 37], UTZ124: [-110.9, 37]}, county: {KYC001: [-85, 37]}};
{
  const L = fits(nws().normalize({zones, alerts: [alert('High Wind Warning', 'Severe'), alert('Flash Flood Warning', 'Extreme', {}, SQUARE), alert('Child Abduction Emergency', 'Unknown', {description: 'Jane Doe, 7, taken by John Doe', affectedZones: ['https://api.weather.gov/zones/county/KYC001']}), alert('Hydrologic Outlook', 'Unknown'), alert('Winter Storm Warning', 'Severe', {expires: '2027-01-01T20:00:00-07:00'}), alert('Flood Watch', 'Severe', {affectedZones: ['https://api.weather.gov/zones/forecast/XXZ999']})]}, NOW));
  assert.deepEqual(L.map(f => f.properties.title), ['High Wind Warning, Southwest Utah and 1 more', 'Flash Flood Warning, Southwest Utah and 1 more', 'Child Abduction Emergency, Southwest Utah and 1 more'], 'outlooks, expired alerts and alerts without a place are left out');
  const put = (e, sev, description) => alert(e, sev, {description}, SQUARE), kept = nws().normalize({zones, alerts: [put('Red Flag Warning', 'Severe'), put('Fire Warning', 'Unknown'), put('Evacuation Immediate', 'Unknown', 'A wildfire is moving toward the town'), put('Evacuation Immediate', 'Unknown', 'The dam may fail'), put('Flash Flood Warning', 'Severe', 'Flooding below the scar of a wildfire')]}, NOW);
  assert.deepEqual(kept.map(f => f.properties.title.split(',')[0]), ['Evacuation Immediate', 'Flash Flood Warning'], 'no wildfires for now');
  assert.deepEqual(L[0].geometry.coordinates, [-112, 37], 'the zone nearest the middle');
  assert.equal(L[0].properties.timestamp, '2027-01-02T03:39:00.000Z');
  assert.equal(L[0].until, '2027-01-02T09:00:00.000Z');
  assert.equal(L[0].area, undefined);
  assert.deepEqual([L[1].geometry.coordinates, L[1].properties.severity, L[1].area], [[-99, 31], 'CRITICAL', SQUARE]);
  assert.equal(L[2].properties.category, 'POLICE_FIRE');
  assert.doesNotMatch(JSON.stringify(L[2]), /Doe/, 'no names of children or suspects');
  const noZones = await nws().read({fetch: async u => String(u).startsWith('data/') ? answer('', 404) : answer({features: [alert('Flash Flood Warning', 'Extreme', {}, SQUARE)]})});
  assert.equal(nws().normalize(noZones, NOW).length, 1, 'outlined alerts survive a missing zone file');
  // a U shape: the middle of the box is outside it
  const at = inside({type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3], [0, 0]]]});
  assert.ok(at[1] < 1 || at[0] < 1 || at[0] > 2, 'inside the shape: ' + at);
}

// --- GDELT
const event = (id, o = {}) => { const r = Array(61).fill(''); Object.assign(r, {0: id, 1: '20270102', 25: '1', 27: '193', 28: '19', 51: '4', 52: 'Goma, Nord-Kivu, Congo', 53: 'CG', 56: '-1.67', 57: '29.22', 58: '-2', 59: '20270102041500', 60: 'https://a.example/1'}, o); return r.join('\t'); };
const mention = (id, outlet, o = {}) => { const r = Array(14).fill(''); Object.assign(r, {0: id, 3: '1', 4: outlet, 5: `https://${outlet}/story-${outlet}`, 6: '1', 11: '80'}, o); return r.join('\t'); };
function zip(text) {
  const raw = Buffer.from(text), body = deflateRawSync(raw), h = Buffer.alloc(30), d = Buffer.alloc(46), e = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50); h.writeUInt16LE(1, 26); d.writeUInt32LE(0x02014b50); d.writeUInt16LE(8, 10); d.writeUInt32LE(body.length, 20); d.writeUInt32LE(raw.length, 24); d.writeUInt16LE(1, 28);
  e.writeUInt32LE(0x06054b50); e.writeUInt32LE(31 + body.length, 16);
  return new Uint8Array(Buffer.concat([h, Buffer.from('a'), body, d, Buffer.from('a'), e]));      // sizes only in the directory, as GDELT may do
}
{
  assert.equal(await unzip(zip('hello').buffer), 'hello');
  const E = [event('1'), event('2', {27: '195'}), event('3', {52: 'Washington, District of Columbia, United States', 53: 'US', 58: 'DC', 17: 'IRN'}), event('4', {51: '1', 52: 'Iran', 58: 'IR'}), event('5', {58: 'x', 52: 'Nesbo, Norway', 53: 'NO'}), event('6', {1: '20261220', 58: 'y'}), event('7', {27: '030', 28: '03', 58: 'z'})].join('\n');
  const V = (id, lat, lon, code) => event(id, {58: 'v' + id, 52: 'Kinshasa, Congo', 27: code, 56: lat, 57: lon});      // 8: vague, in a capital; 9: the same elsewhere; 10: says what happened
  const E2 = [V('8', '-4.32', '15.31', '190'), V('9', '-6', '20', '190'), V('10', '-4.31', '15.3', '194'), event('11', {58: 'DC', 52: 'Washington, United States', 53: 'US', 27: '195', 56: '38.9', 57: '-77.03', 7: 'USA'}), event('12', {58: 'v12'})].join('\n'), M2 = ['8', '9', '10', '11'].flatMap(id => ['a', 'b', 'c'].map(o => mention(id, o + '.example'))).concat(['a', 'b', 'c'].map(o => mention('12', o + '.example', {5: `https://${o}.example/news/same-copy`}))).join('\n');
  const M = ['1 a', '1 b', '2 c', '2 d', '2 e', '3 a', '3 b', '3 c', '4 a', '4 b', '4 c', '5 a', '5 b', '6 a', '6 b', '6 c', '7 a', '7 b', '7 c'].map(s => mention(s[0], s[2] + '.example')).concat(mention('5', 'unsure.example', {11: '20'})).join('\n');
  const asked = [], g = gdelt(), fetch = async u => { asked.push(u); return u === 'data/countries.json' ? answer({CD: [-4.325, 15.322, 'Congo']}) : u.endsWith('lastupdate.txt') ? answer('1 x http://data.gdeltproject.org/gdeltv2/20270102041500.export.CSV.zip\n') : u.includes('20270102041500') ? answer(zip(u.includes('export') ? E : M)) : answer('', 404); };
  const L = fits(g.normalize(await g.read({fetch, now: NOW}), NOW - 6 * MIN));
  assert.equal(L[0].properties.timestamp, '2027-01-02T04:09:00.000Z', 'never in the future');
  assert.equal(L.length, 1, 'only the event that several outlets place in one town: ' + L.map(f => f.properties.title));
  assert.equal(L[0].properties.title, 'Air strike reported, Goma, Congo', 'named after what most outlets report');
  assert.match(L[0].properties.description, /^5 outlets: /);
  assert.deepEqual([L[0].properties.id, L[0].properties.severity, L[0].where.precision], ['GDELT_-2_19_20270102', 'CRITICAL', 'city']);
  assert.ok(asked.some(u => u.includes('20270102013000')), 'reads back three hours');
  const cap = g.normalize({parsed: [parse(E2, M2)], capitals: [[-4.325, 15.322], [38.895, -77.037]]}, NOW);
  assert.deepEqual(cap.map(f => f.properties.id), ['GDELT_v9_19_20270102', 'GDELT_v10_19_20270102'], 'in a capital, vague reports and what its own government does elsewhere do not count; one article on three sites is one');
  asked.length = 0; await g.read({fetch, now: NOW});
  assert.ok(!asked.some(u => u.includes('20270102041500')), 'a file is fetched once');
}

// --- merging, pace, failures
const inc = (id, timestamp, o = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [1, 2]}, where: {precision: 'city', name: ''}, properties: {id, title: 't', description: '', category: 'CONFLICT', severity: 'LOW', source: id.split('_')[0], timestamp, region: 'GLOBAL', url: null}, ...o});
{
  const old = inc('NWS_1', '2027-01-02T01:00:00Z'), fresh = inc('NWS_1', '2027-01-02T02:00:00Z'), other = inc('GDELT_1', '2027-01-02T03:00:00Z');
  assert.deepEqual(merge([[old, fresh], [other, old]]), [other, fresh]);
  for (const [bad, why] of [[{geometry: {type: 'Point', coordinates: [200, 0]}}, 'bad coordinates'], [{geometry: {type: 'Point', coordinates: [0, 0]}}, 'bad coordinates'], [{properties: {...old.properties, severity: 'HUGE'}}, 'bad severity: HUGE'], [{properties: {...old.properties, extra: 1}}, 'wrong fields'], [{properties: {...old.properties, id: '1'}}, 'bad id']]) assert.equal(problem({...old, ...bad}), why);

  let t = NOW, up = true, reads = 0, seen = [];
  const good = {source: 'NWS', every: 2 * MIN, dropAfter: 60 * MIN, credit: 'c', read: async () => { reads++; if (!up) throw new Error('down'); return [inc('NWS_1', '2027-01-02T04:00:00Z'), inc('NWS_2', '2027-01-02T04:00:00Z', {until: new Date(NOW + 5 * MIN).toISOString()}), inc('bad', 'x')]; }, normalize: r => r};
  const dead = {source: 'GDELT', every: 15 * MIN, dropAfter: 60 * MIN, credit: 'c', read: async () => { throw Object.assign(new Error('asked us to slow down'), {retryAfter: 40 * MIN}); }, normalize: r => r};
  const warn = console.warn; console.warn = () => {};
  const feed = createFeed({adapters: [dead, good], now: () => t, onUpdate: c => seen.push(c)});
  const r = await feed.refresh();
  assert.deepEqual(r.map(x => x.status), ['rejected', 'fulfilled'], 'one source down, the other still arrives');
  let c = feed.collection();
  assert.deepEqual([c.type, c.features.length, c.sources.NWS.ok, c.sources.GDELT.ok, c.sources.GDELT.error], ['FeatureCollection', 2, true, false, 'asked us to slow down']);
  assert.equal(seen.length, 2, 'the page hears after each source');
  t += MIN; await feed.refresh(); assert.equal(reads, 1, 'not before its time');
  await Promise.all([feed.refresh({force: true}), feed.refresh({force: true})]); assert.equal(reads, 2, 'never read twice at once');
  up = false; t += 6 * MIN; await feed.refresh();
  c = feed.collection();
  assert.deepEqual([c.features.map(f => f.properties.id), c.sources.NWS.ok], [['NWS_1'], false], 'keeps the last good answer, without what has ended');
  assert.equal((await feed.refresh()).length, 0, 'waits before trying a failed source again');
  t += 60 * MIN; assert.equal(feed.collection().features.length, 0, 'an answer that is too old leaves the map');
  console.warn = warn;
}
// --- symbols
{
  const k = (title, source = 'TPS_CAD') => kindOf({properties: {title, source}});
  for (const [t, want] of Object.entries({'Shooting': 'gun', 'Sound of gunshots': 'gun', 'Person with a gun': 'gun', 'Person with a knife': 'knife', 'Stabbing': 'knife', 'Explosion': 'boom', 'Bomb threat': 'bomb', 'Fire': 'fire', 'Fire alarm': 'fire', 'Personal injury collision': 'crash', 'Impaired driver': 'crash', 'Break & enter in progress': 'door', 'Robbery': 'theft', 'Assault just occurred': 'fist', 'Fight': 'fist', 'Dispute': 'anger', 'Missing vulnerable person': 'search', 'Demonstration': 'protest', 'Hazard': 'works', 'Unknown trouble': 'question', 'Check well-being': 'police'})) assert.equal(k(t), want, t);
  for (const [t, want] of Object.entries({'Bombing reported, Kyiv, Ukraine': 'boom', 'Air strike reported, Gaza, Israel': 'boom', 'Shelling or rocket fire reported, Kherson, Ukraine': 'boom', 'Shooting or small-arms fighting reported, Lagos, Nigeria': 'gun', 'Fighting reported, Goma, Congo': 'swords', 'Violent attack reported, Winterthur, Switzerland': 'fist', 'Strike or boycott reported, Bombay, India': 'protest'})) assert.equal(k(t, 'GDELT'), want, t);
  for (const [t, want] of Object.entries({'Winter Storm Warning': 'snow', 'High Wind Warning': 'wind', 'Flash Flood Warning': 'wave', 'Severe Thunderstorm Warning': 'bolt', 'Tornado Warning': 'tornado', 'Child Abduction Emergency': 'search', 'Fire Warning': 'fire', 'Civil Danger Warning': 'warning', 'Ice Storm Warning': 'snow', 'Police note': 'warning'})) assert.equal(k(t, 'NWS'), want, t);
  for (const f of ['gun', 'police', 'warning']) assert.ok(ART[f]);
}
console.log('incidents: all checks passed');

if (process.argv.includes('--live')) {
  const local = u => String(u).startsWith('data/') ? Promise.resolve(answer(readFileSync(new URL('../' + u, import.meta.url), 'utf8'))) : fetch(u);
  const feed = createIncidentFeed({fetch: local}); await feed.refresh();
  const c = feed.collection(); fits(c.features); console.log(c.sources);
  for (const f of c.features.slice(0, 15)) console.log(f.properties.severity.padEnd(8), f.properties.title);
}
