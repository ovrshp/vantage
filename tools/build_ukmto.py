#!/usr/bin/env python3
"""UKMTO maritime security alerts (Crown copyright, public safety notices) -> ../data/ukmto.js"""
import json, re, datetime, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
API = "https://sccd.royalnavy.mod.uk/api/ukmto/all"
UA = {"User-Agent": "Mozilla/5.0 (Vantage maritime layer; +https://ovrshp.github.io/vantage/)", "Referer": "https://www.ukmto.org/", "Origin": "https://www.ukmto.org"}


def clean(s):
    s = (s or "").replace("\r", "")
    s = re.sub(r"[ \t]*\n[ \t]*(?=[a-z(])", " ", s)          # re-join wrapped lines
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def main():
    OUT.mkdir(exist_ok=True)
    raw = json.loads(urllib.request.urlopen(urllib.request.Request(API, headers=UA), timeout=60).read())
    items = []
    for a in raw:
        lat, lng = a.get("locationLatitude"), a.get("locationLongitude")
        if lat is None or lng is None:
            continue
        items.append({
            "no": a.get("incidentNumber"), "issuer": a.get("incidentIssuer") or "UKMTO",
            "at": a.get("utcDateOfIncident") or a.get("utcDateCreated"), "type": (a.get("incidentTypeName") or "Other").strip(),
            "lvl": a.get("incidentTypeLevel"), "pin": (a.get("pinColour") or "").strip(), "lat": lat, "lng": lng,
            "place": (a.get("place") or "").strip(), "region": a.get("region"), "area": a.get("reportingArea"),
            "vessel": (a.get("vesselType") or "").strip(), "name": (a.get("vesselName") or "").strip(" ."),
            "d": clean(a.get("otherDetails"))[:2500], "pdf": a.get("pdf") or a.get("partnerProductLink") or "",
            "partner": a.get("partnerProductName"),
        })
    items.sort(key=lambda x: x["at"] or "", reverse=True)
    out = {"source": "UKMTO (UK Maritime Trade Operations)", "home": "https://www.ukmto.org/maritime-security-alerts",
           "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}
    f = OUT / "ukmto.js"
    if f.exists():
        try:
            prev = json.loads(f.read_text("utf-8")[len("window.GEO_UKMTO="):].rstrip().rstrip(";"))
            if prev.get("items") == items:
                return print("no change")
        except Exception:
            pass
    f.write_text("window.GEO_UKMTO=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    print(len(items), "alerts")


if __name__ == "__main__":
    main()
