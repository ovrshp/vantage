#!/usr/bin/env python3
"""
Convert the Google My Maps KML into the compact data files the app loads.

Usage:
  python3 build_data.py                     # downloads the live map (KMZ) from Google
  python3 build_data.py path/to/map.kmz     # or a local .kmz / .kml file

Needs Pillow for the unit icons:  pip install pillow

Writes ../data/data.js and ../data/fortifications.js
"""
import sys, re, io, json, html, zipfile, datetime, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path

MAP_ID = "1gzOhGdBcaGduxnL7XULkXNqS1BK1nz4"
KML_URL = f"https://www.google.com/maps/d/kml?mid={MAP_ID}"  # KMZ: includes the custom unit icons
NS = {"k": "http://www.opengis.net/kml/2.2"}
OUT = Path(__file__).resolve().parent.parent / "data"

MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august",
     "september", "october", "november", "december"], 1)}
for k, v in list(MONTHS.items()):
    MONTHS[k[:3]] = v
MONTHS["sept"] = 9
DATE_RE = re.compile(
    r"\b(January|February|March|April|May|June|July|August|September|October|November|December|"
    r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b",
    re.I)
URL_RE = re.compile(r"https?://[^\s<>\"']+")

# My Maps icon codes -> infrastructure type
INFRA_TYPES = {
    "1561": "Substation", "1528": "Bridge", "1881": "Port", "1660": "Power plant", "1892": "Hydro / dam",
    "1716": "Rail hub", "1662": "Rail hub", "1538": "Rail hub", "1504": "Airbase", "1565": "Industrial",
    "1588": "Military site", "1642": "Military site", "1502": "Military site", "1623": "Naval base", "1548": "Military site",
    "1627": "Oil & fuel", "1581": "Oil & fuel", "1670": "Landmark",
}


def text(el, path):
    v = el.findtext(path, None, NS)
    return v.strip() if v else ""


def parse_date(s, today):
    m = None
    for m in DATE_RE.finditer(s):
        pass  # the date is normally at the end of the description: take the last one
    if not m:
        return None
    mon = MONTHS[m.group(1).lower().rstrip(".")]
    day = int(m.group(2))
    year = int(m.group(3)) if m.group(3) else today.year
    try:
        d = datetime.date(year, mon, day)
    except ValueError:
        return None
    if not m.group(3) and d > today:  # no year written: use the latest year that isn't in the future
        d = d.replace(year=year - 1)
    return d.isoformat()


def clean_desc(raw):
    """Return (plain text without urls/date noise, links, images)."""
    imgs = re.findall(r'<img[^>]+src="([^"]+)"', raw)
    t = re.sub(r"<br\s*/?>", "\n", raw)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t)
    # junk attribute tables exported from shapefiles
    if re.search(r"\b(tessellate|shapeName|shapeID|stroke_opa|fill_opaci):", t):
        t = ""
    links = URL_RE.findall(t)
    t = URL_RE.sub("", t)
    t = re.sub(r"[ \t]+", " ", t)
    t = "\n".join(l.strip() for l in t.splitlines() if l.strip())
    return t, links, imgs


def kml_color(c):
    """KML aabbggrr -> #rrggbb, alpha 0..1"""
    if not c or len(c) != 8:
        return None, 1
    return "#" + c[6:8] + c[4:6] + c[2:4], round(int(c[0:2], 16) / 255, 2)


def coords(s, prec=4):
    out = []
    for tok in s.split():
        p = tok.split(",")
        if len(p) >= 2:
            out.append([round(float(p[0]), prec), round(float(p[1]), prec)])
    return out


