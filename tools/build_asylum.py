#!/usr/bin/env python3
"""
Supported asylum seekers by UK local authority (Home Office table Asy_D11, quarterly),
joined to ONS local authority boundaries. Aggregate counts only — no addresses.

Writes ../data/asylum.js  (window.GEO_ASYLUM = {...})
and   ../data/asylum_debug.txt (what was found, for troubleshooting)

Needs: pip install pandas odfpy
"""
import re, io, json, sys, datetime, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
PAGE = "https://www.gov.uk/government/statistical-data-sets/immigration-system-statistics-regional-and-local-authority-data"
ARC = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services"
UA = {"User-Agent": "Mozilla/5.0 (Vantage data build)"}
log = []


def get(url, timeout=120):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()


def find_ods():
    html = get(PAGE).decode("utf-8", "ignore")
    links = re.findall(r'href="(https://assets\.publishing\.service\.gov\.uk/[^"]+?regional-and-local-authority[^"]*?\.(?:ods|xlsx))"', html)
    if not links:
        raise RuntimeError("No regional/local authority dataset link found on " + PAGE)
    log.append("dataset: " + links[0])
    return links[0]


def norm(s):
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def parse_asylum(raw, url):
    import pandas as pd
    engine = "odf" if url.endswith(".ods") else None
    sheets = pd.read_excel(io.BytesIO(raw), sheet_name=None, header=None, engine=engine)
    log.append("sheets: " + ", ".join(sheets))
    for name, df in sheets.items():
        if re.search(r"cover|content|note", name, re.I):
            continue
        # header row = first row that mentions a local authority code/name column
        hdr = None
        for i in range(min(40, len(df))):
            cells = [str(c) for c in df.iloc[i].tolist()]
            joined = " | ".join(cells).lower()
            if ("local authority" in joined or "la code" in joined or "lad" in joined) and ("total" in joined or "support" in joined or "hotel" in joined):
                hdr = i; break
        log.append(f"sheet {name!r}: header row {hdr}; first rows:\n" + "\n".join(" | ".join(map(str, df.iloc[r].tolist()))[:400] for r in range(min(12, len(df)))))
        if hdr is None:
            continue
        cols = [str(c).strip() for c in df.iloc[hdr].tolist()]
        body = df.iloc[hdr + 1:].copy(); body.columns = cols
        ccode = next((c for c in cols if re.search(r"(LA|LAD|local authority).*code|code", c, re.I)), None)
        cname = next((c for c in cols if re.search(r"local authority(?!.*code)|LA name|LAD.*name|^area", c, re.I)), None)
        cdate = next((c for c in cols if re.search(r"date|quarter|as at|period", c, re.I)), None)
        log.append(f"columns: {cols}\n code={ccode} name={cname} date={cdate}")
        if not ccode:
            continue
        body = body[body[ccode].astype(str).str.match(r"^[EWSN]\d{8}$")]
        if cdate:  # keep the latest snapshot and the one a year before it for trend
            dates = sorted(body[cdate].dropna().unique(), key=lambda d: str(pd.to_datetime(d, errors="coerce")))
            latest = dates[-1]
            body_latest = body[body[cdate] == latest]
            prev_date = dates[-5] if len(dates) >= 5 else None
            body_prev = body[body[cdate] == prev_date] if prev_date is not None else None
        else:
            latest, body_latest, body_prev, prev_date = None, body, None, None
        numcols = [c for c in cols if c not in (ccode, cname, cdate) and pd.to_numeric(body_latest[c], errors="coerce").notna().mean() > .5]
        log.append(f"numeric columns: {numcols}; latest={latest}; previous={prev_date}; rows={len(body_latest)}")

        def rowdict(r):
            out = {}
            for c in numcols:
                v = pd.to_numeric(r.get(c), errors="coerce")
                out[c] = 0 if pd.isna(v) else float(v)
            return out
        agg = {}
        for _, r in body_latest.iterrows():
            code = str(r[ccode]); a = agg.setdefault(code, {"name": str(r.get(cname, "")) if cname else "", "v": {}})
            for k, v in rowdict(r).items(): a["v"][k] = a["v"].get(k, 0) + v
        prev = {}
        if body_prev is not None:
            for _, r in body_prev.iterrows():
                code = str(r[ccode]); p = prev.setdefault(code, {})
                for k, v in rowdict(r).items(): p[k] = p.get(k, 0) + v
        title = " ".join(str(c) for c in df.iloc[0].tolist() if str(c) != "nan")
        mt = re.search(r"as at (\d{1,2} \w+ \d{4})", title)
        as_at = mt.group(1) if mt else (str(pd.to_datetime(latest, errors="coerce").date()) if latest is not None else "")
        keep = lambda k: re.search(r"asylum|subsistence|^population$", k, re.I)
        agg = {c: {"name": a["name"], "v": {k: v for k, v in a["v"].items() if keep(k)}} for c, a in agg.items()}
        numcols = [c for c in numcols if keep(c)]
        return {"sheet": name, "as_at": as_at,
                "prev_as_at": str(pd.to_datetime(prev_date, errors="coerce").date()) if prev_date is not None else "",
                "measures": numcols, "areas": agg, "prev": prev}
    raise RuntimeError("Could not find the asylum support table in the dataset")


def find_boundaries():
    j = json.loads(get(ARC + "?f=json"))
    names = [s["name"] for s in j.get("services", []) if re.match(r"Local_Authority_Districts_\w+_\d{4}_Boundaries_UK_BUC$", s["name"], re.I)]
    names.sort(key=lambda n: int(re.search(r"(\d{4})", n).group(1)))
    if not names:
        raise RuntimeError("No LAD BUC boundary service found")
    svc = names[-1]; log.append("boundaries: " + svc)
    url = f"{ARC}/{svc}/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson&geometryPrecision=4"
    return json.loads(get(url, 300)), svc


def main():
    OUT.mkdir(exist_ok=True)
    try:
        url = find_ods()
        data = parse_asylum(get(url), url)
        gj, svc = find_boundaries()
        feats = []
        for f in gj["features"]:
            p = f["properties"]
            code = next((v for k, v in p.items() if re.match(r"LAD\d{2}CD$", k, re.I)), None)
            name = next((v for k, v in p.items() if re.match(r"LAD\d{2}NM$", k, re.I)), "")
            a = data["areas"].get(code)
            if not a:
                continue
            feats.append({"code": code, "n": a["name"] or name, "v": a["v"], "p": data["prev"].get(code, {}), "g": f["geometry"]})
        out = {"as_at": data["as_at"], "prev_as_at": data["prev_as_at"], "measures": data["measures"], "source": url,
               "boundaries": svc, "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "areas": feats}
        (OUT / "asylum.js").write_text("window.GEO_ASYLUM=" + json.dumps(out, separators=(",", ":")) + ";\n", "utf-8")
        log.append(f"OK: {len(feats)} areas matched of {len(data['areas'])} in the table")
    except Exception as e:
        log.append("ERROR: " + repr(e))
        (OUT / "asylum_debug.txt").write_text("\n\n".join(log), "utf-8")
        raise
    (OUT / "asylum_debug.txt").write_text("\n\n".join(log), "utf-8")


if __name__ == "__main__":
    main()
