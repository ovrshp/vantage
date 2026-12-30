// The briefing's rules for where a story happened: node tools/test_briefing.js
const B = require('../briefing.js'), p = (name, lvl, iso = 'XX') => ({name, lvl, iso, lat: 10, lng: 10});
const T = [
  ['Two jets collide on Tucson airport taxiway', [], {n: 'Tucson Airport', lat: 32.1, lng: -110.9, iso: 'US'}, 'pin Tucson Airport'],
  ['Russian air attack hits buildings in Kyiv', [p('Kyiv', 'city'), p('Russia', 'country')], null, 'city Kyiv'],
  ['Tanker struck by projectile at Saudi Jazan refinery, UKMTO says', [p('Jizan', 'city'), p('United Kingdom', 'country')], null, 'city Jazan'],
  ['Eight dead as Leverkusen house collapses after blast', [p('Leverkusen', 'city')], null, 'city Leverkusen'],
  ['Iran says two tankers caught fire in Hormuz', [p('Iran', 'country')], null, 'sea Strait of Hormuz'],
  ['Landslide in southern Peru kills at least 23 people', [p('Peru', 'country')], null, 'country Peru'],
  ['Russian strike leaves hundreds of miners trapped in Kryvyi Rih', [p('Moscow', 'city')], null, 'city Kryvyi Rih'],
  // talk, plans and background are not events, and a country that acts is not where it happened
  ['Rubio says Cuba\'s leadership must begin a process of change', [p('Cuba', 'country')], null, null],
  ['China urges Trump to halt military action in Cuba', [p('Cuba', 'country')], null, null],
  ['Cuba detains dissidents after US strike on Havana', [p('Havana', 'city'), p('Cuba', 'country')], null, null],
  ['Israeli reservist charged over bets on Iran strikes', [p('Iran', 'country')], null, null],
  ['North Korea fires several suspected ballistic missiles off west coast', [p('North Korea', 'country')], null, null],
];
let bad = 0;
for (const [t, places, loc, want] of T) { const w = B.where({t, places, loc}), got = w ? `${w.kind} ${w.name}` : null; if (got !== want || (w && w.exact !== !!loc)) { bad++; console.log('WRONG', t, '| got', got, '| want', want); } }
const cut = B.brief('The first sentence is long enough to be told on its own, all of it. The second one was cut off by the…'); if (cut !== 'The first sentence is long enough to be told on its own, all of it.') { bad++; console.log('WRONG brief:', cut); }
const S = (n, lat, lng, score) => ({score, w: {name: n, lat, lng, exact: true}}), r = B.route([S('a', 10, 10, 9), S('b', 11, 11, 8.5), S('c', 50, 80, 8), S('a2', 10.05, 10.05, 3)]);
if (r.map(s => s.w.name).join() !== 'a,c,b' || r[0].also.length !== 1) { bad++; console.log('WRONG route', r.map(s => s.w.name).join()); }
console.log(bad ? `${bad} wrong` : `All ${T.length + 2} checks passed`); process.exit(bad ? 1 : 0);
