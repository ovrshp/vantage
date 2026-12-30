#!/usr/bin/env python3
"""S2 Underground Common Intelligence Picture (CC BY-NC-SA 4.0) and public infrastructure layers.

  python tools/build_s2.py        -> data/s2.js        incidents (every 30 minutes)
  python tools/build_s2.py ref    -> data/ref-*.json   reference layers (weekly)

Privacy rules applied here, before anything reaches the site:
  * street addresses are never copied; US incident points are rounded to ~100 m
  * suspect names and photos are never copied, and a suspect's name is removed from the notes
  * listings of organisations, meeting places, "safehouses" and protest sites are not collected
"""
import base64, datetime, hashlib, io, json, re, sys, time, urllib.parse, urllib.request, zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
UA = {"User-Agent": "Mozilla/5.0 (Vantage geomonitor; +https://ovrshp.github.io/vantage/)", "Referer": "https://www.arcgis.com/"}
S2 = "https://services.arcgis.com/OeCRCKr7XFYQNdyJ/arcgis/rest/services/"
TODAY = datetime.datetime.now(datetime.timezone.utc).date()


def get(url, tries=4):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
        except Exception as e:
            if i == tries - 1:
                raise
            print("retry", url[:90], e)
            time.sleep(4 * (i + 1))


OIDS = {}


def query(layer, where="1=1", fields="*", geom=True, offset=None, prec=5, page=2000):
    """All features of an ArcGIS feature layer, in WGS84."""
    out, start = [], 0
    oid = OIDS.get(layer)
    if not oid:
        info = json.loads(get(layer + "?f=json"))
        oid = OIDS[layer] = info.get("objectIdField") or next((f["name"] for f in info.get("fields", []) if f.get("type") == "esriFieldTypeOID"), "OBJECTID")
    while True:
        p = {"where": where, "outFields": fields, "returnGeometry": "true" if geom else "false", "outSR": 4326,
             "orderByFields": oid, "resultOffset": start, "resultRecordCount": page, "geometryPrecision": prec, "f": "json"}
        if offset:
            p["maxAllowableOffset"] = offset
        j = json.loads(get(layer + "/query?" + urllib.parse.urlencode(p)))
        if "error" in j:
            raise RuntimeError(f"{layer}: {j['error']}")
        fs = j.get("features", [])
        out += fs
        if not fs or not (j.get("exceededTransferLimit") or len(fs) == page):
            return out
        start += len(fs)


def txt(v, n=600):
    if v is None:
        return ""
    v = re.sub(r"<[^>]+>", " ", str(v)).replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", v).strip()[:n]


def links(a, keys):
    out = []
    for k in keys:
        for u in re.findall(r"https?://[^\s<>\"']+", str(a.get(k) or "")):
            u = u.rstrip(".,)")
            if u not in out:
                out.append(u)
    return out[:4]


def num(v):
    try:
        return max(0, int(v or 0))
    except (TypeError, ValueError):
        return 0


def words(s):
    """USAKineticStrike -> USA Kinetic Strike"""
    s = str(s or "").replace("PLASIGINT", "PLA SIGINT")
    s = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", str(s or "").strip())
    return re.sub(r"\s+", " ", s).strip()


def pt(f, dec):
    g = f.get("geometry") or {}
    x, y = g.get("x"), g.get("y")
    if x is None or y is None or (abs(x) < 1e-6 and abs(y) < 1e-6) or abs(y) > 85:
        return None
    return round(y, dec), round(x, dec)


def date_of(v):
    if v in (None, ""):
        return None, None
    d = datetime.datetime.fromtimestamp(v / 1000, datetime.timezone.utc).date() if isinstance(v, (int, float)) else None
    if d is None:
        return None, None
    if d > TODAY:       # typed in the future: keep it, but don't trust it
        return None, d.isoformat()
    return d.isoformat(), None


