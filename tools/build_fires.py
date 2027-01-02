#!/usr/bin/env python3
"""NASA FIRMS active fire / thermal anomaly detections (VIIRS) for the monitored regions -> ../data/fires.js
Needs the FIRMS_KEY repository secret."""
import os, io, csv, json, datetime, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
KEY = os.environ.get("FIRMS_KEY", "").strip()
AREAS = {"ukraine": "22,43.5,50,57", "middle-east": "32,10,63,38.5", "cuba": "-85.5,19,-73.5,24.2"}   # west,south,east,north
SOURCES = ["VIIRS_SNPP_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"]
DAYS = 2


def main():
    OUT.mkdir(exist_ok=True)
    if not KEY:
        raise SystemExit("FIRMS_KEY secret is missing")
    pts, seen, log = [], set(), []
    for area, box in AREAS.items():
        for src in SOURCES:
            url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{KEY}/{src}/{box}/{DAYS}"
            try:
                txt = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Vantage"}), timeout=120).read().decode()
            except Exception as e:
                log.append(f"{area} {src}: {e!r}"); continue
            n = 0
            for r in csv.DictReader(io.StringIO(txt)):
                if r.get("confidence", "").lower().startswith("l"):   # drop low-confidence detections
                    continue
                k = (round(float(r["latitude"]), 3), round(float(r["longitude"]), 3), r["acq_date"], r["acq_time"])
                if k in seen: continue
                seen.add(k); n += 1
                t = r["acq_time"].zfill(4)
                pts.append([k[0], k[1], round(float(r.get("frp") or 0), 1), r.get("confidence", "")[:1], f'{r["acq_date"]}T{t[:2]}:{t[2:]}:00Z', r.get("satellite", ""), r.get("daynight", "")])
            log.append(f"{area} {src}: {n}")
    if not pts:   # Ukraine and the Gulf always have some: an empty answer is a failed one
        raise SystemExit("NASA FIRMS gave nothing: " + log[0])
    pts.sort(key=lambda p: p[4], reverse=True)
    out = {"built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "days": DAYS, "log": log, "pts": pts}
    (OUT / "fires.js").write_text("window.GEO_FIRES=" + json.dumps(out, separators=(",", ":")) + ";\n", "utf-8")
    print(len(pts), "detections;", "; ".join(log))


if __name__ == "__main__":
    main()
