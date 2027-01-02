#!/usr/bin/env python3
"""S2 Underground's daily intelligence report, The Wire (published on their Obsidian site) -> data/wire.js

Each report is split into its regional paragraphs (with the analyst comment that follows each), and every
paragraph is pinned to the place it is about. Also lists the reference library (field manuals, guides).
"""
import datetime, json, re, urllib.parse, urllib.request
from pathlib import Path
from places import Places

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data"
SITE = "36dbce946d96b0d624ab0a49432efd3e"
API = "https://publish-01.obsidian.md"
PUB = "https://publish.obsidian.md/s2underground/"
UA = {"User-Agent": "Mozilla/5.0 (North Star monitor; +https://ovrshp.github.io/vantage/)", "Referer": "https://publish.obsidian.md/s2underground"}
KEEP = 30          # most recent reports kept

MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}

# places the reports use as paragraph headings -> [lat, lng]
REGIONS = {
    "middle east": [27.0, 51.5], "persian gulf": [27.0, 51.5], "the gulf": [27.0, 51.5], "gulf": [27.0, 51.5], "strait of hormuz": [26.55, 56.3], "hormuz": [26.55, 56.3],
    "red sea": [19.5, 39.0], "gulf of aden": [12.5, 47.0], "levant": [33.5, 36.0], "gaza": [31.45, 34.4], "west bank": [31.95, 35.25], "golan": [33.0, 35.75],
    "europe": [50.5, 9.0], "western europe": [48.5, 3.0], "eastern europe": [50.0, 27.0], "central europe": [49.5, 16.0], "northern europe": [60.0, 15.0],
    "balkans": [43.5, 20.5], "baltic": [57.5, 21.0], "baltics": [57.0, 24.5], "black sea": [43.5, 34.0], "caucasus": [42.3, 44.5], "scandinavia": [62.0, 15.0], "nordic": [62.0, 15.0],
    "africa": [6.0, 20.0], "north africa": [28.0, 12.0], "west africa": [11.0, -3.0], "east africa": [2.0, 38.0], "horn of africa": [8.0, 46.0], "sahel": [15.0, 2.0],
    "asia": [32.0, 100.0], "east asia": [35.0, 120.0], "south asia": [24.0, 79.0], "southeast asia": [10.0, 106.0], "central asia": [43.0, 66.0],
    "indo-pacific": [12.0, 128.0], "pacific": [12.0, 150.0], "south china sea": [13.0, 114.0], "east china sea": [29.0, 125.0], "taiwan strait": [24.5, 119.5], "korean peninsula": [38.0, 127.5],
    "latin america": [-8.0, -62.0], "south america": [-15.0, -60.0], "central america": [14.5, -87.0], "caribbean": [18.0, -73.0], "arctic": [76.0, 20.0], "antarctica": [-80.0, 0.0],
    "washington d.c.": [38.9, -77.03], "washington dc": [38.9, -77.03], "d.c.": [38.9, -77.03], "dc": [38.9, -77.03], "national": [39.5, -98.35], "nationwide": [39.5, -98.35], "homefront": [39.5, -98.35],
    "usa": [39.5, -98.35], "united states": [39.5, -98.35], "america": [39.5, -98.35], "us": [39.5, -98.35], "american south": [33.0, -87.0], "midwest": [41.5, -90.0],
    "far east": [35.0, 125.0], "paraguay": [-25.3, -57.6], "latam": [-8.0, -62.0], "mena": [27.0, 30.0], "kurdistan": [36.4, 44.0], "kashmir": [34.1, 75.5], "donbas": [48.0, 38.0], "crimea": [45.0, 34.1], "siberia": [60.0, 100.0],
}
STATES = {"Alabama": [32.8, -86.8], "Alaska": [64.2, -152.3], "Arizona": [34.3, -111.7], "Arkansas": [34.9, -92.4], "California": [37.2, -119.5], "Colorado": [39.0, -105.5],
          "Connecticut": [41.6, -72.7], "Delaware": [39.0, -75.5], "Florida": [28.6, -82.4], "Georgia (US)": [32.7, -83.4], "Hawaii": [20.8, -156.3], "Idaho": [44.4, -114.6],
          "Illinois": [40.0, -89.2], "Indiana": [39.9, -86.3], "Iowa": [42.1, -93.5], "Kansas": [38.5, -98.4], "Kentucky": [37.5, -85.3], "Louisiana": [31.1, -92.0],
          "Maine": [45.4, -69.2], "Maryland": [39.0, -76.8], "Massachusetts": [42.3, -71.8], "Michigan": [44.3, -85.4], "Minnesota": [46.3, -94.3], "Mississippi": [32.7, -89.7],
          "Missouri": [38.4, -92.5], "Montana": [47.0, -109.6], "Nebraska": [41.5, -99.8], "Nevada": [39.3, -116.6], "New Hampshire": [43.7, -71.6], "New Jersey": [40.2, -74.7],
          "New Mexico": [34.4, -106.1], "New York": [42.9, -75.5], "North Carolina": [35.6, -79.4], "North Dakota": [47.5, -100.5], "Ohio": [40.3, -82.8], "Oklahoma": [35.6, -97.5],
          "Oregon": [43.9, -120.6], "Pennsylvania": [40.9, -77.8], "Rhode Island": [41.7, -71.5], "South Carolina": [33.9, -80.9], "South Dakota": [44.4, -100.2],
          "Tennessee": [35.9, -86.4], "Texas": [31.5, -99.3], "Utah": [39.3, -111.7], "Vermont": [44.1, -72.7], "Virginia": [37.5, -78.9], "Washington": [47.4, -120.5],
          "West Virginia": [38.6, -80.6], "Wisconsin": [44.6, -89.9], "Wyoming": [43.0, -107.6],
          "Ontario": [50.0, -85.0], "Quebec": [52.0, -72.0], "British Columbia": [54.0, -125.0], "Alberta": [54.5, -115.0]}
