#!/usr/bin/env python3
"""Where the public traffic cameras are -> ../data/cameras.json  (read by ../cameras.js; the pictures come straight from the operator)

Only cameras their operator publishes openly:
  TOR  City of Toronto            Open Government Licence - Toronto
  BC   DriveBC HighwayCams        Open Government Licence - British Columbia (cameras shown for another owner are left out)
  LON  Transport for London       TfL Open Data terms
  CAL  Caltrans, California       public domain unless marked otherwise
Output: {"at": "2027-01-02", "cams": {"TOR": [[id, name, lat, lon, view?], ...], ...}}. The picture's address is built from the id.
A source that fails or returns far too few keeps its last list.
"""
import datetime, html, json, re, sys, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "cameras.json"
FACING = {"N": "north", "NE": "northeast", "E": "east", "SE": "southeast", "S": "south", "SW": "southwest", "W": "west", "NW": "northwest"}
LEAST = {"TOR": 200, "BC": 600, "LON": 500, "CAL": 1500}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "north-star-map", "Accept": "application/json, */*"}), timeout=90) as r: return r.read().decode("utf-8", "replace")


def clean(s): return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", "", str(s or "")))).strip()


def street(s):
    """YORK ST & BREMNER BLVD -> York St & Bremner Blvd"""
    s = re.sub(r"[A-Z0-9']+", lambda m: m[0] if m[0] in ("N", "S", "E", "W", "DVP", "QEW", "TTC", "CNE") or m[0][0].isdigit() and not m[0].endswith(("ST", "ND", "RD", "TH")) else m[0].capitalize(), clean(s))
    return re.sub(r"\bMc([a-z])", lambda m: "Mc" + m[1].upper(), s)


def toronto():
    raw = get("https://opendata.toronto.ca/transportation/tmc/rescucameraimages/Data/tmcearthcameras.json")
    for c in json.loads(raw[raw.index("(") + 1:raw.rindex(")")])["Data"]:
        if re.fullmatch(r"\d{4}", c["Number"]): yield c["Number"], street(c["Name"]), c["Latitude"], c["Longitude"]


def bc():
    got = json.loads(get("https://www.drivebc.ca/api/webcams/?format=json"))
    for c in got["results"] if isinstance(got, dict) else got:
        if not (c["is_on"] and c["should_appear"]) or re.search(r"(images?|camera|cam) (is |are )?(provided|presented|courtesy)|courtesy of|federal government", clean(c.get("credit")), re.I): continue
        if c["links"]["imageDisplay"].split("?")[0] != f"/images/{int(c['id'])}.jpg": continue
        lon, lat = c["location"]["coordinates"]
        yield str(c["id"]), re.sub(r" - [NSEW]{1,2}$", "", clean(c["name"])), lat, lon, FACING.get(c.get("orientation"), "")


def london():
    for c in json.loads(get("https://api.tfl.gov.uk/Place/Type/JamCam")):
        p = {a["key"]: a["value"] for a in c["additionalProperties"]}
        m = re.fullmatch(r"https://s3-eu-west-1\.amazonaws\.com/jamcams\.tfl\.gov\.uk/([\d.]+)\.jpg", p.get("imageUrl", ""))
        if m and p.get("available") == "true":
            v = clean(p.get("view")).lower()
            yield m[1], street(c["commonName"]) if c["commonName"].isupper() else clean(c["commonName"]), c["lat"], c["lon"], v if v in FACING.values() else ""


def california():
    for d in range(1, 13):
        try: rows = json.loads(get(f"https://cwwp2.dot.ca.gov/data/d{d}/cctv/cctvStatusD{d:02}.json"))["data"]
        except Exception as e: print(f"  district {d}: {e}"); continue
        for c in (r["cctv"] for r in rows):
            m = re.fullmatch(r"https://cwwp2\.dot\.ca\.gov/data/(d\d+)/cctv/image/([\w.-]+)/\2\.jpg", c["imageData"]["static"]["currentImageURL"])
            if not m or c["inService"] != "true": continue
            at = c["location"]
            name = re.sub(r"\s*:\s*", ": ", re.sub(r"^(TV|CCTV|CAM)?[\w-]*\d+\s+-+\s+", "", clean(at["locationName"])))
            name = re.sub(r"(^|(?<=: ))\([A-Z]?\d+\) ?", "", name)   # their own camera numbers
            town = clean(at.get("nearbyPlace"))
            yield f"{m[1]}/{m[2]}", name + (f", {town}" if town and town.lower() not in name.lower() else ""), at["latitude"], at["longitude"]   # "direction" is the carriageway's, not where the camera looks


old = json.loads(OUT.read_text("utf-8"))["cams"] if OUT.exists() else {}
cams, failed = {}, []
for key, read in {"TOR": toronto, "BC": bc, "LON": london, "CAL": california}.items():
    rows = {}
    try:
        for i, name, lat, lon, *view in read():
            lat, lon = round(float(lat), 5), round(float(lon), 5)
            if name and abs(lat) > 1 and abs(lon) > 0.0001: rows[i] = [i, name[:90], lat, lon] + [v for v in view if v]
        if len(rows) < max(LEAST[key], len(old.get(key, [])) * .6): raise ValueError(f"only {len(rows)} cameras")
        cams[key] = sorted(rows.values())
        print(key, len(rows), cams[key][0], cams[key][-1])
    except Exception as e:
        failed.append(key); print(f"{key}: {type(e).__name__} {e}")
        if key in old: cams[key] = old[key]
if not cams: sys.exit("No camera list could be read")
if cams != old: OUT.write_text(json.dumps({"at": datetime.date.today().isoformat(), "cams": cams}, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
print(f"{sum(map(len, cams.values()))} cameras, {OUT.stat().st_size // 1024} KB")
if failed: print(f"::warning::Kept the last list for {', '.join(failed)}")
