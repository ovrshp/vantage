// Live incidents from open sources, as one GeoJSON FeatureCollection. How to use it and how to add a source: docs/HANDOFF.md, "Incident feeds".
import {createFeed} from './feed.js';
import {tps} from './adapters/tps.js';
import {nws} from './adapters/nws.js';
import {gdelt} from './adapters/gdelt.js';

export const createIncidentFeed = (o = {}) => createFeed({adapters: [tps(), nws(), gdelt()], ...o});