CITIES = {"new york city": [40.71, -74.0], "nyc": [40.71, -74.0], "los angeles": [34.05, -118.24], "chicago": [41.88, -87.63], "miami": [25.77, -80.19], "minneapolis": [44.98, -93.27],
          "portland": [45.52, -122.68], "seattle": [47.61, -122.33], "philadelphia": [39.95, -75.17], "tel aviv": [32.08, 34.78], "jerusalem": [31.77, 35.21], "tehran": [35.69, 51.39],
          "kyiv": [50.45, 30.52], "moscow": [55.75, 37.62], "beijing": [39.9, 116.4], "london": [51.51, -0.13], "paris": [48.86, 2.35], "berlin": [52.52, 13.4], "brussels": [50.85, 4.35],
          "beirut": [33.89, 35.5], "damascus": [33.51, 36.29], "baghdad": [33.31, 44.36], "basra": [30.5, 47.8], "riyadh": [24.71, 46.68], "dubai": [25.2, 55.27], "doha": [25.29, 51.53]}
ALIAS = {"us": "US", "u.s.": "US", "usa": "US", "united states": "US", "america": "US", "uk": "GB", "u.k.": "GB", "britain": "GB", "great britain": "GB", "england": "GB",
         "scotland": "GB", "russia": "RU", "iran": "IR", "israel": "IL", "china": "CN", "prc": "CN", "taiwan": "TW", "north korea": "KP", "south korea": "KR", "dprk": "KP",
         "syria": "SY", "lebanon": "LB", "yemen": "YE", "iraq": "IQ", "kuwait": "KW", "saudi arabia": "SA", "uae": "AE", "united arab emirates": "AE", "qatar": "QA", "bahrain": "BH",
         "oman": "OM", "turkey": "TR", "turkiye": "TR", "türkiye": "TR", "venezuela": "VE", "cuba": "CU", "mexico": "MX", "canada": "CA", "ukraine": "UA", "belarus": "BY",
         "czech republic": "CZ", "czechia": "CZ", "congo": "CD", "drc": "CD", "ivory coast": "CI", "burma": "MM", "vatican": "VA"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()


def access(path):
    return get(f"{API}/access/{SITE}/" + "/".join(urllib.parse.quote(p) for p in path.split("/"))).decode("utf-8", "ignore")


def pub_url(path):
    p = re.sub(r"\.md$", "", path)
    return PUB + "/".join(urllib.parse.quote(s, safe=",").replace("%20", "+") for s in p.split("/"))


def gazetteer():
    names = {}
    try:
        for iso, (lat, lng, name) in json.loads((OUT / "countries.json").read_text("utf-8")).items():
            names[name.lower()] = [lat, lng, iso]
    except Exception as e:
        print("countries.json", e)
    for a, iso in ALIAS.items():
        for n, v in list(names.items()):
            if v[2] == iso:
                names[a] = v
                break
    return names


def locate(place, G, home=False):
    """Heading such as 'Middle East', 'Washington D.C.', 'Kuwait/Iraq', 'Florida' -> (lat, lng, iso)"""
    for part in re.split(r"\s*(?:/|&|,|\band\b)\s*", place):
        p = part.strip().strip(".").lower()
        if not p:
            continue
        nd = p.replace(".", "")
        R = {k.replace(".", ""): v for k, v in REGIONS.items()}
        if nd in R:
            return R[nd] + [None]
        if p in REGIONS:
            return REGIONS[p] + [None]
        if p in CITIES:
            return CITIES[p] + [None]
        for st, c in STATES.items():
            if p == st.lower().replace(" (us)", "") and (home or "(us)" not in st.lower()):
                return c + ["US"]
        if p in G:
            return G[p]
        for k in sorted(G, key=len, reverse=True):          # 'Northern Syria', 'Eastern Ukraine'
            if len(k) > 3 and re.search(r"\b" + re.escape(k) + r"\b", p):
                return G[k]
    return None


HEAD = re.compile(r"^([A-Z][A-Za-z.'’ /&,-]{1,40}?)\s*(?::|\s-\s|\s–\s)\s*(.+)$", re.S)
NOT_PLACE = re.compile(r"^(analyst|research|nomadnet|disclaimer|bibliography|obsidian|note|update|bluf)\b", re.I)


ACR = {"us", "usa", "uk", "eu", "un", "nato", "spr", "g20", "g7", "irgc", "ice", "fbi", "cia", "dhs", "dod", "doj", "ai", "uae", "gps", "lng", "opec", "idf", "ccp", "pla",
       "asv", "uav", "usv", "ukmto", "who", "cdc", "faa", "nyc", "tsa", "atf", "nsa", "fema", "dc", "d.c.", "prc", "dprk", "rsf", "sdf", "isis", "hts", "ied", "cbp", "osint", "gdp", "fed"}
DEMONYM = ["Iranian", "Israeli", "Russian", "Ukrainian", "Chinese", "American", "Saudi", "European", "Venezuelan", "Cuban", "Houthi", "Hezbollah", "Hamas", "Taiwanese", "Korean",
           "Japanese", "British", "French", "German", "Polish", "Turkish", "Syrian", "Iraqi", "Kuwaiti", "Emirati", "Qatari", "Omani", "Yemeni", "Lebanese", "Mexican", "Canadian",
           "Indian", "Pakistani", "Afghan", "Sudanese", "Somali", "Congolese", "Nigerian", "Kurdish", "Palestinian", "Gazan", "Baltic", "Nordic", "Arab", "Persian", "Atlantic",
           "Pacific", "Mediterranean", "Caribbean", "Congress", "Senate", "Pentagon", "White House", "Trump", "Netanyahu", "Putin", "Zelensky", "Xi", "Aramco", "Microsoft", "Azure",
           "Christmas", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January", "February", "March", "April", "June", "July", "August",
           "September", "October", "November", "December", "Strait of Hormuz", "Hormuz", "Red Sea", "Black Sea", "Persian Gulf", "Gulf", "Tel Aviv", "Gaza", "Kyiv", "Moscow"]


def sentence_case(t):
    """'IRANIAN TARGETING INCREASES IN PERSIAN GULF. G20 SUMMIT CONTINUES.' -> 'Iranian targeting increases in Persian Gulf. G20 summit continues.'"""
    if not t or not t.isupper():
        return t
    s = t.lower()
    names = set(DEMONYM) | set(STATES) | {k.title() for k in REGIONS if len(k) > 3} | {k.title() for k in CITIES}
    try:
        names |= {v[2] for v in json.loads((OUT / "countries.json").read_text("utf-8")).values()}
    except Exception:
        pass
    for n in sorted((n.replace(" (US)", "") for n in names), key=len, reverse=True):
        s = re.sub(r"(?<![\w-])" + re.escape(n.lower()) + r"(?![\w-])", n, s)
    s = re.sub(r"(?<![\w.])([a-z][a-z.]*\d*|\w*\d\w*)(?![\w])", lambda m: m.group(1).upper() if m.group(1).lower() in ACR or re.fullmatch(r"[a-z]\d+", m.group(1)) else m.group(1), s)
    return re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), s)


