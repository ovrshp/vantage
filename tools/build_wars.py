#!/usr/bin/env python3
"""The wars under World > Wars, each a Google My Map kept by a volunteer -> ../data/wars.json
The Haiti map also holds pins in Havana, for the Cuba tab -> ../data/cuba-pins.json

  python3 tools/build_wars.py                    downloads every map (KMZ) from Google
  python3 tools/build_wars.py haiti=map.kmz ...  or local files, only those wars

Every map keeps its own layers, colours and icons. WARS says which folder (and which names in it) make one switch in the app; a folder
nobody listed still comes through, under its own name. To add a war: one entry here, one in TEXT in wars.js.
Needs Pillow for the icons.
"""
import base64, datetime, io, json, math, re, sys, urllib.request, xml.etree.ElementTree as ET, zipfile
from pathlib import Path
from build_data import NS, clean_desc, coords, kml_color, parse_date, simplify, text

OUT = Path(__file__).resolve().parent.parent / "data" / "wars.json"
CUBA_OUT, CUBA_BOX = OUT.with_name("cuba-pins.json"), (19.5, -85.2, 24, -79.5)   # the Haiti map's pins in Cuba
VIEW = "https://www.google.com/maps/d/viewer?mid="
# a layer: (key, name in the app, folder, names in that folder, [off = starts switched off])
WARS = {
    "yemen": {"mid": "1k_5mC2oHM9Lj4I5irFA0pkXbqKQ", "by": "@Suriyakmaps", "layers": [
        ("hou", "Houthis (Ansar Allah)", "areas", r"ansa?rallah"),
        ("gov", "Government forces (PLC)", "areas", r"^plc|^pol.gono 60$"),
        ("sou", "Southern forces", "areas", r"^southern"),
        ("aq", "AQAP (al-Qaeda) presence", "areas", r"aqap"),
        ("mix", "Marked separately, east of Taiz", "areas", ""),
        ("town", "Towns and villages", "^yemen cities$", ""),
        ("site", "Mountains, camps and sites", "^yemen places$", ""),
        ("old", "More villages, older list", "legacy", "", "off")]},
    "ethiopia": {"mid": "1maPDYb8kf3ul-3aPm5FHv2KXs8apyoM", "by": "", "layers": [
        ("gov", "Ethiopian government and allies", "ethiopian government", ""),
        ("tplf", "TPLF", "^tplf", "^tplf"),
        ("afar", "ANUFR and ARDUF", "^tplf", ""),
        ("fano", "Fano", "^fano", ""),
        ("eri", "Eritrea (EDF)", "^eritrea", ""),
        ("base", "Eritrean bases and army zones", "untitled", ""),
        ("sud", "Sudan and Al-Fashaga", "^sudan", ""),
        ("dam", "Renaissance Dam (GERD)", "^gerd", ""),
        ("tig", "Tigray border", "^tigray", ""),
        ("road", "Main roads", "^roads", "")]},
    "haiti": {"mid": "1lXgODqpSL2a0T4bO7gGnX6emsr9Q8yU", "by": "THETI Mapping", "box": (17.5, -75, 20.6, -71), "layers": [
        ("gang", "Gang areas", "gang control", ""),
        ("op", "Salvadoran operation zones", "misc", "operation zone"),
        ("rep", "Reports and places", "misc", ""),
        ("mark", "Other marked areas", "untitled", ""),
        ("out", "Haiti outline", "boundary", "")]},
}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=120).read()


