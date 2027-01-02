// node tools/test_satphoto.js [--live]   checks satphoto.js: the satellite grid and the choice of days; --live also reads the real archive
const assert = require('assert'), {core: C} = require('../satphoto.js');
// known squares: [lat, lng, square, UTM easting, northing] (Statue of Liberty and Greenwich-side London are standard references)
for (const [lat, lng, sq] of [[40.6892, -74.0445, '18TWL'], [51.5007, -.1246, '30UXC'], [23.1433, -82.3357, '17QLF'], [-33.86, 151.2, '56HLH'], [59.91, 10.75, '32VNM']]) assert(C.squares(lat, lng).some(q => q.z + q.band + q.sq === sq), sq);
const u = C.utm(40.6892, -74.0445); assert(Math.abs(u.E - 580735) < 30 && Math.abs(u.N - 4504695) < 30, JSON.stringify(u));
assert.equal(C.squares(49.99, 36.23).length, 2); assert.deepEqual(C.squares(89, 0), []);
const E = C.dayOf('2026-12-20'), day = (n, state, side, hide = 0) => ({d: E + n, state, side, hide});
const pick = l => { const r = C.choose(l, E); return [r.before && r.before.d - E, r.after && r.after.d - E]; };
assert.deepEqual(pick([day(-9, 'clear', 'before'), day(-1, 'clear', 'before'), day(0, 'clear', 'same'), day(2, 'cloud', 'after', 1), day(4, 'clear', 'after')]), [-9, 4]);
assert.deepEqual(pick([day(-5, 'snow', 'before'), day(1, 'part', 'after', .4), day(3, 'part', 'after', .2)]), [-5, 3]);
assert.deepEqual(pick([day(0, 'clear', 'same'), day(3, 'cloud', 'after', 1)]), [null, null]);
assert.equal(C.state({cloud: 0, snow: .8}), 'snow'); assert.equal(C.state({cloud: .9, snow: 0}), 'cloud');
console.log('ok');
if (process.argv.includes('--live')) (async () => {
  const at = '2026-12-12T12:00:00Z', r = await C.look({lat: 34.885, lng: 50.996, date: '2026-12-12', at}, undefined, undefined, C.dayOf('2026-12-30'));
  console.log(r.days.map(x => `${x.date} ${x.state} ${x.side}`).join('\n'), '\nnext', r.next);
  assert.equal(r.days.find(x => x.date === '2026-12-12').side, 'before');   // the pass was at about 07:15 UTC
  const c = await C.picture(r.days.find(x => x.state === 'clear').s, r.p, 4, 10); assert.equal(c.size, 400); assert(c.a.reduce((a, b) => a + b) / c.a.length > 20); console.log('live ok');
})();
