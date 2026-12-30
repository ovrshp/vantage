#!/usr/bin/env python3
"""Airspace notices for the "Airspace" layer -> ../data/airspace.json, ../data/sua.json

  1. FAA temporary flight restrictions (tfr.faa.gov, the FAA's public list): outline, times and heights of each notice.
     Sports events and public gatherings are routine and left out.
  2. EASA Conflict Zone Information Bulletins (easa.europa.eu): countries whose airspace Europe's regulator warns about.
     Reproduction is authorised with the source acknowledged.
  3. US special use airspace (FAA Aeronautical Information Services, public ArcGIS layer): warning, restricted, prohibited,
     danger and alert areas. These are permanent outlines, refreshed once a day.

The FAA's page of flight bans for US airlines (www.faa.gov) refuses automated requests and is NOT collected here;
the Cuba one is entered by hand in data/cuba-ref.json.
A source that fails keeps what it gave last time, with the time it was last read.
"""
import csv, datetime, io, json, re, sys, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
UA = {"User-Agent": "NorthStarMap/1.0 (+https://github.com/ovrshp/vantage)"}
TFR = "https://tfr.faa.gov"
WFS = TFR + ("/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC"
             "&maxFeatures=300&outputFormat=application/json&srsname=EPSG:4326")
EASA = "https://www.easa.europa.eu/en/domains/air-operations/czibs"
SUA = "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Special_Use_Airspace/FeatureServer/0/query"
ROUTINE = re.compile(r"GATHERING|SPORTS|AIR SHOW", re.I)
NOW = datetime.datetime.now(datetime.timezone.utc)
STAMP = NOW.strftime("%Y-%m-%dT%H:%M:%SZ")
log = []


def get(url, timeout=60):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read(20_000_000).decode("utf-8", "replace")


def iso(s):
    """The FAA's XML times are UTC without saying so."""
    return s + "Z" if re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", s or "") else None


