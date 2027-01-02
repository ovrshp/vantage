/* North Star basemap: MapLibre GL (open source, in vendor/) over free tiles that need no key and have no daily cap.
   - Streets, borders and names: OpenFreeMap (OpenStreetMap data)
   - Satellite: EOxCloudless Sentinel-2 mosaic, 10 m per pixel, free for non-commercial use with the credit on the map
   Everything the app draws itself is deck.gl, on top (app.js). */
window.BASEMAP = (() => {
  const S2_YEAR = 2025;
  const SAT = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${S2_YEAR}_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`;
  const SAT_CREDIT = `<a href="https://cloudless.eox.at/" target="_blank" rel="noopener">EOxCloudless</a> by <a href="https://eox.at/" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data ${S2_YEAR})`;
  const OFM = 'https://tiles.openfreemap.org';

  /* one palette per map style. Navy for the default look; satellite has only lines and names over the picture */
  const LOOK = {
    dark: {bg: '#0d1527', green: '#0e172b', park: '#0f1a2f', water: '#040813', river: '#081022', building: '#131d32', minor: '#141e33', road: '#182338', main: '#22304a',
      country: '#7f93b8', state: '#25324b', tCountry: '#dfe6f4', tState: '#7486a8', tCity: '#b9c6de', tTown: '#9fb0cc', tWater: '#5d7196', tRoad: '#8494b3', halo: '#050b18'},
    map: {bg: '#f2f1ec', green: '#dfe9d5', park: '#d3e6c8', water: '#a9cfe4', river: '#a9cfe4', building: '#e2dfd8', minor: '#ffffff', road: '#ffffff', main: '#f7d58a',
      country: '#8b8597', state: '#c2bccb', tCountry: '#33303d', tState: '#7a7488', tCity: '#26262c', tTown: '#4c4c55', tWater: '#4d7f9c', tRoad: '#5f5f68', halo: '#ffffff'},
    sat: {minor: 'rgba(255,255,255,.16)', road: 'rgba(255,255,255,.26)', main: 'rgba(255,224,160,.38)',
      country: 'rgba(255,255,255,.72)', state: 'rgba(255,255,255,.3)', tCountry: '#ffffff', tState: '#d3dcec', tCity: '#ffffff', tTown: '#e6ecf7', tWater: '#b5cbe8', tRoad: '#e6ecf7', halo: 'rgba(3,8,23,.9)'},
  };
  const EN = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  // the tiles name Crimea twice, once by each side's official title: keep one, with the plain name
  const NAME = ['match', EN, 'Autonomous Republic of Crimea', 'Crimea', EN];
  const cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const zoomed = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
  const RANK = ['coalesce', ['get', 'rank'], 99];

  function layersFor(k) {
    const c = LOOK[k], out = [];
    const add = (id, type, src, o) => out.push({id: `${k}-${id}`, type, ...(src ? {source: 'osm', 'source-layer': src} : {}), ...o, layout: {visibility: 'none', ...o.layout}});
    const line = (id, src, color, width, o = {}) => add(id, 'line', src, {...o, paint: {'line-color': color, 'line-width': width, ...o.paint}, layout: {'line-join': 'round', 'line-cap': 'round', ...o.layout}});
    const text = (id, src, color, size, {font = 'Regular', ...o} = {}) => add(id, 'symbol', src, {...o,
      layout: {'text-field': NAME, 'text-font': ['Noto Sans ' + font], 'text-size': size, 'text-max-width': 8, 'text-padding': 6, ...o.layout},
      paint: {'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4, 'text-halo-blur': .4, ...o.paint}});

    if (k === 'sat') out.push({id: 'sat-picture', type: 'raster', source: 'sat', layout: {visibility: 'none'}, paint: {'raster-fade-duration': 150}});
    else {
      add('land', 'background', null, {paint: {'background-color': c.bg}});
      add('green', 'fill', 'landcover', {filter: cls('wood', 'grass', 'farmland', 'wetland'), paint: {'fill-color': c.green, 'fill-opacity': .7, 'fill-antialias': false}});
      add('park', 'fill', 'park', {minzoom: 6, paint: {'fill-color': c.park, 'fill-opacity': .5}});
      add('water', 'fill', 'water', {filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: {'fill-color': c.water}});
      line('river', 'waterway', c.river, zoomed(7, .6, 14, 2.4), {minzoom: 7, filter: cls('river', 'canal')});
      add('building', 'fill', 'building', {minzoom: 13, paint: {'fill-color': c.building, 'fill-opacity': zoomed(13, 0, 14.5, 1)}});
    }
    const street = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
    line('minor', 'transportation', c.minor, zoomed(12, .4, 15, 3, 18, 12), {minzoom: 12, filter: ['all', street, cls('minor', 'service', 'track')]});
    line('road', 'transportation', c.road, zoomed(8, .5, 12, 1.6, 15, 5, 18, 16), {minzoom: 8, filter: ['all', street, cls('secondary', 'tertiary')]});
    line('main', 'transportation', c.main, zoomed(5, .4, 9, 1.2, 12, 2.6, 15, 7, 18, 20), {minzoom: 5, filter: ['all', street, cls('motorway', 'trunk', 'primary')]});
    line('state', 'boundary', c.state, zoomed(3, .4, 8, 1.1), {minzoom: 3, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]]});
    line('country', 'boundary', c.country, zoomed(1, .5, 5, 1.1, 10, 2), {filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]]});
    line('disputed', 'boundary', c.country, zoomed(1, .5, 5, 1.1, 10, 2), {filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['==', ['get', 'disputed'], 1]], paint: {'line-dasharray': [3, 2.4]}, layout: {'line-cap': 'butt'}});
    // names: the most important last, because MapLibre gives the top layer first claim on the space
    if (k !== 'dark') text('t-road', 'transportation_name', c.tRoad, 11, {minzoom: 13, layout: {'symbol-placement': 'line', 'text-rotation-alignment': 'map'}});
    text('t-water', 'water_name', c.tWater, zoomed(2, 11, 8, 13), {font: 'Italic', maxzoom: 12, layout: {'text-letter-spacing': .05}});
    text('t-village', 'place', c.tTown, zoomed(10, 11, 15, 14), {minzoom: 10, filter: cls('village', 'suburb', 'hamlet'), layout: {'symbol-sort-key': RANK}});
    text('t-town', 'place', c.tTown, zoomed(7, 11, 14, 15), {minzoom: 7, filter: cls('town'), layout: {'symbol-sort-key': RANK}});
    text('t-state', 'place', c.tState, zoomed(5, 10.5, 8, 13), {minzoom: 5, maxzoom: 9, filter: ['all', cls('state', 'province'), ['!=', EN, 'Republic of Crimea']], layout: {'symbol-sort-key': RANK, 'text-letter-spacing': .06}});
    text('t-city', 'place', c.tCity, zoomed(3, 11, 6, 13, 11, 18), {minzoom: 3, filter: cls('city'), layout: {'symbol-sort-key': RANK}});
    text('t-country', 'place', c.tCountry, zoomed(1, 11, 4, 14, 7, 17), {font: 'Bold', maxzoom: 9, filter: cls('country'), layout: {'symbol-sort-key': RANK, 'text-padding': 3}});
    return out;
  }

  function style() {
    return {version: 8, glyphs: OFM + '/fonts/{fontstack}/{range}.pbf',
      sources: {
        osm: {type: 'vector', url: OFM + '/planet'},
        sat: {type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 14, attribution: SAT_CREDIT},
      },
      // all three looks are in one style and switched by visibility, so changing the map never flashes
      layers: [{id: 'base', type: 'background', paint: {'background-color': '#050b18'}}, ...Object.keys(LOOK).flatMap(layersFor)]};
  }

  /* The app counts zoom the way Google does (the world is 256 px wide at zoom 0); MapLibre's zoom is one lower. This wrapper
     is the only place that knows it. Positions are {lat, lng}. */
  class Map {
    constructor(el, {lat, lng, zoom}) {
      this.gl = new maplibregl.Map({container: el, style: style(), center: [lng, lat], zoom: zoom - 1, maxZoom: 19, minZoom: 0,
        renderWorldCopies: false, maxBounds: [[-179.999999, -85], [179.999999, 85]],   // one copy of the world, always filling the screen (at exactly 180 MapLibre computes an endless zoom)
        dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0, attributionControl: false, fadeDuration: 150});
      this.gl.touchZoomRotate.disableRotation(); this.gl.keyboard.disableRotation();
      // the credit is a condition of using the tiles, so it sits above the darkened edge of the map (#credit), not under it
      for (const c of [new maplibregl.AttributionControl({compact: false}), new maplibregl.ScaleControl({maxWidth: 90})]) document.querySelector('#credit').append(c.onAdd(this.gl));
      this.look = null; this.hideNames = false; this.to = {};
      this.gl.on('moveend', () => { this.to = {}; });
      this.gl.on('dragstart', () => { this.to = {}; });
      this.gl.on('wheel', () => { this.to = {}; });
      this.mend();
      this.styled = new Promise(res => this.gl.once('style.load', res));
    }
    on(ev, f) { this.gl.on(ev, f); return this; }
    getCenter() { const c = this.gl.getCenter(); return {lat: c.lat, lng: c.lng}; }
    getBounds() { const b = this.gl.getBounds(); return {south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast()}; }
    getZoom() { return this.gl.getZoom() + 1; }
    // a pan and a zoom asked for one after the other become one move to both
    glide(o) { const to = {...this.to, ...o}; this.gl.easeTo({...to, duration: 420}); this.to = to; }
    panTo({lat, lng}) { this.glide({center: [lng, lat]}); }
    setZoom(z) { this.glide({zoom: z - 1}); }
    zoomBy(d) { this.setZoom(Math.round((this.to.zoom ?? this.gl.getZoom()) + d) + 1); }
    // jump to a view; shift moves the middle that many pixels, for panels that cover one side
    jumpTo({lat, lng, zoom}, shift = 0) { this.to = {}; this.gl.jumpTo({center: [lng, lat], zoom: zoom - 1}); if (shift) this.gl.panBy([shift, 0], {duration: 0}); }
    resize() { this.gl.resize(); }
    // MapLibre asks for a tile once: one that fails (a busy server, the internet gone for a moment) would stay a hole. Ask again, less and less often
    mend() {
      const lost = {}; let timer = 0, pause = 3000, quiet = 0;
      const again = () => {
        timer = 0;
        for (const [id, m] of Object.entries(lost)) {
          delete lost[id]; const src = this.gl.getSource(id); if (!src) continue;
          try { if (m.whole) src.setUrl(OFM + '/planet'); else this.gl.refreshTiles(id, [...m.tiles.values()]); } catch (_) {}
        }
        clearTimeout(quiet); quiet = setTimeout(() => { pause = 3000; }, 3e4);
      };
      this.gl.on('error', e => {
        if (!e.sourceId) { console.error(e.error); return; }
        const m = lost[e.sourceId] = lost[e.sourceId] || {tiles: new globalThis.Map(), whole: false}, c = e.tile && e.tile.tileID && e.tile.tileID.canonical;
        if (c) m.tiles.set(`${c.z}/${c.x}/${c.y}`, {z: c.z, x: c.x, y: c.y}); else if (e.sourceId === 'osm') m.whole = true;
        clearTimeout(quiet); if (!timer) { timer = setTimeout(again, pause); pause = Math.min(6e4, pause * 2); }
      });
    }
    setLook(k) { this.look = k; this.paint(); }
    // our own country names replace the map's while they are shown, so the two never print over each other
    setCountryNames(on) { this.hideNames = !on; this.paint(); }
    paint() {
      for (const l of this.gl.getStyle().layers) {
        const [k, ...r] = l.id.split('-'), id = r.join('-'); if (!LOOK[k]) continue;
        const v = k === this.look && !(this.hideNames && (id === 't-country' || id === 't-state')) ? 'visible' : 'none';
        if ((l.layout && l.layout.visibility || 'visible') !== v) this.gl.setLayoutProperty(l.id, 'visibility', v);
      }
    }
  }
  return {Map, style, SAT};
})();