def parse(md, path):
    m = re.search(r"//The Wire//(\d{3,4})Z\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})//", md)
    if not m:
        return None
    d = datetime.date(int(m.group(4)), MONTHS.get(m.group(2), 1), int(m.group(3)))
    prio = (re.search(r"^//([A-Z ]+)//\s*$", md, re.M) or [None, ""])[1].strip()
    bluf = re.sub(r"\s+", " ", (re.search(r"//BLUF:\s*(.+?)//", md, re.S) or [None, ""])[1]).strip()
    body = md.split("//END REPORT//")[0]
    tear = re.search(r"-+BEGIN TEARLINE-+(.*?)-+END TEARLINE-+", body, re.S)
    inner, after = (tear.group(1), body[tear.end():]) if tear else (body, "")
    items, sec, G = [], "", gazetteer()
    for para in [p.strip() for p in re.split(r"\n\s*\n", inner) if p.strip()]:
        s = re.match(r"^-+\s*([^-].*?)\s*-+$", para)
        if s:
            sec = s.group(1).strip()
            continue
        if para.lower().startswith("analyst comment:"):
            if items:
                items[-1]["cmt"] = (items[-1].get("cmt", "") + "\n\n" + para.split(":", 1)[1].strip()).strip()
            continue
        h = HEAD.match(para)
        if h and not NOT_PLACE.match(h.group(1)):
            place, text = h.group(1).strip(), h.group(2).strip()
            it = {"place": place, "sec": sec, "text": re.sub(r"[ \t]+", " ", text)}
            loc = locate(place, G, home=bool(re.search(r"home|domestic|united states|america", sec, re.I)))
            if loc:
                it["lat"], it["lng"] = loc[0], loc[1]
                if loc[2]:
                    it["iso"] = loc[2]
            items.append(it)
        elif items:
            items[-1]["text"] += "\n\n" + para
    comment = "\n\n".join(p.split(":", 1)[1].strip() if p.lower().startswith("analyst comment:") else p
                          for p in [q.strip() for q in re.split(r"\n\s*\n", after) if q.strip()]
                          if not re.match(r"^(Analyst|Research|NomadNet|Disclaimer):", p))
    src = [{"l": a.strip(), "u": u.strip()} for a, u in re.findall(r"^([^\n:]{1,40}):\s*(https?://\S+)\s*$", md.split("//END REPORT//")[-1], re.M)][:30]
    return {"d": d.isoformat(), "z": m.group(1), "prio": prio, "bluf": bluf, "blufS": sentence_case(bluf), "title": f"The Wire · {d.strftime('%-d %B %Y')}", "url": pub_url(path),
            "items": items, "comment": comment[:4000], "src": src}