def posted(urls):
    """The latest day an X post linked as the source was published. The post id itself carries the time."""
    t = [int(m.group(1)) for m in (re.search(r"//(?:www\.)?(?:x|twitter)\.com/[^/]+/status/(\d{17,20})", u) for u in urls) if m]
    return datetime.datetime.fromtimestamp(((max(t) >> 22) + 1288834974657) / 1000, datetime.timezone.utc).date() if t else None


def wrong_month(day, urls):
    """The right day when S2 typed the month after the one its own source was posted in, else None.
    An event can't happen a month after the post that reports it. Only the clear case is corrected: same day, one month out."""
    src = posted(urls)
    if not day or not src:
        return None
    typed = datetime.date.fromisoformat(day)
    y, m = (typed.year, typed.month - 1) if typed.month > 1 else (typed.year - 1, 12)
    try:
        fixed = datetime.date(y, m, typed.day)
    except ValueError:
        return None
    return fixed.isoformat() if abs((fixed - src).days) <= 1 else None


# ---------------- S2's own map symbols ----------------
ICONS, ICON_LAYERS = {}, {}
ICON_SRC = {"irk": "Iran_Kinetic_Events/FeatureServer/3", "euk": "Kinetic_Activity_Tracker_Europe/FeatureServer/22", "ock": "KineticActivitiesTrackerOCONUS/FeatureServer/21",
            "usk": "Domestic_Terrorism_Tracker/FeatureServer/1", "cct": "Cultural_Crime_Tracker/FeatureServer/20", "sites": "Iran_Common_Intelligence_Picture/FeatureServer/2",
            "infra": "Persian_Gulf_Critical_Infrastructure/FeatureServer/22", "pla": "China_PLA_Centers_of_Gravity/FeatureServer/0", "sau": "Saudi_Arabia_Centers_of_Gravity/FeatureServer/0"}


def icon(sym):
    """Store one picture-marker symbol, trimmed and shrunk; returns [id, display size in px]."""
    data = (sym or {}).get("imageData")
    if not data:
        return None
    size = (sym.get("height") or sym.get("width") or 20) * 4 / 3
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(base64.b64decode(data))).convert("RGBA")
        H = im.size[1]
        box = im.getbbox()
        if box:
            im = im.crop(box)
        size *= im.size[1] / H if H else 1
        im.thumbnail((64, 64), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "PNG")
        data = base64.b64encode(buf.getvalue()).decode()
        w, h = im.size
    except Exception as e:
        print("icon", e)
        w, h = sym.get("width") or 20, sym.get("height") or 20
    k = hashlib.sha1(data.encode()).hexdigest()[:10]
    ICONS[k] = {"u": "data:image/png;base64," + data, "w": w, "h": h}
    return [k, max(10, round(size))]


def build_icons():
    for key, path in ICON_SRC.items():
        try:
            r = (json.loads(get(S2 + path + "?f=json")).get("drawingInfo") or {}).get("renderer") or {}
            m = {}
            for u in r.get("uniqueValueInfos") or []:
                k = icon(u.get("symbol"))
                if k:
                    m[str(u.get("value"))] = k
            ICON_LAYERS[key] = {"m": m, "d": icon(r.get("defaultSymbol") or r.get("symbol"))}
        except Exception as e:
            print("icons", key, e)
    if ICON_LAYERS:
        out = json.dumps({"icons": ICONS, "layers": ICON_LAYERS}, separators=(",", ":"))
        (OUT / "s2icons.json").write_text(out, "utf-8")
        print("icons:", len(ICONS), f"{len(out) / 1000:.0f} KB")


# ---------------- incidents ----------------
NOT_INCIDENT = re.compile(r"site$|staging|biolab|falseflag|safehouse|observationpost|trainingfacility|encampment|patrol|support|ukrainewarstrike", re.I)

IR_CAT = [("us", r"^USA(Kinetic|.*Strike)"), ("missile", r"Ballistic|Missile"), ("ship", r"Merchant|Tanker|Vessel(Sunk|Struck)"),
          ("drone", r"FPV|Drone|ATGM|Shahed"), ("loss", r"Downed|Warship|USVSunk|Struck$|Sunk$"), ("naval", r"Mine|Interdiction|Seiz|Board")]
