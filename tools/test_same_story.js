// node tools/test_same_story.js
const assert = require('assert'), {SameStory: S} = require('../same-story.js');
const at = h => new Date(Date.UTC(2026, 11, 28, 12) - h * 36e5).toISOString();
// background headlines, so common words weigh as little as they do in the live feed
const NOISE = ['Russia launches drones at Odesa port', 'Trump meets Senate leaders on budget', 'Iran holds naval drill in the Gulf', 'Israel approves new settlement plan', 'China tests rocket engine', 'US jobless claims fall', 'UK court rules on asylum hotels', 'France names new prime minister',
  'Ukraine says it struck a Russian refinery', 'US Senate passes defence bill', 'Cuba suffers another nationwide blackout', 'Trump threatens tariffs on Mexico', 'Germany votes on conscription', 'Iran rial falls to record low', 'Japan raises interest rates', 'Russia jails opposition activist']
  .map((t, i) => ({t, at: at(i)}));
const groups = (...L) => S.group([...L, ...NOISE]).filter(g => g[0] < L.length || g.some(i => i < L.length));
const one = (...L) => assert.strictEqual(groups(...L).length, 1, 'should be one story: ' + L.map(x => x.t).join(' | '));
const apart = (...L) => assert.strictEqual(groups(...L).length, L.length, 'should stay apart: ' + L.map(x => x.t).join(' | '));

one({t: 'UK says it cannot support US strikes on Cuba', at: at(1)}, {t: 'UK refuses to back US strikes on Cuba, citing lack of evidence', at: at(2)});
one({t: 'Israeli strikes kill 11 people in Gaza, emergency workers say', at: at(1)}, {t: 'Israeli strikes kill 11 people in Gaza', at: at(3)});
one({t: 'US strikes military targets in Havana, Cuba', at: at(1), ev: 'strike:US>CU'}, {t: 'Cuba says US aircraft attacked a facility in the capital', at: at(2), ev: 'strike:US>CU'});
apart({t: 'China condemns US strikes on Cuba', at: at(1)}, {t: 'Brazil condemns US strikes on Cuba', at: at(2)});
apart({t: 'Two oil tankers explode near Strait of Hormuz', at: at(1)}, {t: 'Gas carrier runs aground in Strait of Hormuz', at: at(2)});
apart({t: 'Israeli strikes kill 11 people in Gaza', at: at(1)}, {t: 'Israeli strikes kill 11 people in Gaza', at: at(90)});
// a shared live blog address does not make two different stories one
apart({t: 'Trump signs health care package into law', url: 'https://x.com/news/live-updates-today', at: at(1)}, {t: 'Earthquake shakes northern Chile', url: 'https://x.com/news/live-updates-today', at: at(2)});
// the most solid report leads, whatever the order
assert.deepStrictEqual(groups({t: 'US strikes Havana port', at: at(1), rank: 1}, {t: 'US strikes Havana port, killing three', at: at(3), rank: 9})[0], [1, 0]);
// repeated map points of one event become one pin that remembers how many it stands for
const pts = [{d: 1, n: 1}, {d: 1, n: 5}, {d: 2, n: 1}], out = S.mergePoints(pts, x => x.d, () => true, x => x.n);
assert.strictEqual(out.get(pts[0]), pts[1]); assert.strictEqual(pts[1].pts, 2); assert.strictEqual(out.size, 1);
console.log('same-story: all checks pass');
