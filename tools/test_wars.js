// The war maps the page reads: every war has its text, every item its layer, no dead icon, names read well. Run: node tools/test_wars.js
const assert = require('assert'), {TEXT, areaName} = require('../wars.js'), {wars} = require('../data/wars.json');
const BOX = {yemen: [11, 41, 20, 55], ethiopia: [2, 21, 24, 49], haiti: [17.5, -75, 20.6, -71]};
assert.deepEqual(wars.map(w => w.k).sort(), Object.keys(TEXT).sort());
for (const w of wars) {
  const L = new Set(w.layers.map(l => l.k)), all = [...w.areas, ...w.lines, ...w.points], b = BOX[w.k];
  assert(w.areas.length && /^https:\/\/www\.google\.com\/maps\/d\/viewer\?mid=/.test(w.src) && !isNaN(new Date(w.edited)));
  for (const x of all) assert(L.has(x.g), `${w.k}: ${x.n} has no layer`);
  for (const a of w.areas) { assert(/^#[0-9a-f]{6}$/.test(a.col) && a.km > 0, a.n); assert(a.at[1] > b[0] && a.at[1] < b[2] && a.at[0] > b[1] && a.at[0] < b[3], `${w.k}: ${a.n} is elsewhere`); }
  for (const p of w.points) assert(p.ic == null || w.icons[p.ic], p.n);
  console.log(w.k, all.length, 'items in', L.size, 'layers, last changed', w.edited);
}
assert.deepEqual(areaName('yemen', {n: 'PLC/Islah-Marib'}, 'Government forces (PLC)'), {n: 'Government forces (PLC)', sub: 'Marib · Government (PLC), Islah party'});
assert.equal(areaName('haiti', {n: 'Gran Grif'}, 'Gang areas').n, 'Gran Grif');
assert(TEXT.haiti.re.test('Haiti police retake a port') && !TEXT.yemen.re.test('Marina opens in Spain'));
console.log('ok');
// the Haiti map's Havana pins, drawn in the Cuba tab
const cu = require('../data/cuba-pins.json');
assert(/mid=/.test(cu.src) && !isNaN(new Date(cu.edited)));
for (const p of cu.pins) assert(p.n && cu.icons[p.ic] && p.lat > 19.5 && p.lat < 24 && p.lng > -85.2 && p.lng < -79.5, p.n);
console.log('Cuba pins', cu.pins.length);