def thin(ring, tol=0.0008):
    """Circles come with ~100 points; keep the ones that change the shape (Douglas-Peucker)."""
    if len(ring) < 12:
        return ring
    keep, stack = {0, len(ring) - 1, len(ring) // 2}, [(0, len(ring) // 2), (len(ring) // 2, len(ring) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = ring[a], ring[b]
        d, k = 0, None
        for i in range(a + 1, b):
            x, y = ring[i]
            L = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** .5
            e = abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / L if L else ((x - x1) ** 2 + (y - y1) ** 2) ** .5
            if e > d:
                d, k = e, i
        if d > tol:
            keep.add(k); stack += [(a, k), (k, b)]
    return [ring[i] for i in sorted(keep)]


def height(val, uom, code):
    if val is None or not re.fullmatch(r"\d+", val):
        return None
    if int(val) == 0:
        return "ground"
    return f"FL{int(val)}" if uom == "FL" else f"{int(val):,} ft" + (" above ground" if code == "HEI" else "")


def tfr_detail(nid):
    x = ET.fromstring(get(f"{TFR}/download/detail_{nid.replace('/', '_')}.xml"))
    t = lambda k: [e.text.strip() for e in x.iter(k) if e.text and e.text.strip()]
    first = lambda k: (t(k) or [None])[0]
    # the <Not> block carries the whole notice's times; area schedules carry their own
    top = x.find("Group/Add/Not")
    own = lambda k: iso(top.findtext(k)) if top is not None else None
    froms, tos = [d for d in map(iso, t("dateEffective")) if d], [d for d in map(iso, t("dateExpire")) if d]
    return {"from": own("dateEffective") or (min(froms) if froms else None), "to": own("dateExpire") or (max(tos) if tos else None),
            "issued": iso(first("dateIssued")), "city": (first("txtNameCity") or "").title(), "rule": first("codeType"),
            "lo": height(first("valDistVerLower"), first("uomDistVerLower"), first("codeDistVerLower")),
            "hi": height(first("valDistVerUpper"), first("uomDistVerUpper"), first("codeDistVerUpper"))}


def tfrs(old):
    feats = json.loads(get(WFS))["features"]
    kind = {r["notam_id"]: r.get("type", "") for r in json.loads(get(TFR + "/tfrapi/getTfrList"))}
    prev, by, out = {r["n"]: r for r in old}, {}, []
    for f in feats:
        nid = f["properties"].get("NOTAM_KEY", "").split("-")[0]
        if f.get("geometry") and re.fullmatch(r"\d/\d{4}", nid):
            by.setdefault(nid, []).append(f)
    for nid, fs in by.items():
        p = fs[0]["properties"]
        ty = (kind.get(nid) or p.get("LEGAL") or "").upper()
        if ROUTINE.search(ty):
            continue
        rings = []
        for f in fs:
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                rings.append(thin([[round(a, 4), round(b, 4)] for a, b in poly[0]]))
        mod, d = p.get("LAST_MODIFICATION_DATETIME"), None
        if nid in prev and prev[nid].get("mod") == mod and prev[nid].get("read"):
            d = {k: prev[nid].get(k) for k in ("from", "to", "issued", "city", "rule", "lo", "hi", "read")}
        else:
            try:
                d = {**tfr_detail(nid), "read": True}; time.sleep(.4)
            except Exception as e:
                log.append(f"tfr {nid}: {e!r}"); d = {}
        if d.get("to") and d["to"] < STAMP:
            continue
        out.append({"n": nid, "mod": mod, "ty": ty, "t": re.sub(r"\s+", " ", p.get("TITLE") or "").strip(), "st": p.get("STATE"), "p": rings, **d,
                    "u": f"{TFR}/tfr3/?page=detail_{nid.replace('/', '_')}"})
    return sorted(out, key=lambda r: r["n"])


def czibs(names):
    day = lambda s: "-".join(reversed(s.split("/"))) if re.fullmatch(r"\d\d/\d\d/\d{4}", s or "") else None
    clean = lambda s: re.sub(r"\s+", " ", s or "").strip()
    alias = {"iran, islamic republic of": "IR", "russian federation": "RU", "russia": "RU", "syrian arab republic": "SY", "syria": "SY",
             "libyan arab jamahiriya": "LY", "iraq": "IQ", "korea, democratic people's republic of": "KP", "palestine": "PS"}
    out = []
    for r in csv.DictReader(io.StringIO(get(EASA + "/export?page=&_format=csv").lstrip("\ufeff"))):
        to = day(clean(r.get("Valid until")))
        if clean(r.get("Status")).lower() != "active" or (to and to < STAMP[:10]):
            continue
        num, subj, text = clean(r.get("CZIB number")), clean(r.get("Subject")), clean(r.get("Affected Country"))
        iso2 = sorted({c for n, c in {**names, **alias}.items() if re.search(rf"(?<![a-z]){re.escape(n)}(?![a-z])", (text or subj).lower())})
        if not iso2:
            log.append(f"czib {num}: no country in {text or subj!r}")
        out.append({"n": num, "t": subj, "c": iso2, "area": clean(r.get("Affected Airspace"))[:400], "from": day(clean(r.get("Issue date"))), "to": to,
                    "rec": clean(r.get("Recommendation(s)"))[:500], "u": EASA + "/" + re.sub(r"[^a-z0-9]+", "-", num.lower()).strip("-")})
    if not out:
        raise ValueError("no active bulletins in the export")
    return out


def sua():
    """Outlines per area; one area split into altitude slices becomes one entry."""
    by, off = {}, 0
    while True:
        q = {"where": "TYPE_CODE IN ('W','R','P','D','A')", "outFields": "NAME,TYPE_CODE,UPPER_VAL,UPPER_UOM,UPPER_DESC,LOWER_VAL,LOWER_UOM,CITY,STATE,CONT_AGENT,TIMESOFUSE",
             "f": "geojson", "outSR": 4326, "maxAllowableOffset": .006, "geometryPrecision": 3, "orderByFields": "OBJECTID", "resultOffset": off, "resultRecordCount": 500}
        fs = json.loads(get(SUA + "?" + urllib.parse.urlencode(q)))["features"]
        for f in fs:
            g, p = f.get("geometry"), f["properties"]
            if not g:
                continue
            o = by.setdefault((p["TYPE_CODE"], p["NAME"]), {"n": p["NAME"], "ty": p["TYPE_CODE"], "p": [], "hi": p.get("UPPER_VAL"), "hu": p.get("UPPER_UOM"),
                              "at": ", ".join(x.title() if len(x) > 2 else x for x in (p.get("CITY"), p.get("STATE")) if x), "who": p.get("CONT_AGENT") or "", "when": re.sub(r"\s+", " ", p.get("TIMESOFUSE") or "")[:160]})
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                if len(poly[0]) > 3 and poly[0] not in o["p"]:
                    o["p"].append(poly[0])
        off += len(fs)
        if len(fs) < 500:
            break
    if len(by) < 100:
        raise ValueError(f"only {len(by)} areas")
    return sorted(by.values(), key=lambda o: (o["ty"], o["n"]))


def main():
    f = OUT / "airspace.json"
    old = json.loads(f.read_text("utf-8")) if f.exists() else {}
    names = {v[2].lower(): k for k, v in json.loads((OUT / "countries.json").read_text("utf-8")).items()}
    out = {"tfr": old.get("tfr", []), "czib": old.get("czib", []), "at": dict(old.get("at", {}))}
    for k, fn in (("tfr", lambda: tfrs(out["tfr"])), ("czib", lambda: czibs(names))):
        try:
            out[k] = fn(); out["at"][k] = STAMP; log.append(f"{k}: {len(out[k])}")
        except Exception as e:
            log.append(f"{k} FAILED, kept {len(out[k])}: {e!r}")
    s = OUT / "sua.json"
    if NOW.hour == 5 or not s.exists() or "sua" in sys.argv:
        try:
            a = sua(); s.write_text(json.dumps(a, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8"); log.append(f"sua: {len(a)}")
        except Exception as e:
            log.append(f"sua FAILED: {e!r}")
    # what has run out is dropped even when a source could not be read
    out["tfr"] = [r for r in out["tfr"] if not (r.get("to") and r["to"] < STAMP)]
    out["czib"] = [r for r in out["czib"] if not (r.get("to") and r["to"] < STAMP[:10])]
    # every commit rebuilds the site, so an unchanged list is only re-stamped every three hours
    last = max(old.get("at", {}).values(), default="")
    same = old.get("tfr") == out["tfr"] and old.get("czib") == out["czib"]
    if same and last > (NOW - datetime.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%SZ"):
        return print("no change;", "; ".join(log))
    f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    (OUT / "airspace_debug.txt").write_text(STAMP + "\n" + "\n".join(log) + "\n", "utf-8")
    print("\n".join(log))


if __name__ == "__main__":
    main()
