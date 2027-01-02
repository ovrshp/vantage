#!/usr/bin/env python3
"""A middle point for every US weather service zone and county -> ../data/nws-zones.json

Most weather alerts name the zones they cover and draw no outline. incidents/adapters/nws.js looks the zones up here.
Sources: the zone files at weather.gov/gis (public domain). They change about once a year.
Output: {"forecast": {"UTZ122": [lon, lat]}, "fire": {...}, "county": {"UTC001": ...}}, the same names as in the alerts' affectedZones links.
"""
import datetime, io, json, re, struct, sys, urllib.request, zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "nws-zones.json"
SITE = "https://www.weather.gov"
MONTHS = ["ja", "fe", "mr", "ap", "my", "jn", "jl", "au", "se", "oc", "no", "de"]


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "north-star-map"}), timeout=90) as r: return r.read()


def newest(page, prefix, ext):
    """The file in force today: pages list the coming one next to the current one, with the date in the name (bp16ap26.dbx)."""
    today, found = datetime.date.today(), []
    for path, d, m, y in re.findall(rf'(/source/gis/Shapefiles/[A-Za-z]+/{prefix}(\d\d)([a-z]{{2}})(\d\d)\.{ext})', get(f"{SITE}/gis/{page}").decode("utf-8", "replace")):
        if m in MONTHS: found.append((datetime.date(2000 + int(y), MONTHS.index(m) + 1, int(d)), path))
    ok = [f for f in found if f[0] <= today]
    if not ok: sys.exit(f"{page}: no {prefix} file in force today among {found}")
    print(page, max(ok)[1])
    return get(SITE + max(ok)[1])


def dbf(raw):
    """Rows of the table inside a shapefile."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z: b = z.read(next(n for n in z.namelist() if n.lower().endswith(".dbf")))
    count, head, size = struct.unpack("<IHH", b[4:12])
    cols, at = [], 1
    for i in range(32, head - 1, 32):
        if b[i] == 0x0D: break
        cols.append((b[i:i + 11].split(b"\0")[0].decode().upper(), at, b[i + 16])); at += b[i + 16]
    for n in range(count):
        r = b[head + n * size:head + (n + 1) * size]
        if r[:1] == b" ": yield {c: r[a:a + w].decode("latin-1").strip() for c, a, w in cols}


def point(lon, lat): return [round(float(lon), 2), round(float(lat), 2)]


forecast, fire, county = {}, {}, {}
for line in newest("ZoneCounty", "bp", "dbx").decode("latin-1").splitlines():
    c = line.split("|")
    if len(c) < 11: continue
    state, zone, fips, lat, lon = c[0], c[1], c[6], c[9], c[10]
    forecast[f"{state}Z{zone}"] = point(lon, lat)
    county.setdefault(f"{state}C{fips[-3:]}", set()).add((float(lon), float(lat)))      # a county split over zones: the middle of them
county = {k: point(sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in county.items()}
for prefix in ("mz", "oz"):
    for r in dbf(newest("MarineZones", prefix, "zip")): forecast[r["ID"]] = point(r["LON"], r["LAT"])
for r in dbf(newest("FireZones", "fz", "zip")): fire[f"{r['STATE']}Z{r['ZONE']}"] = point(r["LON"], r["LAT"])

if len(forecast) < 3500 or len(fire) < 3000 or len(county) < 3000: sys.exit(f"Too few zones: {len(forecast)}, {len(fire)}, {len(county)}")
OUT.write_text(json.dumps({"forecast": dict(sorted(forecast.items())), "fire": dict(sorted(fire.items())), "county": dict(sorted(county.items()))}, separators=(",", ":")) + "\n", "utf-8")
print(f"{len(forecast)} forecast zones, {len(fire)} fire zones, {len(county)} counties, {OUT.stat().st_size // 1024} KB")
