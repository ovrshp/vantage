// Live incidents from open sources, as one GeoJSON FeatureCollection. How to use it and how to add a source: docs/HANDOFF.md, "Incident feeds".
import {createFeed} from './feed.js?v=1798870829';
import {tps} from './adapters/tps.js?v=1798870829';
import {nws} from './adapters/nws.js?v=1798870829';
import {gdelt} from './adapters/gdelt.js?v=1798870829';
export {kindOf, ART} from './icons.js?v=1798870829';

export const createIncidentFeed = (o = {}) => createFeed({adapters: [tps(), nws(), gdelt()], ...o});
