#!/usr/bin/env python3
"""
Census 2021 ethnic group by local authority (ONS table TS021, England & Wales), via Nomis,
joined to ONS local authority boundaries. Writes ../data/census.js and ../data/census_debug.txt
"""
import re, io, csv, json, datetime, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
NOMIS = "https://www.nomisweb.co.uk/api/v01/dataset/NM_2041_1"
ARC = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services"
UA = {"User-Agent": "Mozilla/5.0 (Vantage census layer)"}
log = []

# TS021 categories grouped for the panel. The table also carries a subtotal per heading ("Asian, Asian British or Asian Welsh")
# next to its parts ("Asian, Asian British or Asian Welsh: Indian"); only the parts, which have a colon, are counted.
GROUPS = [
    ("White British", r"^White: English, Welsh, Scottish, Northern Irish or British"),
    ("White Irish", r"^White: Irish"),
    ("Other White", r"^White: (Gypsy|Roma|Other White)"),
    ("Asian", r"^Asian"),
    ("Black", r"^Black"),
    ("Mixed", r"^Mixed"),
    ("Other", r"^Other ethnic group"),
]


def get(url, t=180):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=t).read().decode("utf-8", "ignore")


def census():
    for gt in ["TYPE154", "TYPE155", "TYPE424", "TYPE423", "TYPE152", "TYPE464"]:
        url = f"{NOMIS}.data.csv?date=latest&geography={gt}&measures=20100&select=geography_code,geography_name,c2021_eth_20_name,obs_value"
        try:
            rows = list(csv.DictReader(io.StringIO(get(url))))
        except Exception as e:
            log.append(f"{gt}: {e!r}"); continue
        codes = {r["GEOGRAPHY_CODE"] for r in rows}
        lad = {c for c in codes if re.match(r"^(E0[6-9]|W06)", c)}
        log.append(f"{gt}: {len(rows)} rows, {len(lad)} local authorities")
        if len(lad) >= 300:
            return rows, gt
    raise RuntimeError("No local-authority geography found in Nomis")


def boundaries():
    j = json.loads(get(ARC + "?f=json"))
    names = [s["name"] for s in j.get("services", []) if re.match(r"Local_Authority_Districts_\w+_\d{4}_Boundaries_UK_BUC$", s["name"], re.I)]
    names.sort(key=lambda n: int(re.search(r"(\d{4})", n).group(1)))
    out = {}
    for svc in reversed(names[-4:]):  # newest first, then older vintages to cover census-era codes
        try:
            gj = json.loads(get(f"{ARC}/{svc}/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson&geometryPrecision=4", 300))
        except Exception as e:
            log.append(f"{svc}: {e!r}"); continue
        for f in gj["features"]:
            code = next((v for k, v in f["properties"].items() if re.match(r"LAD\d{2}CD$", k, re.I)), None)
            if code and code not in out:
                out[code] = f["geometry"]
        log.append(f"boundaries {svc}: total {len(out)}")
    return out


def main():
    OUT.mkdir(exist_ok=True)
    try:
        rows, gt = census()
        areas = {}
        for r in rows:
            c = r["GEOGRAPHY_CODE"]
            if not re.match(r"^(E0[6-9]|W06)", c): continue
            a = areas.setdefault(c, {"n": r["GEOGRAPHY_NAME"], "total": 0, "g": {g: 0 for g, _ in GROUPS}})
            lab, v = r["C2021_ETH_20_NAME"], float(r["OBS_VALUE"] or 0)
            if lab.lower().startswith("total"):
                a["total"] = v; continue
            if ":" not in lab: continue
            for g, rx in GROUPS:
                if re.match(rx, lab):
                    a["g"][g] += v; break
        # every resident is in exactly one group, so the groups must add up to the council's total (ONS rounding aside)
        off = [f"{a['n']} {sum(a['g'].values()) / a['total']:.3f}" for a in areas.values() if a["total"] and abs(sum(a["g"].values()) / a["total"] - 1) > .005]
        if off: raise RuntimeError(f"groups do not add up to the total in {len(off)} councils: {off[:5]}")
        # districts merged in April 2023: add them up into today's councils
        MERGE = {"E06000063": ("Cumberland", ["E07000026", "E07000028", "E07000029"]),
                 "E06000064": ("Westmorland and Furness", ["E07000027", "E07000030", "E07000031"]),
                 "E06000065": ("North Yorkshire", ["E07000163", "E07000164", "E07000165", "E07000166", "E07000167", "E07000168", "E07000169"]),
                 "E06000066": ("Somerset", ["E07000187", "E07000188", "E07000189", "E07000246"])}
        for new, (nm, olds) in MERGE.items():
            parts = [areas.pop(o) for o in olds if o in areas]
            if parts and new not in areas:
                areas[new] = {"n": nm, "total": sum(p["total"] for p in parts), "g": {g: sum(p["g"][g] for p in parts) for g, _ in GROUPS}}
        geo = boundaries()
        feats, miss = [], []
        for c, a in areas.items():
            if c not in geo: miss.append(c); continue
            feats.append({"code": c, "n": a["n"], "total": a["total"], "g": a["g"], "geom": geo[c]})
        log.append(f"matched {len(feats)} of {len(areas)}; missing {miss[:20]}")
        out = {"as_at": "Census 2021 (21 March 2021)", "source": "ONS Census 2021, table TS021 Ethnic group (Nomis)", "groups": [g for g, _ in GROUPS],
               "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "areas": feats}
        (OUT / "census.js").write_text("window.GEO_CENSUS=" + json.dumps(out, separators=(",", ":")) + ";\n", "utf-8")
    except Exception as e:
        log.append("ERROR: " + repr(e))
    (OUT / "census_debug.txt").write_text("\n".join(log), "utf-8")


if __name__ == "__main__":
    main()