def edited(page):
    """When its author last changed the map: the viewer page carries the two times just before its help link."""
    m = re.search(r"\[null,null,\[(\d{10}),\d+\],\[(\d{10}),\d+\]\],(?:true|false),\\*\"https://support\.google", page)
    return datetime.datetime.fromtimestamp(max(map(int, m.groups())), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if m else None


def km2(ring):
    r, s = math.pi / 180, 0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        s += (x2 - x1) * r * (2 + math.sin(y1 * r) + math.sin(y2 * r))
    return abs(s) * 6371 ** 2 / 2


def inside(x, y, rings):
    hit = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: hit = not hit
    return hit


def middle(rings):
    """A point well inside the area, for its label: the middle of a bent shape often lies outside it."""
    xs, ys = [p[0] for p in rings[0]], [p[1] for p in rings[0]]
    pts, n, best = [p for r in rings for p in r], 16, None
    for i in range(1, n):
        for j in range(1, n):
            x, y = min(xs) + (max(xs) - min(xs)) * i / n, min(ys) + (max(ys) - min(ys)) * j / n
            if inside(x, y, rings):
                d = min((x - a) ** 2 + (y - b) ** 2 for a, b in pts)
                if not best or d > best[0]: best = (d, x, y)
    return [round(v, 4) for v in best[1:]] if best else [round(sum(xs) / len(xs), 4), round(sum(ys) / len(ys), 4)]


def styles_of(doc):
    st = {}
    for s in doc.findall("k:Style", NS):
        line, poly = kml_color(text(s, "k:LineStyle/k:color")), kml_color(text(s, "k:PolyStyle/k:color"))
        st[s.get("id")] = {"href": text(s, "k:IconStyle/k:Icon/k:href"), "line": line[0], "w": float(text(s, "k:LineStyle/k:width") or 1.2), "poly": poly[0], "a": poly[1]}
    for sm in doc.findall("k:StyleMap", NS):
        for pair in sm.findall("k:Pair", NS):
            if text(pair, "k:key") == "normal": st[sm.get("id")] = st.get(text(pair, "k:styleUrl").lstrip("#"), {})
    return st


def pick(layers, folder, name):
    return next((l[0] for l in layers if re.search(l[2], folder, re.I) and re.search(l[3], name, re.I)), None)


def read_map(raw, conf, icons, today):
    zf = zipfile.ZipFile(io.BytesIO(raw)) if raw[:2] == b"PK" else None
    if zf: raw = zf.read(next(n for n in zf.namelist() if n.lower().endswith(".kml")))
    doc = ET.fromstring(raw).find("k:Document", NS)
    st, layers, box = styles_of(doc), list(conf["layers"]), conf.get("box")
    areas, lines, points, seen, away = [], [], [], {}, []

    def icon(href, icons=icons):
        if not zf or not href.startswith("images/"): return None
        from PIL import Image
        im = Image.open(io.BytesIO(zf.read(href))).convert("RGBA")
        im.thumbnail((64, 64), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, "WEBP", quality=86, method=4)
        uri = "data:image/webp;base64," + base64.b64encode(b.getvalue()).decode()
        return next((i for i, x in enumerate(icons) if x[0] == uri), None) if any(x[0] == uri for x in icons) else (icons.append([uri, *im.size]) or len(icons) - 1)

    ic = {}
    for fi, folder in enumerate(doc.findall("k:Folder", NS)):
        fname = text(folder, "k:name")
        for pm in folder.iter("{%s}Placemark" % NS["k"]):
            name = re.sub(r"\s+", " ", text(pm, "k:name"))
            pt = pm.find(".//k:Point/k:coordinates", NS)
            surl = text(pm, "k:styleUrl").lstrip("#"); s = st.get(surl, {})
            if pt is not None:
                lng, lat = coords(pt.text, 5)[0]
                if box and not (box[0] <= lat <= box[2] and box[1] <= lng <= box[3]):   # another country's pins on the same map
                    away.append((lng, lat, name, pm, s, surl)); continue
            g = pick(layers, fname, name)
            if not g:
                g = f"f{fi}"; layers.append((g, fname, "^" + re.escape(fname) + "$", ""))
            desc, links, imgs = clean_desc(text(pm, "k:description"))
            if re.search(r"\bfill-opacity:", desc): desc = ""
            date = parse_date(desc, today)
            if date: desc = re.sub(r"\s*\b[A-Z][a-z]+\.? \d{1,2}(st|nd|rd|th)?(,? \d{4})?\s*$", "", desc)
            more = {k: v for k, v in (("d", desc[:900]), ("l", links[:4]), ("img", imgs[:3]), ("date", date)) if v}
            if pt is not None:
                near = [p for p in seen.get(name.lower(), []) if abs(p["at"][0] - lng) < .01 and abs(p["at"][1] - lat) < .01]
                if near: continue   # one pin per place: the older list repeats the newer one, and a spot is sometimes marked twice
                if s.get("href") not in ic: ic[s.get("href")] = icon(s.get("href") or "")
                p = {"g": g, "n": name, "at": [lng, lat], "ic": ic[s.get("href")], "s": (re.match(r"icon-(\d+)", surl) or [0, ""])[1], **more}
                points.append(p); seen.setdefault(name.lower(), []).append(p)
                continue
            polys = []
            for poly in pm.iter("{%s}Polygon" % NS["k"]):
                rings = [coords(c.text, 5) for c in [poly.find("k:outerBoundaryIs/k:LinearRing/k:coordinates", NS), *poly.findall("k:innerBoundaryIs/k:LinearRing/k:coordinates", NS)] if c is not None]
                size = km2(rings[0])
                tol = .0012 if size > 3000 else .0005 if size > 200 else .00005
                rings = [[[round(x, 4 if tol > 1e-4 else 5), round(y, 4 if tol > 1e-4 else 5)] for x, y in simplify(r, tol)] for r in rings]
                rings = [r for r in rings if len(r) >= 3]
                if rings: polys.append(rings)
            if polys:
                size = [km2(p[0]) - sum(km2(h) for h in p[1:]) for p in polys]
                areas.append({"g": g, "n": name, "col": s.get("poly") or "#888888", "a": s.get("a", .3), "lc": s.get("line") or "#888888", "w": s["w"] if "w" in s else 1.2,
                              "at": middle(polys[size.index(max(size))]), "km": round(sum(size), 2), "p": polys, **more})
            ls = [simplify(coords(text(l, "k:coordinates"), 4), .001) for l in pm.iter("{%s}LineString" % NS["k"])]
            if any(len(l) > 1 for l in ls):
                lines.append({"g": g, "n": name, "col": s.get("line") or "#888888", "w": s.get("w", 1.2), "p": [l for l in ls if len(l) > 1], **more})
    if not areas: raise ValueError("the map came back without areas")
    areas.sort(key=lambda a: -a["km"])   # small areas on top, so each can be seen and clicked
    used = {x["g"] for x in areas + lines + points}
    cuba, cicons = [], []
    for lng, lat, name, pm, s, surl in away:
        if not (CUBA_BOX[0] <= lat <= CUBA_BOX[2] and CUBA_BOX[1] <= lng <= CUBA_BOX[3]): continue
        desc, links, imgs = clean_desc(text(pm, "k:description"))
        cuba.append({"n": name, "lat": lat, "lng": lng, "ic": icon(s.get("href") or "", cicons), "s": (re.match(r"icon-(\d+)", surl) or [0, ""])[1],
                     **{k: v for k, v in (("d", desc[:900]), ("l", links[:4]), ("img", imgs[:3])) if v}})
    if away: print(f"  {len(away)} pins outside the country, {len(cuba)} of them in Cuba")
    return {"cuba": {"icons": cicons, "pins": cuba}, "title": text(doc, "k:name"), "layers": [{"k": l[0], "n": l[1], **({"off": 1} if "off" in l[4:] else {})} for l in layers if l[0] in used], "areas": areas, "lines": lines, "points": points}


def main(args):
    local = dict(a.split("=", 1) for a in args)
    today = datetime.datetime.now(datetime.timezone.utc).date()
    try: old = {w["k"]: w for w in json.loads(OUT.read_text("utf-8"))["wars"]}
    except (OSError, ValueError, KeyError): old = {}
    wars, failed = [], []
    for k, conf in WARS.items():
        if local and k not in local:
            if k in old: wars.append(old[k])
            continue
        was = old.get(k, {})
        try:
            icons = []
            w = read_map(Path(local[k]).read_bytes() if local else get("https://www.google.com/maps/d/kml?mid=" + conf["mid"]), conf, icons, today)
            try: when = None if local else edited(get(VIEW + conf["mid"]).decode("utf-8", "replace"))
            except OSError as e: when = None; print("  no edit time:", e)
            cuba = w.pop("cuba")
            w = {"k": k, "by": conf["by"], "src": VIEW + conf["mid"], "edited": when or was.get("edited"), **w, "icons": icons}
            if k == "haiti":   # written even when empty: pins their author took down must go here too
                CUBA_OUT.write_text(json.dumps({"by": w["by"], "src": w["src"], "edited": w["edited"], **cuba}, ensure_ascii=False, separators=(",", ":")), "utf-8")
            print(f"{k}: {w['title']!r}, edited {w['edited']}, {len(w['areas'])} areas, {len(w['lines'])} lines, {len(w['points'])} points, {len(icons)} icons; "
                  + ", ".join(f"{l['n']} {sum(x['g'] == l['k'] for x in w['areas'] + w['lines'] + w['points'])}" for l in w["layers"]))
        except Exception as e:   # one map gone or private must not take the others with it
            failed.append(k); print(f"{k}: FAILED {e!r}", file=sys.stderr)
            if not was: continue
            w = was
        wars.append(w)
    if failed and len(failed) == len(WARS): sys.exit("no map could be read")
    s = json.dumps({"wars": wars, "failed": failed}, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(s, "utf-8"); print("wars.json", round(len(s.encode()) / 1e3), "KB")


if __name__ == "__main__":
    main(sys.argv[1:])
