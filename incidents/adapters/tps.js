// Toronto Police Service, Calls for Service: the calls of about the last four hours, at the nearest crossing.
import {feature, MIN} from '../types.js?v=1798870665';
import {get} from '../http.js?v=1798870665';

const URL_ = 'https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/C4S_Public_NoGO/FeatureServer/0/query?where=1%3D1&outFields=OCCURRENCE_TIME,DIVISION,CALL_TYPE_CODE,CALL_TYPE,CROSS_STREETS&outSR=4326&f=geojson';
const PAGE = 'https://www.tps.ca/data-maps/';

// first match wins; anything else is LOW
const SEVERITY = [
  ['CRITICAL', /\b(SHOOTING|STABBING|EXPLOSION|HOSTAGE|HOMICIDE)\b/],
  ['HIGH', /GUN|KNIFE|WEAPON|ROBBERY|IN PROGRESS|GAS LEAK|^FIRE$|MISSING CHILD|ABDUCT|BOMB/],
  ['MEDIUM', /ASSAULT|BREAK & ENTER|FIGHT|PERSONAL INJURY|IMPAIRED|HAZARD|MISSING|DEMONSTRATION|THREAT/],
];
const INFRA = /HAZARD|TRAFFIC OBSTRUCT|GAS LEAK|WIRES/;
const sentence = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const street = s => s.trim().toLowerCase().replace(/(^|[\s'(-])[a-z]/g, c => c.toUpperCase());

function one(f) {
  const p = f.properties, type = (p.CALL_TYPE || '').trim(), [lon, lat] = f.geometry?.coordinates || [];
  const streets = (p.CROSS_STREETS || '').split(/\s+-(?:\s+|$)|^-\s+/).map(t => street(t.replace(/^\s*\d+ (?=\D)/, ''))).filter(Boolean), near = [...new Set(streets)].join(' and ');
  const unit = /^D(\d+)$/.exec(p.DIVISION || '');
  return feature([lon, lat], {
    // OBJECTID is handed out again at every refresh, so the id is made of what does not change: time, type and crossing
    id: `TPS_CAD_${p.OCCURRENCE_TIME / 1000}_${p.CALL_TYPE_CODE}_${lat?.toFixed(5)}_${lon?.toFixed(5)}`,
    title: sentence(type),
    description: `Call to Toronto Police${near ? ` near ${near}` : ''}${unit ? `, ${unit[1]} Division` : ''}. A call is a request for help, not a confirmed crime. Police give the nearest crossing, not the address.`,
    category: INFRA.test(type) ? 'INFRASTRUCTURE' : 'POLICE_FIRE',
    severity: SEVERITY.find(([, re]) => re.test(type))?.[0] || 'LOW',
    source: 'TPS_CAD',
    timestamp: new Date(p.OCCURRENCE_TIME).toISOString(),
    region: 'CANADA',
    url: PAGE,
  }, {precision: 'intersection', name: near});
}

/** @returns {import('../types.js').Adapter} */
export const tps = () => ({
  source: 'TPS_CAD', every: 2 * MIN, dropAfter: 60 * MIN,
  credit: 'Toronto Police Service. Contains information licensed under the Open Government Licence – Ontario.',
  async read({fetch}) {
    const d = await get(fetch, URL_);
    if (!Array.isArray(d.features)) throw new Error(d.error?.message || 'no list of calls in the answer');   // ArcGIS reports errors with status 200
    return d;
  },
  normalize(d) {
    // a collision is often logged twice, by the local division and by highway patrol: one entry, the first
    const calls = d.features.filter(f => f.geometry && f.properties.OCCURRENCE_TIME).sort((a, b) => a.properties.OCCURRENCE_TIME - b.properties.OCCURRENCE_TIME), first = new Map();
    return calls.filter(f => {
      const p = f.properties, k = p.CALL_TYPE_CODE + f.geometry.coordinates.map(n => n.toFixed(4)), local = /^D\d+$/.test(p.DIVISION || '');
      if (!first.has(k)) first.set(k, local);
      else if (first.get(k) !== local) return false;
      return true;
    }).map(one);
  },
});
