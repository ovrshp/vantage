// The one shape every incident has, whatever source it came from. No build step: editors read the types from these comments.

/** @typedef {'CONFLICT'|'WEATHER'|'POLICE_FIRE'|'INFRASTRUCTURE'} Category */
/** @typedef {'LOW'|'MEDIUM'|'HIGH'|'CRITICAL'} Severity */
/** @typedef {'GDELT'|'ACLED'|'TPS_CAD'|'TORONTO_OPEN'|'PULSEPOINT'|'SOCRATA'|'NWS'} Source */
/** @typedef {'CANADA'|'US'|'GLOBAL'} Region */

/**
 * @typedef {Object} IncidentProperties
 * @property {string} id           "<source>_<id at the source>", the same every time the source is read
 * @property {string} title        short headline or type of incident
 * @property {string} description  summary or dispatch notes
 * @property {Category} category
 * @property {Severity} severity
 * @property {Source} source
 * @property {string} timestamp    ISO 8601, UTC
 * @property {Region} region
 * @property {string|null} url     link to the source, or null
 */

/**
 * How sure the point is. It sits beside `properties`, which keeps exactly the agreed fields.
 *   intersection  the nearest crossing, as the police publish it; never the address
 *   area          a point inside an area the alert covers; `area` holds the outline when the source gives one
 *   city          only the town or city is known: not an exact place, so no ordinary pin
 * @typedef {Object} Where
 * @property {'intersection'|'area'|'city'} precision
 * @property {string} name
 */

/**
 * @typedef {Object} IncidentFeature
 * @property {'Feature'} type
 * @property {{type: 'Point', coordinates: [number, number]}} geometry   longitude, latitude
 * @property {IncidentProperties} properties
 * @property {Where} where
 * @property {Object} [area]    Polygon or MultiPolygon
 * @property {string} [until]   ISO 8601, UTC: gone from the map after this
 */

/**
 * @typedef {Object} SourceStatus
 * @property {boolean} ok        the last try worked
 * @property {string|null} at    when it was last read
 * @property {number} count
 * @property {string} [error]    why the last try failed
 * @property {string} credit     must be shown wherever the data is
 */

/**
 * @typedef {Object} IncidentCollection
 * @property {'FeatureCollection'} type
 * @property {IncidentFeature[]} features   newest first
 * @property {Object<string, SourceStatus>} sources
 */

/**
 * One source. `read` fetches, `normalize` turns the answer into features and touches nothing else, so it can be tested alone.
 * @typedef {Object} Adapter
 * @property {Source} source
 * @property {number} every       milliseconds between reads
 * @property {number} dropAfter   milliseconds without a good read after which its incidents leave the map
 * @property {string} credit
 * @property {(ctx: {fetch: typeof fetch, now: number}) => Promise<any>} read
 * @property {(raw: any, now: number) => IncidentFeature[]} normalize
 */

const ONE_OF = {
  category: ['CONFLICT', 'WEATHER', 'POLICE_FIRE', 'INFRASTRUCTURE'],
  severity: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
  source: ['GDELT', 'ACLED', 'TPS_CAD', 'TORONTO_OPEN', 'PULSEPOINT', 'SOCRATA', 'NWS'],
  region: ['CANADA', 'US', 'GLOBAL'],
};
const FIELDS = ['id', 'title', 'description', 'category', 'severity', 'source', 'timestamp', 'region', 'url'];
export const MIN = 60e3;

/** @returns {IncidentFeature} */
export function feature(lonLat, properties, where, extra = {}) {
  return {type: 'Feature', geometry: {type: 'Point', coordinates: lonLat}, properties, where, ...extra};
}

/** What is wrong with a feature, or '' when it fits the schema. */
export function problem(f) {
  const p = f?.properties, c = f?.geometry?.coordinates;
  if (f?.type !== 'Feature' || f.geometry?.type !== 'Point' || !p) return 'not a point feature';
  if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isFinite) || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90 || (!c[0] && !c[1])) return 'bad coordinates';
  const keys = Object.keys(p);
  if (keys.length !== FIELDS.length || !FIELDS.every(k => k in p)) return 'wrong fields';
  for (const k in ONE_OF) if (!ONE_OF[k].includes(p[k])) return `bad ${k}: ${p[k]}`;
  if (!p.id.startsWith(p.source + '_') || p.id.length === p.source.length + 1) return 'bad id';
  if (!p.title || typeof p.description !== 'string') return 'no text';
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(p.timestamp) || Number.isNaN(Date.parse(p.timestamp))) return 'bad timestamp';
  if (p.url !== null && !/^https?:\/\//.test(p.url)) return 'bad url';
  return '';
}
