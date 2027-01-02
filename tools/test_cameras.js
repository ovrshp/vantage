// Which cameras an incident gets, and the list the page reads. Run: node tools/test_cameras.js
const assert = require('assert'), {nearest, far} = require('../cameras.js'), {cams} = require('../data/cameras.json');
const f = (lng, lat, precision, area) => ({geometry: {coordinates: [lng, lat]}, where: {precision}, area});
const L = Object.entries(cams).flatMap(([s, v]) => v.map(([id, n, lat, lng]) => ({k: s + id, n, lat, lng})));
const at = nearest(L, f(-79.3826, 43.6452, 'intersection'));
assert.equal(at[0].c.n, 'University Ave & Front St W / York St'); assert.equal(at.length, 3); assert(at[0].d <= at[1].d && at[1].d <= at[2].d);
assert.equal(nearest(L, f(-79.3826, 43.6452, 'city')).length, 0, 'only the town is known: no camera');
assert.equal(nearest(L, f(-85, 50, 'intersection')).length, 0, 'nothing within 2 km');
const box = {type: 'Polygon', coordinates: [[[-79.4, 43.64], [-79.38, 43.64], [-79.38, 43.66], [-79.4, 43.66], [-79.4, 43.64]]]};
assert(nearest(L, f(-79.3805, 43.6452, 'area', box)).every(o => o.c.lng > -79.4 && o.c.lng < -79.38), 'only cameras inside the alert area');
assert.equal(far(.04), 'less than 100 m'); assert.equal(far(.34), '300 m'); assert.equal(far(1.26), '1.3 km');
const BOX = {TOR: [43.5, -79.7, 43.9, -79.1], BC: [48.2, -139.1, 60.1, -114], LON: [51.2, -.6, 51.75, .4], CAL: [32.4, -124.5, 42.1, -114]};
for (const [s, v] of Object.entries(cams)) { const b = BOX[s], out = v.filter(c => c[2] < b[0] || c[2] > b[2] || c[3] < b[1] || c[3] > b[3]); console.log(s, v.length, 'cameras,', out.length, 'outside its region', out.slice(0, 5)); }
console.log('ok');
