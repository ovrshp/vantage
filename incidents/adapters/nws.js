// US National Weather Service: active severe weather and civil emergency alerts.
import {feature, MIN} from '../types.js?v=1798870532';
import {get} from '../http.js?v=1798870532';
import {inside} from '../geometry.js?v=1798870532';

const URL_ = 'https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe,Unknown';
const ZONES = 'data/nws-zones.json';     // tools/build_nws_zones.py
// The weather service leaves the severity of these "Unknown". Unknown alerts not listed here (outlooks, air quality) are left out.
const UNRATED = {
  'Avalanche Warning': 'HIGH', 'Avalanche Watch': 'MEDIUM', 'Child Abduction Emergency': 'HIGH', 'Blue Alert': 'HIGH', 'Law Enforcement Warning': 'HIGH',
  'Civil Emergency Message': 'HIGH', 'Local Area Emergency': 'HIGH', 'Fire Warning': 'HIGH', 'Hazardous Materials Warning': 'HIGH', '911 Telephone Outage': 'MEDIUM', '911 Telephone Outage Emergency': 'MEDIUM',
  'Civil Danger Warning': 'CRITICAL', 'Evacuation Immediate': 'CRITICAL', 'Shelter In Place Warning': 'CRITICAL', 'Nuclear Power Plant Warning': 'CRITICAL', 'Radiological Hazard Warning': 'CRITICAL',
};
// Pavle, 2 Jan 2027: no wildfires "for the time being". Floods on old burn scars are floods and stay.
const WILDFIRES = false;
const wild = p => /^(Red Flag|Fire Weather|Extreme Fire|Fire Warning)/.test(p.event) || (CIVIL.has(p.event) && /\b(wild|brush|forest|grass) ?fires?\b/i.test([p.headline, p.description].join(' ')));
const RATED = {Extreme: 'CRITICAL', Severe: 'HIGH', Moderate: 'MEDIUM', Minor: 'LOW'};
const CIVIL = new Set(Object.keys(UNRATED).filter(e => !/^(Avalanche|911)/.test(e)));
const iso = s => new Date(s).toISOString();

function short(s, max = 700) {
  s = (s || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), dot = cut.lastIndexOf('. ');
  return dot > max / 2 ? cut.slice(0, dot + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

/** Most alerts name forecast zones instead of drawing an outline: take the named zone nearest to the middle of them all. */
function zonePoint(urls, zones) {
  const pts = (urls || []).map(u => { const [kind, id] = u.split('/').slice(-2); return zones?.[kind]?.[id]; }).filter(Boolean);
  if (!pts.length) return null;
  const mid = [0, 1].map(i => pts.reduce((s, p) => s + p[i], 0) / pts.length), far = p => (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2;
  return pts.reduce((a, b) => far(b) < far(a) ? b : a);
}

function one(a, zones) {
  const p = a.properties, severity = RATED[p.severity] || UNRATED[p.event];
  const at = a.geometry ? inside(a.geometry) : zonePoint(p.affectedZones, zones);
  if (!severity || !at || (!WILDFIRES && wild(p))) return null;
  const areas = (p.areaDesc || '').split(';').map(s => s.trim()).filter(Boolean);
  const name = areas.length > 1 ? `${areas[0]} and ${areas.length - 1} more` : areas[0] || '';
  // these name children and suspects: link to the alert, keep no names here
  const text = /^(Child Abduction|Blue Alert)/.test(p.event) ? 'Official alert. Names and descriptions are in the alert itself.' : [p.parameters?.NWSheadline?.[0], p.description].filter(Boolean).join('. ');
  return feature(at, {
    id: 'NWS_' + p.id,
    title: name ? `${p.event}, ${name}` : p.event,
    description: short(text),
    category: CIVIL.has(p.event) ? 'POLICE_FIRE' : /^911/.test(p.event) ? 'INFRASTRUCTURE' : 'WEATHER',
    severity,
    source: 'NWS',
    timestamp: iso(p.sent),
    region: 'US',
    url: p['@id'] || a.id || null,
  }, {precision: 'area', name: areas.join('; ')}, {until: iso(p.ends || p.expires), ...(a.geometry && {area: a.geometry})});
}

/** @returns {import('../types.js').Adapter} */
export function nws({zonesUrl = ZONES} = {}) {
  let zones = null;
  return {
    source: 'NWS', every: 2 * MIN, dropAfter: 60 * MIN,      // the service asks for 30 seconds or more between reads
    credit: 'US National Weather Service',
    async read({fetch}) {
      const [d] = await Promise.all([
        get(fetch, URL_, 'json', {headers: {Accept: 'application/geo+json'}}),
        zones || get(fetch, zonesUrl, 'json', {cache: 'default'}).then(z => { zones = z; }, e => console.warn('NWS zones: ' + e.message)),   // without it, alerts that have an outline still show
      ]);
      if (!Array.isArray(d.features)) throw new Error('no list of alerts in the answer');
      return {alerts: d.features, zones};
    },
    normalize: ({alerts, zones}, now) => alerts.filter(a => Date.parse(a.properties.ends || a.properties.expires) > now).map(a => one(a, zones)).filter(Boolean),
  };
}