def simplify(pts, tol):
    """Douglas-Peucker on [lng,lat] points."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L == 0:
                d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
                d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d > best:
                best, bi = d, i
        if best > tol * tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def strike_type(s):
    s = s.lower()
    if re.search(r"missile|iskander|kalibr|kh-\d|atacms|storm shadow|scalp|neptune|flamingo|himars|tochka|ballistic|cruise|oreshnik|kinzhal|zircon", s): return "missile"
    if re.search(r"\bkab|fab-|\bfab\b|umpk|glide|odab|guided bomb|aerial bomb|airstrike|air strike", s): return "bomb"
    if re.search(r"drone|uav|fpv|geran|shahed|lancet|molniya|bomber|mavic|baba yaga|hexacopter|quadcopter|loitering", s): return "drone"
    if re.search(r"artiller|shell|mlrs|grad\b|tornado|uragan|howitzer|mortar|himars|smerch|tos-1", s): return "artillery"
    return "blast"


def zone_group(name, col):
    n = name.lower()
    if re.search(r"infiltration|claims|drg|activity|contested|grey zone|gray zone", n) or col == "#000000": return "contested"
    if re.search(r"\b(dpr|lpr)\b|crimea", n): return "occ2014"
    if n.startswith("russia"): return "ru"
    if n.startswith("ukraine") or "hromada" in n: return "ua"
    if not n and col in ("#0288d1", "#01579b", "#1a237e", "#b2ebf2"): return "ua"
    if not n and col in ("#a52714", "#c2185b", "#ffff8d"): return "ru"
    if not n and col in ("#e65100", "#ff5252"): return "occ2014"
    return "site"


def classify_event(name, desc):
    s = (name + " " + desc).lower()
    if re.search(r"captur|storm|advanc|liberat|enter(ed)?\b|assault|infiltrat|push|counterattack|raised (the )?flag|control of|withdr", s):
        return "ground"
    if re.search(r"strike|struck|drone|uav|fpv|geran|shahed|missile|bomb|kab|glide|explos|hit\b|fire|attack|destroy|shell|artillery|himars|storm shadow|atacms|neptune|flamingo", s):
        return "strike"
    return "other"


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else None
    if src:
        raw = Path(src).read_bytes()
    else:
        print("Downloading", KML_URL)
        raw = urllib.request.urlopen(urllib.request.Request(KML_URL, headers={"User-Agent": "Mozilla/5.0"}), timeout=120).read()
    zf = None
    if raw[:2] == b"PK":  # KMZ archive
        zf = zipfile.ZipFile(io.BytesIO(raw))
        raw = zf.read(next(n for n in zf.namelist() if n.lower().endswith(".kml")))
    root = ET.fromstring(raw)
    doc = root.find("k:Document", NS)
    today = datetime.date.today()

    # styles: id -> {icon color, line color/width, poly color}
    styles = {}
    for s in doc.findall("k:Style", NS):
        sid = s.get("id")
        ic = kml_color(text(s, "k:IconStyle/k:color"))
        lc = kml_color(text(s, "k:LineStyle/k:color"))
        pc = kml_color(text(s, "k:PolyStyle/k:color"))
        styles[sid] = {"href": text(s, "k:IconStyle/k:Icon/k:href"), "icon": ic[0], "line": lc[0], "lineA": lc[1], "width": text(s, "k:LineStyle/k:width"),
                       "poly": pc[0], "polyA": pc[1]}
    for sm in doc.findall("k:StyleMap", NS):
        for pair in sm.findall("k:Pair", NS):
            if text(pair, "k:key") == "normal":
                styles[sm.get("id")] = styles.get(text(pair, "k:styleUrl").lstrip("#"), {})

    events, units, infra, areas, forts = [], [], [], [], []
    icon_ids = {}  # image path in KMZ -> short id
    icon_sizes = {}
    nid = 0
    for folder in doc.findall("k:Folder", NS):
        fname = text(folder, "k:name")
        is_fort = "fortification" in fname.lower()
        is_infra = fname.lower().startswith("infrastructure")
        for pm in folder.iter("{%s}Placemark" % NS["k"]):
            nid += 1
            name = text(pm, "k:name")
            surl = text(pm, "k:styleUrl").lstrip("#")
            st = styles.get(surl, {})
            m = re.match(r"icon-(\d+)-([0-9A-F]{6})", surl)
            icon_code, icon_hex = (m.group(1), "#" + m.group(2)) if m else (None, None)
            desc_raw = text(pm, "k:description")
            desc, links, imgs = clean_desc(desc_raw)
            pt = pm.find(".//k:Point/k:coordinates", NS)

            if is_fort:
                group = {"t": name, "col": st.get("line") or "#ffff8d", "w": st.get("width") or "1.2", "lines": []}
                forts.append(group)
                for ls in pm.iter("{%s}LineString" % NS["k"]):
                    c = simplify(coords(text(ls, "k:coordinates"), 5), 0.0004)
                    c = [[round(x, 4), round(y, 4)] for x, y in c]
                    if len(c) >= 2:
                        group["lines"].append(c)
                continue

            if pt is not None and pm.find(".//k:Polygon", NS) is None:
                ll = coords(pt.text, 5)
                if not ll:
                    continue
                lng, lat = ll[0]
                href = st.get("href", "") if zf else ""
                ic = icon_ids.setdefault(href, len(icon_ids) + 1) if href.startswith("images/") else None
                is_report = icon_code == "1899" and icon_hex == "#0288D1" and not is_infra
                if surl.startswith("icon-ci-"):
                    units.append({"id": nid, "n": name, "lat": lat, "lng": lng, "ic": ic})
                elif not is_report and not (icon_hex == "#DB4436" and not zf):
                    # everything that is not an attack/movement report keeps the author's own icon
                    date = parse_date(desc, today)
                    infra.append({"id": nid, "n": name, "type": INFRA_TYPES.get(icon_code, "Site"),
                                  "lat": lat, "lng": lng, "d": (DATE_RE.sub("", desc).strip(" ,.\n") if date else desc)[:600],
                                  "l": links[:4], "date": date, "col": icon_hex, "ic": ic})
                elif icon_hex == "#DB4436" and not links:
                    units.append({"id": nid, "n": name, "lat": lat, "lng": lng})
                else:
                    date = parse_date(desc, today) or parse_date(name, today)
                    # strip the trailing date from the text shown
                    d = DATE_RE.sub("", desc).strip(" ,.\n") if date else desc
                    events.append({"id": nid, "n": name or "Untitled report", "d": d[:1200], "date": date,
                                   "lat": lat, "lng": lng, "l": links[:6], "img": imgs[:3], "ic": ic,
                                   "cat": classify_event(name, d), "col": icon_hex})
                    if events[-1]["cat"] == "strike":
                        events[-1]["st"] = strike_type(name + " " + d)
                continue

            # lines (infrastructure lines such as power lines / rail)
            if pm.find(".//k:Polygon", NS) is None:
                for ls in pm.iter("{%s}LineString" % NS["k"]):
                    c = simplify(coords(text(ls, "k:coordinates"), 5), 0.0005)
                    if len(c) >= 2:
                        infra.append({"id": nid, "n": name, "type": "Line", "line": c,
                                      "col": st.get("line") or "#5aa9ff", "w": st.get("width") or "1.2"})
                continue

            # polygons
            for poly in pm.iter("{%s}Polygon" % NS["k"]):
                outer = coords(text(poly, "k:outerBoundaryIs/k:LinearRing/k:coordinates"), 4)
                outer = simplify(outer, 0.002 if len(outer) > 400 else 0.0008)
                if len(outer) < 3:
                    continue
                kind = "infiltration" if "infiltration" in fname.lower() or "infiltration" in name.lower() else "control"
                col = st.get("poly") or icon_hex or "#e5484d"
                areas.append({"id": nid, "n": name, "region": fname.strip(), "kind": kind, "c": outer, "g": zone_group(name, col),
                              "col": st.get("poly") or icon_hex or "#e5484d", "a": st.get("polyA", 0.3)})

    if zf and icon_ids:
        from PIL import Image
        import base64
        uris = {}
        for href, ic in icon_ids.items():
            im = Image.open(io.BytesIO(zf.read(href))).convert("RGBA")
            im.thumbnail((64, 64), Image.LANCZOS)
            b = io.BytesIO(); im.save(b, "WEBP", quality=86, method=4)
            uris[ic] = "data:image/webp;base64," + base64.b64encode(b.getvalue()).decode()
            icon_sizes[ic] = im.size
        (OUT / "icons.js").write_text("window.GEO_ICONS=" + json.dumps(uris, separators=(",", ":")) + ";\n", "utf-8")
    meta = {"title": text(doc, "k:name"), "credit": re.sub(r"\s*\(\s*\)|\(\s*&\s*\(|\s*&\s*\(?\s*$", "", clean_desc(text(doc, "k:description"))[0]).strip(),
            "source": f"https://www.google.com/maps/d/viewer?mid={MAP_ID}",
            "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    OUT.mkdir(exist_ok=True)
    meta["icons"] = {str(k): list(v) for k, v in icon_sizes.items()}
    payload = {"meta": meta, "events": events, "units": units, "infra": infra, "areas": areas}
    # keep the old timestamp when nothing changed, so the hourly sync doesn't commit no-op updates
    old = OUT / "data.js"
    if old.exists():
        try:
            prev = json.loads(old.read_text("utf-8")[len("window.GEO_DATA="):].rstrip().rstrip(";"))
            if {**prev, "meta": {**prev["meta"], "built": ""}} == {**json.loads(json.dumps(payload)), "meta": {**payload["meta"], "built": ""}}:
                payload["meta"]["built"] = prev["meta"]["built"]
        except Exception:
            pass
    (OUT / "data.js").write_text("window.GEO_DATA=" + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    (OUT / "fortifications.js").write_text("window.GEO_FORTS=" + json.dumps(forts, separators=(",", ":")) + ";\n", "utf-8")
    dated = sum(1 for e in events if e["date"])
    print(f"unit icons {len(icon_ids)}")
    print(f"events {len(events)} (dated {dated}), units {len(units)}, infra {len(infra)}, areas {len(areas)}, fort lines {len(forts)}")
    for f in ("data.js", "fortifications.js"):
        print(f, round((OUT / f).stat().st_size / 1e6, 2), "MB")


if __name__ == "__main__":
    main()