def main():
    cache = json.loads(get(f"{API}/cache/{SITE}"))
    wires = []
    for k in cache:
        m = re.search(r"The Wire - ([A-Za-z]+) (\d{1,2}), (\d{4})\.md$", k)
        if m and m.group(1) in MONTHS:
            wires.append((datetime.date(int(m.group(3)), MONTHS[m.group(1)], int(m.group(2))), k))
    wires.sort(reverse=True)
    f = OUT / "wire.js"
    try: had = {r["d"]: r for r in json.loads(f.read_text("utf-8")[len("window.GEO_WIRE="):].rstrip().rstrip(";"))["reports"]}
    except (OSError, ValueError, KeyError): had = {}
    reports = []
    for d, k in wires[:KEEP]:
        try:
            r = parse(access(k), k)
            if r:
                reports.append(r)
        except Exception as e:
            print("skip", k, e)
            if d.isoformat() in had: reports.append(had[d.isoformat()])   # one page that would not load: keep the copy from last time
    # a pin only when the paragraph itself names an exact place; its heading ("Middle East", "Cuba") is not one
    P = Places()
    for r in reports:
        for i in r["items"]:
            i["loc"] = P.exact([i["text"]], {i.get("iso")})
    lib = []
    for k in sorted(cache):
        if re.search(r"/(Library|GhostNet)/|Rapid Intelligence Products/.+\.pdf$|/Links/|Map SITREP Form/", k) and not re.search(r"\.(jpg|png)$", k, re.I):
            name = re.sub(r"\.(md|pdf)$", "", k.split("/")[-1]).replace("_", " ")
            folder = k.split("/")[-2]
            if "/Library/" in k and folder.startswith(name):
                name = folder.replace(name, name + " ·", 1) if folder != name else name
            if k.endswith(".md") and any(x.startswith(k[:-3].rsplit("/", 1)[0]) and x.endswith(".pdf") for x in cache):
                continue        # the PDF itself is listed
            lib.append({"t": name, "u": pub_url(k) if k.endswith(".md") else PUB + "/".join(urllib.parse.quote(s) for s in k.split("/")), "pdf": k.endswith(".pdf"),
                        "kind": "Field manual" if re.search(r"ATP|FM |TC ", name) else "Guide" if "GhostNet" in k else "Briefing" if "Rapid Intelligence" in k else "Tools" if "/Links/" in k else "Template"})
    out = {"source": "S2 Underground · The Wire", "home": PUB, "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "reports": reports, "library": lib}
    if f.exists():
        try:
            prev = json.loads(f.read_text("utf-8")[len("window.GEO_WIRE="):].rstrip().rstrip(";"))
            if prev.get("reports") == reports and prev.get("library") == lib:
                return print("no change")
        except Exception:
            pass
    f.write_text("window.GEO_WIRE=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    print(len(reports), "reports,", sum(len(r["items"]) for r in reports), "paragraphs,", sum(1 for r in reports for i in r["items"] if "lat" in i), "placed;", len(lib), "library items")
    for r in reports[:3]:
        print(r["d"], r["prio"], [(i["place"], "lat" in i) for i in r["items"]])


if __name__ == "__main__":
    main()
