#!/usr/bin/env python3
"""Naval stations and air bases -> ../data/bases.json

The list is kept by hand in tools/bases.txt. This adds each site's published position from its Wikipedia article
(or that article's Wikidata entry). A site with no published position is left out, never guessed.
"""
import json, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "NorthStarMap/1.0 (+https://github.com/ovrshp/vantage)"}


def api(host, **q):
    u = f"https://{host}/w/api.php?" + urllib.parse.urlencode({**q, "format": "json"})
    return json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read())


def main():
    rows = [l.split("|") for l in (HERE / "bases.txt").read_text("utf-8").splitlines() if l.strip() and not l.startswith("#")]
    pos, title = {}, {}
    for i in range(0, len(rows), 40):
        asked = [r[2] for r in rows[i:i + 40]]
        q = api("en.wikipedia.org", action="query", redirects=1, prop="coordinates|pageprops", ppprop="wikibase_item", colimit="max", titles="|".join(asked))["query"]
        to = {r["from"]: r["to"] for r in q.get("normalized", []) + q.get("redirects", [])}
        pages = {p["title"]: p for p in q["pages"].values()}
        for t in asked:
            x = t
            while x in to:
                x = to[x]
            p = pages.get(x, {}); c = (p.get("coordinates") or [None])[0]
            title[t] = x
            if c:
                pos[t] = (c["lon"], c["lat"])
            elif p.get("pageprops", {}).get("wikibase_item"):
                cl = api("www.wikidata.org", action="wbgetclaims", property="P625", entity=p["pageprops"]["wikibase_item"])["claims"].get("P625")
                if cl:
                    v = cl[0]["mainsnak"]["datavalue"]["value"]; pos[t] = (v["longitude"], v["latitude"])
        time.sleep(1)
    out = [{"c": c, "ty": ty, "n": n, "d": d, "lng": round(pos[t][0], 4), "lat": round(pos[t][1], 4), "u": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(title[t].replace(" ", "_"))}
           for c, ty, t, n, d in rows if t in pos]
    missing = [r[2] for r in rows if r[2] not in pos]
    print(len(out), "bases; no position:", missing)
    if len(out) < 80:
        raise SystemExit("too few positions, keeping the old file")
    (HERE.parent / "data" / "bases.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")


if __name__ == "__main__":
    main()
