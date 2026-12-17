"""Build simplified shapes for every country, and US states + Canadian provinces.
Europe, the US and Canada keep the finer outline they always had; the rest of the world (used by the
economy lens) is drawn a little coarser to keep the file small.
Run once locally; inputs: world-atlas countries-50m (converted to GeoJSON) and, optionally,
Natural Earth 50m admin-1 for the regions file."""
import json, sys, pycountry
from shapely.geometry import shape, mapping, Polygon, box
from shapely.affinity import translate
EUROPE = "AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA TR".split()
EXTRA = ["US", "CA"]
def unwrap(p):
    """A polygon whose ring jumps across 180 degrees (Russia's mainland reaching Chukotka): shift its western
    longitudes by 360 so it is continuous, then cut it back into the -180..180 world."""
    sh = lambda r: [(x + 360 if x < 0 else x, y) for x, y in r.coords]
    q = Polygon(sh(p.exterior), [sh(r) for r in p.interiors]).buffer(0)
    out = []
    for g in (q.intersection(box(-180, -90, 180, 90)), translate(q.intersection(box(180, -90, 540, 90)), -360)):
        out += [g] if g.geom_type == 'Polygon' else [x for x in getattr(g, 'geoms', []) if x.geom_type == 'Polygon']
    return out
def rings(geom, tol):
    g = shape(geom)
    polys = [g] if g.geom_type == 'Polygon' else list(g.geoms) if g.geom_type == 'MultiPolygon' else []
    # pieces that wrap across the 180 degree line would draw as bands across the map: split them instead of dropping them
    flat = []
    for p in polys:
        xs = [x for x, _ in p.exterior.coords]
        flat += unwrap(p) if max(xs) - min(xs) > 180 else [p]
    out = []
    for p in flat:
        p = p.simplify(tol, preserve_topology=True)
        if p.is_empty or (p.area < tol * tol * 2 and tol > .005): continue
        out.append([[[round(x, 3), round(y, 3)] for x, y in r.coords] for r in [p.exterior, *p.interiors]])
    return out
def iso2_of(f):
    nm = f['properties'].get('name', '')
    if nm == 'Kosovo': return 'XK'
    try: return pycountry.countries.get(numeric=f['id'].zfill(3)).alpha_2
    except Exception: return None
c50 = json.load(open(sys.argv[1]))
out = {}
for f in c50['features']:
    i2 = iso2_of(f)
    if not i2 or i2 == 'AQ': continue   # Antarctica has no economy figures and would cover the bottom of the map
    tol = .04 if i2 in ('RU', 'US', 'CA') else .015 if i2 in EUROPE else .05
    rs = rings(f['geometry'], tol)
    if rs or i2 in EUROPE + EXTRA: out[i2] = {'n': f['properties']['name'], 'p': rs}
missing = [c for c in EUROPE + EXTRA if c not in out]
print('countries', len(out), 'missing', missing)
json.dump(out, open('data/geo-countries.json', 'w'), separators=(',', ':'))
if len(sys.argv) < 3: sys.exit(0)
a1 = json.load(open(sys.argv[2]))
reg = {}
for f in a1['features']:
    p = f['properties']
    if p.get('adm0_a3') in ('USA', 'CAN') and p.get('iso_3166_2'):
        reg[p['iso_3166_2']] = {'n': p['name'], 'p': rings(f['geometry'], .03)}
print('regions', len(reg))
json.dump(reg, open('data/geo-regions.json', 'w'), separators=(',', ':'))