W_CAT = [("shooting", r"small ?arms|shoot|sniper|gun"), ("stabbing", r"stab|knife|machete"), ("bomb", r"ied|bomb|explos|incend|grenade|chemical"),
         ("arson", r"arson|fire"), ("ramming", r"ramming|vehicle"), ("riot", r"riot|loot|mob|takeover|unrest|brawl"),
         ("strike", r"strike|missile|drone|vessel|war|plane|aircraft"), ("sabotage", r"sabotage|vandal|cable"),
         ("violence", r"killing|murder|assault|attack|kidnap|traffick|hostage")]
NICE = {"USAKineticStrike": "US strike", "IranianBallisticMissileStrike": "Iranian ballistic missile strike", "MerchantVesselSunk": "Merchant vessel sunk",
        "MerchantVesselStruck": "Merchant vessel struck", "FPVDroneStrike": "FPV drone strike", "IranWarshipStruck": "Iranian warship struck",
        "AmericanAircraftDowned": "US aircraft downed", "IranianMinelaying": "Iranian mine-laying", "USAMaritimeInterdiction": "US maritime interdiction",
        "ATGMStrike": "Anti-tank missile strike", "USAUSVSunk": "US uncrewed vessel sunk", "DownedIranianAircraft": "Iranian aircraft downed",
        "IsolatedPersonnel": "Isolated personnel", "SmallArmsAttack": "Small-arms attack", "MassFightMobIncident": "Mass fight / mob incident",
        "StreetTakeover": "Street takeover", "VehicleRammingAttack": "Vehicle-ramming attack", "MassStabbing": "Mass stabbing", "ActiveShooter": "Active shooter",
        "CivilianPlaneCrash": "Civilian plane crash", "ChemicalWeaponsAttack": "Chemical attack"}


def cat(t, table):
    for k, rx in table:
        if re.search(rx, t, re.I):
            return k
    return "other"


def scrub(text, names):
    for nm in names:
        parts = [p for p in re.split(r"[\s,]+", nm) if len(p) > 2]
        for p in sorted(set([nm] + parts), key=len, reverse=True):
            text = re.sub(r"\b" + re.escape(p) + r"\b", "the suspect", text, flags=re.I)
    return re.sub(r"(the suspect)(\s+the suspect)+", r"\1", text)


def incident(a, f, src, region, tkey, dec, notes_keys, link_keys, title_key=None, names=()):
    t_raw = str(a.get(tkey) or "").strip()
    if not t_raw or NOT_INCIDENT.search(t_raw.replace(" ", "")):
        return None
    p = pt(f, dec)
    if not p:
        return None
    d, dx = date_of(a.get("Date"))
    notes = " · ".join(x for x in (txt(a.get(k)) for k in notes_keys) if x)
    if names:
        notes = scrub(notes, names)
    killed = {k[:-6].lower(): num(a.get(k)) for k in a if k.endswith("Killed") or k == "UknownKilled"}
    wounded = {k[:-7].lower(): num(a.get(k)) for k in a if k.endswith("Wounded")}
    cas = {g: [killed.get(g, 0) + (killed.get("uknown", 0) if g == "unknown" else 0), wounded.get(g, 0)] for g in ("civilian", "friendly", "enemy", "neutral", "unknown")}
    cas = {g: v for g, v in cas.items() if v[0] or v[1]}
    x = {"s": src, "r": region, "d": d, "t": NICE.get(t_raw.replace(" ", ""), words(t_raw)), "c": cat(t_raw, IR_CAT if region == "ir" else W_CAT), "tr": t_raw,
         "lat": p[0], "lng": p[1], "u": links(a, link_keys)}
    fixed = wrong_month(d or dx, x["u"])
    if fixed:            # dt: the day as S2 typed it, shown next to the corrected one
        x["d"], x["dt"], dx = fixed, d or dx, None
    if dx:
        x["dx"] = dx
    mo = txt(a.get("AttackMotive") or "", 80)
    if mo and mo.lower() not in ("null", "unknown", "none"):
        x["m"] = mo
    if title_key and txt(a.get(title_key), 120):
        x["n"] = txt(a.get(title_key), 120)
    if notes:
        x["o"] = notes[:700]
    if cas:
        x["cas"] = cas
    if txt(a.get("ReportCredit"), 60):
        x["by"] = txt(a.get("ReportCredit"), 60)
    return x


def build_incidents():
    items = []
    feeds = [
        ("Iran_Kinetic_Events/FeatureServer/3", "irk", "ir", "IncidentType", 4, ("Description", "Notes"), ("Research1", "Research2", "Research3"), "IncidentName"),
        ("Kinetic_Activity_Tracker_Europe/FeatureServer/22", "euk", "eu", "AttackType", 4, ("Notes",), ("Research", "Research2"), None),
        ("KineticActivitiesTrackerOCONUS/FeatureServer/21", "ock", "oc", "AttackType", 4, ("Notes",), ("Research", "Research2"), None),
        ("Domestic_Terrorism_Tracker/FeatureServer/1", "usk", "us", "AttackType", 3, ("Notes",), ("Research", "Research2", "Research3", "Research4"), None),
    ]
    for path, src, region, tkey, dec, nk, lk, title in feeds:
        n0 = len(items)
        for f in query(S2 + path):
            x = incident(f["attributes"], f, src, region, tkey, dec, nk, lk, title)
            if x:
                items.append(x)
        print(f"{src}: {len(items) - n0}")
    # Cultural Crime Tracker: suspect names and photos dropped, names scrubbed from the notes
    n0 = len(items)
    for f in query(S2 + "Cultural_Crime_Tracker/FeatureServer/20"):
        a = f["attributes"]
        names = [n for n in re.split(r"\s*(?:,|;|/|\band\b|&)\s*", str(a.get("SuspectName") or "")) if n.strip() and n.strip().lower() not in ("unknown", "0")]
        x = incident({**a, "AttackType": a.get("CrimeType")}, f, "cct", "us", "AttackType", 3, ("Notes",), ("Research1", "Research2"), None, names)
        if x:
            items.append(x)
    print(f"cct: {len(items) - n0}")
    # Organisation tracker: only entries tied to designated terrorist groups, cartels or weapons cases that a news outlet or
    # government source documents. Political groups, activists, meeting places, libraries, churches and businesses are never taken.
    n0 = len(items)
    SOCIAL = re.compile(r"(^|\.)(x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|t\.me|youtube\.com|youtu\.be|reddit\.com|linktr\.ee)$", re.I)
    THREAT = re.compile(r"qaeda|isis|isil|islamic state|hezbollah|hamas|cartel|tren de aragua|ms-?13|chemical weapon|nerve agent|biolab|bioweapon|explosive|bomb", re.I)
    POLITICAL = re.compile(r"dsa|democratic socialist|blm|black lives|antifa|\bice\b|anti-?ice|sunrise|women voters|panther|protest|union|church|mosque|masjid|synagogue|jewish|library|school", re.I)
    for f in query(S2 + "Domestic_Terrorist_Organization_Tracker/FeatureServer/26"):
        a = f["attributes"]
        blob = " ".join(str(a.get(k) or "") for k in ("InstallationType", "Affiliation", "Description", "Notes", "InstallationName"))
        if not THREAT.search(blob) or POLITICAL.search(" ".join(str(a.get(k) or "") for k in ("InstallationType", "Affiliation", "InstallationName"))):
            continue
        src = [u for u in links(a, ("Research1", "Research2", "Research3")) if not SOCIAL.search(urllib.parse.urlparse(u).netloc.split(":")[0].removeprefix("www."))]
        p = pt(f, 3)
        if not src or not p:
            continue
        raid = re.search(r"raid|fbi|federal agents|arrest|charged|indict", blob, re.I)
        items.append({"s": "dto", "r": "us", "d": None, "t": "Federal raid" if raid else words(a.get("InstallationType")), "c": "bomb", "tr": str(a.get("InstallationType") or ""),
                      "m": words(a.get("InstallationType")), "o": txt(a.get("Description"), 500), "lat": p[0], "lng": p[1], "u": src})
    print(f"dto: {len(items) - n0}")
    items.sort(key=lambda x: (x["d"] or "0000"), reverse=True)
    out = {"source": "S2 Underground Common Intelligence Picture", "license": "CC BY-NC-SA 4.0",
           "home": "https://www.arcgis.com/apps/mapviewer/index.html?webmap=204a59b01f4443cd96718796fd102c00",
           "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}
    f = OUT / "s2.js"
    if f.exists():
        try:
            prev = json.loads(f.read_text("utf-8")[len("window.GEO_S2="):].rstrip().rstrip(";"))
            if prev.get("items") == items:
                return print("no change")
        except Exception:
            pass
    f.write_text("window.GEO_S2=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    print(len(items), "incidents")


# ---------------- reference layers ----------------
def paths(f, dec):
    g = f.get("geometry") or {}
    out = []
    for p in g.get("paths") or g.get("rings") or []:
        q = []
        for x, y in p:
            c = [round(x, dec), round(y, dec)]
            if not q or q[-1] != c:
                q.append(c)
        if len(q) >= 2:
            out.append(q)
    return out


def chain(segs, tol):
    """Join segments that share end points, then thin them (Douglas-Peucker), so a pipeline isn't 30,000 tiny pieces."""
    from collections import defaultdict
    import math
    segs = [[tuple(c) for c in sg] for sg in segs if len(sg) >= 2]
    ends = defaultdict(list)
    for i, sg in enumerate(segs):
        ends[sg[0]].append(i); ends[sg[-1]].append(i)
    used, out = [False] * len(segs), []
    for i in range(len(segs)):
        if used[i]:
            continue
        used[i] = True
        line = list(segs[i])
        for _ in range(2):
            while True:
                e = line[-1]
                j = next((j for j in ends[e] if not used[j]), None)
                if j is None:
                    break
                used[j] = True
                sg = segs[j]
                line += sg[1:] if sg[0] == e else list(reversed(sg))[1:]
            line.reverse()
        out.append(line)

    def dp(pts):
        if len(pts) < 3:
            return pts
        (x1, y1), (x2, y2) = pts[0], pts[-1]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy) or 1e-12
        imax, dmax = 0, 0
        for k in range(1, len(pts) - 1):
            x, y = pts[k]
            dd = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / L
            if dd > dmax:
                imax, dmax = k, dd
        if dmax <= tol:
            return [pts[0], pts[-1]]
        return dp(pts[:imax + 1])[:-1] + dp(pts[imax:])
    res = []
    for line in out:
        t = dp(line)
        if len(t) > 2 or abs(t[0][0] - t[-1][0]) + abs(t[0][1] - t[-1][1]) > 0.03:
            res.append([list(c) for c in t])
    return res


def centre(f):
    rings = (f.get("geometry") or {}).get("rings") or []
    if not rings:
        return None
    r = max(rings, key=len)
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    return round(sum(ys) / len(ys), 4), round(sum(xs) / len(xs), 4)


def site_rows(path, kmap, extra=()):
    rows = []
    for f in query(S2 + path):
        a, p = f["attributes"], pt(f, 4)
        t = str(a.get("InstallationType") or "").strip()
        if not p or not t or CIVIL.search(t.replace(" ", "")):
            continue
        ex = [txt(a.get(k), 200) for k in extra][:1]
        rows.append([p[1], p[0], cat(t, kmap), words(t), txt(a.get("InstallationName"), 90), txt(a.get("OperationalStatus"), 30), ex[0] if ex else "", t])
    return rows


CIVIL = re.compile(r"overseas|embassy|consulate|association|servicecenter|chem|biolab|safehouse|observationpost|trainingfacility|protest|church|mosque|school|business", re.I)
SITE_CAT = [("nuclear", r"nuclear|enrich|reactor|centrifuge"), ("missile", r"missile|silo|icbm|launch"), ("air", r"air(base|field|craft|port)|hangar|helipad"),
            ("ad", r"sam|aaa|radar|air ?defen"), ("naval", r"port|harbo|naval|pier|sub"), ("bunker", r"bunker|tunnel|underground"),
            ("ammo", r"ammo|munition|depot|storage"), ("energy", r"petrol|oil|gas|refin|dam|power|desal|rig"), ("ground", r"gun|base|barrack|operating|garrison|hq|command")]


def kml_polys(raw):
    if raw[:2] == b"PK":
        z = zipfile.ZipFile(io.BytesIO(raw))
        raw = z.read(next(n for n in z.namelist() if n.lower().endswith(".kml")))
    s = raw.decode("utf-8", "ignore")
    out = []
    for pm in re.findall(r"<Placemark[\s\S]*?</Placemark>", s):
        name = txt((re.search(r"<name>([\s\S]*?)</name>", pm) or [None, ""])[1], 80)
        for c in re.findall(r"<coordinates>([\s\S]*?)</coordinates>", pm):
            pts = [[round(float(v.split(",")[0]), 4), round(float(v.split(",")[1]), 4)] for v in c.split() if v.count(",") >= 1]
            if len(pts) >= 2:
                out.append({"n": name, "p": pts})
    return out


def safe(label, fn, default):
    try:
        return fn()
    except Exception as e:
        print("FAILED", label, e)
        return default


def build_ref():
    iran, world, us = {}, {}, {}
    PP = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/"
    CAB = "https://services.arcgis.com/bDAhvQYMG4WL8O5o/arcgis/rest/services/Global_Submarine_Cable_Map/FeatureServer/"
    iran["sites"] = safe("iran sites", lambda: site_rows("Iran_Common_Intelligence_Picture/FeatureServer/2", SITE_CAT), [])
    iran["infra"] = safe("gulf infra", lambda: site_rows("Persian_Gulf_Critical_Infrastructure/FeatureServer/22", SITE_CAT, ("FacilityOwner",)), [])

    def gulf_pipes():
        out = []
        for f in query("https://services.arcgis.com/jDGuO8tYggdCCnUJ/arcgis/rest/services/Persian_Gulf_and_Caspian_Sea_Existing_and_Proposed_Gas_and_Oil_Pipelines/FeatureServer/0", offset=0.005, prec=3):
            a = f["attributes"]
            nm = next((txt(a[k], 80) for k in a if re.search(r"name", k, re.I) and a[k]), "")
            st = next((txt(a[k], 30) for k in a if re.search(r"status|exist|propos", k, re.I) and a[k]), "")
            out += [{"n": nm, "s": st, "p": p} for p in paths(f, 3)]
        return out
    iran["pipes"] = safe("gulf pipes", gulf_pipes, [])
    iran["mines"] = safe("minefield", lambda: kml_polys(get("https://www.arcgis.com/sharing/rest/content/items/a3bcdd64dea34da18ad8f3bbf9255a4f/data")), [])
    world["pla"] = safe("pla", lambda: site_rows("China_PLA_Centers_of_Gravity/FeatureServer/0", SITE_CAT, ("Personnel",)), [])
    world["sau"] = safe("saudi", lambda: site_rows("Saudi_Arabia_Centers_of_Gravity/FeatureServer/0", SITE_CAT, ("Personnel",)), [])
    world["cables"] = safe("cables", lambda: [{"n": txt(a.get("Name"), 90), "cap": txt(a.get("Capacity_G"), 30), "km": a.get("Distance_K"), "y": txt(a.get("InService"), 12), "u": txt(a.get("URL1"), 200), "p": ps}
                                              for f in query(CAB + "1", offset=0.02, prec=2) for a, ps in [(f["attributes"], paths(f, 2))] if ps], [])
    world["landing"] = safe("landing", lambda: [[p[1], p[0], txt(a.get("Name"), 80), txt(a.get("Country"), 40)] for f in query(CAB + "0") for a, p in [(f["attributes"], pt(f, 3))] if p], [])
    us["plants"] = safe("plants", lambda: [[p[1], p[0], txt(a.get("Plant_Name"), 80), txt(a.get("PrimSource"), 30), round(a.get("Total_MW") or 0), txt(a.get("Utility_Na"), 80), txt(a.get("State"), 20)]
                    for f in query(PP + "Power_Plants_in_the_US/FeatureServer/0", "Total_MW>=100", "Plant_Name,PrimSource,Total_MW,Utility_Na,State")
                    for a, p in [(f["attributes"], pt(f, 3))] if p], [])
    us["tx"] = safe("tx", lambda: [{"v": int(a.get("VOLTAGE") or 0), "o": txt(a.get("OWNER"), 60), "p": p}
                for f in query(PP + "US_Electric_Power_Transmission_Lines/FeatureServer/0", "VOLTAGE>=345", "VOLTAGE,OWNER", offset=0.01, prec=3)
                for a in [f["attributes"]] for p in paths(f, 3)], [])
    us["subs"] = safe("subs", lambda: [[p[1], p[0], txt(a.get("NAME"), 60), int(a.get("MAX_VOLT") or 0), txt(a.get("STATE"), 4)]
                  for f in query("https://services6.arcgis.com/OO2s4OoyCZkYJ6oE/arcgis/rest/services/Substations/FeatureServer/0", "MAX_VOLT>=345", "NAME,MAX_VOLT,STATE")
                  for a, p in [(f["attributes"], pt(f, 3))] if p], [])
    us["pipes"] = safe("petro pipes", lambda: [{"t": "petro", "n": txt(a.get("Pipename") or a.get("Opername"), 60), "p": p}
                   for f in query(PP + "Petroleum_Products_Pipelines_1/FeatureServer/0", offset=0.01, prec=3) for a in [f["attributes"]] for p in paths(f, 3)], [])
    us["pipes"] += safe("ngl pipes", lambda: [{"t": "ngl", "n": "", "p": p} for p in chain(
        [p for f in query("https://services2.arcgis.com/LYMgRMwHfrWWEg3s/arcgis/rest/services/HIFLD_US_Natural_Gas_Liquid_Pipelines/FeatureServer/0", fields="OBJECTID", offset=0.02, prec=2) for p in paths(f, 2)], 0.02)], [])
    us["mil"] = safe("mirta", lambda: [[c[1], c[0], txt(a.get("SITENAME") or a.get("FEATURENAME"), 90), txt(a.get("SITEREPORTINGCOMPONENT"), 30), txt(a.get("STATENAMECODE"), 20), txt(a.get("SITEOPERATIONALSTATUS"), 20)]
                 for f in query(PP + "MIRTA_Polygons_A_view/FeatureServer/0", offset=0.01, prec=3) for a, c in [(f["attributes"], centre(f))] if c], [])
    built = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for name, d in (("iran", iran), ("world", world), ("us", us)):
        f = OUT / f"ref-{name}.json"
        if f.exists():
            try:
                old = json.loads(f.read_text("utf-8"))
                for k, v in list(d.items()):
                    if not v and old.get(k):
                        d[k] = old[k]
                        print("kept previous", name, k)
            except Exception:
                pass
        d["built"] = built
        s = json.dumps(d, ensure_ascii=False, separators=(",", ":"))
        (OUT / f"ref-{name}.json").write_text(s, "utf-8")
        print(f"ref-{name}.json", f"{len(s) / 1e6:.2f} MB", {k: len(v) for k, v in d.items() if isinstance(v, list)})


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    if sys.argv[1:] == ["ref"]:
        build_ref()
    else:
        build_icons()
        build_incidents()
