#!/usr/bin/env python3
"""
Geopolitics headlines from Disclose.tv, placed on the countries they mention.
Keeps headline, date, short summary and link only — readers open the full article on Disclose.tv.

Writes ../data/news.js (window.GEO_NEWS) and ../data/news_debug.txt
Needs: pip install geonamescache
"""
import re, json, html, datetime, urllib.request, urllib.robotparser
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
BASE = "https://www.disclose.tv"
SECTIONS = ["/war/", "/europe/", "/military-secrets/"]
FEEDS = ["/feed/", "/rss/", "/feed.xml", "/rss.xml"]
UA = {"User-Agent": "Mozilla/5.0 (compatible; VantageNewsBot/1.0; +https://ovrshp.github.io/vantage/)"}
KEEP_DAYS = 21
log = []


def get(url, timeout=40):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read().decode("utf-8", "ignore")


def meta(page, prop):
    m = re.search(r'<meta[^>]+(?:property|name)=["\']%s["\'][^>]+content=["\']([^"\']*)' % re.escape(prop), page, re.I) \
        or re.search(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']%s["\']' % re.escape(prop), page, re.I)
    return html.unescape(m.group(1)).strip() if m else ""


# ---------- gazetteer ----------
DEMONYMS = {
    "russian": "RU", "kremlin": "RU", "moscow": "RU", "ukrainian": "UA", "kyiv": "UA", "israeli": "IL", "idf": "IL", "palestinian": "PS", "gaza": "PS",
    "hamas": "PS", "iranian": "IR", "tehran": "IR", "chinese": "CN", "beijing": "CN", "taiwanese": "TW", "american": "US", "pentagon": "US",
    "white house": "US", "washington": "US", "british": "GB", "uk": "GB", "london": "GB", "french": "FR", "german": "DE", "berlin": "DE",
    "polish": "PL", "turkish": "TR", "syrian": "SY", "lebanese": "LB", "hezbollah": "LB", "yemeni": "YE", "houthi": "YE", "houthis": "YE",
    "saudi": "SA", "emirati": "AE", "qatari": "QA", "iraqi": "IQ", "afghan": "AF", "pakistani": "PK", "indian": "IN", "japanese": "JP",
    "korean": "KR", "north korean": "KP", "pyongyang": "KP", "cuban": "CU", "venezuelan": "VE", "mexican": "MX", "canadian": "CA",
    "brazilian": "BR", "argentine": "AR", "colombian": "CO", "egyptian": "EG", "libyan": "LY", "sudanese": "SD", "ethiopian": "ET",
    "somali": "SO", "nigerian": "NG", "south african": "ZA", "serbian": "RS", "hungarian": "HU", "romanian": "RO", "moldovan": "MD",
    "georgian": "GE", "armenian": "AM", "azerbaijani": "AZ", "belarusian": "BY", "lithuanian": "LT", "latvian": "LV", "estonian": "EE",
    "finnish": "FI", "swedish": "SE", "norwegian": "NO", "danish": "DK", "greenland": "GL", "dutch": "NL", "belgian": "BE", "italian": "IT",
    "spanish": "ES", "greek": "GR", "deutsche": "DE", "bundeswehr": "DE", "nato": None, "eu": None,
}
US_STATES = "alabama alaska arizona arkansas california colorado connecticut delaware florida hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia wisconsin wyoming".split()


def build_gazetteer():
    import geonamescache
    gc = geonamescache.GeonamesCache()
    countries = gc.get_countries()
    cities = gc.get_cities()
    by_name = {}
    for c in cities.values():
        by_name.setdefault(c["name"].lower(), []).append(c)
    pos = {}
    for iso, c in countries.items():
        cap = c.get("capital", "")
        cands = [x for x in by_name.get(cap.lower(), []) if x["countrycode"] == iso]
        if cands:
            pos[iso] = (float(cands[0]["latitude"]), float(cands[0]["longitude"]), c["name"])
    names = {c["name"].lower(): iso for iso, c in countries.items() if iso in pos}
    names.update({"united states": "US", "usa": "US", "u.s.": "US", "russia": "RU", "south korea": "KR", "north korea": "KP", "iran": "IR",
                  "syria": "SY", "taiwan": "TW", "vietnam": "VN", "laos": "LA", "czechia": "CZ", "czech republic": "CZ", "britain": "GB",
                  "england": "GB", "united kingdom": "GB", "palestine": "PS", "congo": "CD", "ivory coast": "CI", "bolivia": "BO", "moldova": "MD",
                  "venezuela": "VE", "tanzania": "TZ", "turkey": "TR", "türkiye": "TR"})
    for k, v in DEMONYMS.items():
        if v: names.setdefault(k, v)
    for st in US_STATES + ["new york", "new jersey", "new mexico", "north carolina", "south carolina", "north dakota", "south dakota", "west virginia", "rhode island", "new hampshire"]:
        names.setdefault(st, "US")
    # cities: exact names (and common English spellings) -> best candidate per name
    STOP = {"nice", "mobile", "reading", "split", "bath", "most", "male", "sale", "best", "deal", "ede", "eagle", "march", "about", "union", "victoria",
            "florida", "georgia", "jordan", "chad", "trump", "media", "hope", "independence", "liberty", "president", "university", "university park",
            "progreso", "colon", "concordia", "providence", "phoenix", "gary", "lincoln", "douglas", "orange", "marion", "salem", "aurora", "crawley"}
    cnames = {c["name"].lower() for c in countries.values()} | {"united states", "russia", "britain", "england", "turkey", "palestine", "syria", "iran", "taiwan"}
    city = {}
    for c in cities.values():
        pop = int(c.get("population", 0))
        for nm in {c["name"]} | {a for a in c.get("alternatenames", []) if a.isascii() and " " not in a.strip() and a[:1].isupper() and len(a) > 4}:
            k = nm.lower()
            if len(k) < 4 or k in STOP or k in cnames: continue
            prev = city.get(k)
            if not prev or pop > int(prev.get("population", 0)):
                city[k] = c
    states = {}
    for st in gc.get_us_states().values():
        cands = [c for c in cities.values() if c["countrycode"] == "US" and c["admin1code"] == st["code"]]
        if cands:
            top = max(cands, key=lambda c: int(c["population"]))
            states[st["name"].lower()] = (float(top["latitude"]), float(top["longitude"]), st["name"])
    states.pop("washington", None)  # in news, "Washington" means the US capital, not the state
    return names, pos, city, states


def locate(text, names, pos, city, states, body=""):
    """Countries mentioned, plus the most specific city/region the story names (from headline, summary, then opening paragraphs)."""
    t = " " + re.sub(r"[^\w\s.'-]", " ", text.lower()) + " "
    hits = []
    mu = re.search(r"(?<![\w.])(US|U\.S\.|USA)(?![\w])", text)
    if mu and "US" in pos:
        lat, lng, cname = pos["US"]; hits.append({"iso": "US", "name": cname, "lat": lat, "lng": lng, "_i": mu.start(), "lvl": "country"})
    for name, iso in sorted(names.items(), key=lambda kv: -len(kv[0])):
        m = re.search(r"(?<![\w-])%s(?![\w-])" % re.escape(name), t)
        if iso in pos and m and iso not in [h["iso"] for h in hits]:
            lat, lng, cname = pos[iso]; hits.append({"iso": iso, "name": cname, "lat": lat, "lng": lng, "_i": m.start(), "lvl": "country"})
    hits.sort(key=lambda h: h["_i"])
    isos = {h["iso"] for h in hits}
    # specific places: capitalised words in the original text that are known cities / US states
    specific = []
    for src_i, src in enumerate([text, body[:2500]]):
        if src_i == 1 and specific:
            break  # the headline/summary already named a place
        for m in re.finditer(r"\b([A-Z][a-zà-ÿ'’-]+(?:[ -][A-Z][a-zà-ÿ'’-]+){0,2})\b", src):
            k = m.group(1).lower()
            before = src[max(0, m.start() - 14):m.start()]
            prep = re.search(r"\b(in|near|outside|over|around|across|into|toward|towards)\s+(the\s+)?$", before.lower())
            if re.search(r"[A-Z][a-z]+\s+$", before) and not prep:
                continue  # "Marco Rubio", "Andy Burnham": part of a person's name
            if src_i == 1 and not prep:
                continue  # in the body, only "in/near X" style mentions count
            if k in states and (not isos or "US" in isos):
                lat, lng, nm = states[k]; specific.append({"iso": "US", "name": nm, "lat": lat, "lng": lng, "lvl": "region", "_s": (src_i, m.start())}); continue
            c = city.get(k)
            if not c: continue
            pop = int(c.get("population", 0))
            if pop >= 100_000 or (c["countrycode"] in isos and pop >= 20_000):
                specific.append({"iso": c["countrycode"], "name": c["name"], "lat": float(c["latitude"]), "lng": float(c["longitude"]), "lvl": "city", "_s": (src_i, m.start())})
    specific = specific[:2]
    out, seen = [], set()
    for p in sorted(specific, key=lambda p: p["_s"]):
        if p["name"] not in seen:
            seen.add(p["name"]); out.append(p)
    # keep countries that have no specific place of their own
    for h in hits:
        if not any(p["iso"] == h["iso"] for p in out):
            out.append(h)
    for p in out:
        p.pop("_i", None); p.pop("_s", None)
        p["k"] = p["iso"] + ":" + p["name"]
    return out[:4]


def body_text(page):
    paras = re.findall(r"<p[^>]*>(.*?)</p>", page, re.S | re.I)
    txt = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", p)) for p in paras)
    return re.sub(r"\s+", " ", txt).strip()


# ---------- collection ----------
def article_links():
    rp = urllib.robotparser.RobotFileParser(BASE + "/robots.txt")
    try: rp.read()
    except Exception: pass
    links = []
    for f in FEEDS:
        try:
            x = get(BASE + f)
            if "<rss" in x or "<feed" in x:
                links += re.findall(r"<link>(https://www\.disclose\.tv/id/[^<]+)</link>", x)
                log.append(f"feed {f}: {len(links)} links")
                break
        except Exception as e:
            log.append(f"feed {f}: {e!r}")
    for s in SECTIONS:
        if not rp.can_fetch(UA["User-Agent"], BASE + s):
            log.append(f"robots.txt disallows {s}"); continue
        try:
            page = get(BASE + s)
            found = re.findall(r'href="(?:https://www\.disclose\.tv)?(/id/[a-z0-9]+/?)"', page)
            links += [BASE + u.rstrip("/") + "/" for u in found]
            log.append(f"section {s}: {len(found)} links")
        except Exception as e:
            log.append(f"section {s}: {e!r}")
    seen, out = set(), []
    for u in links:
        u = u.rstrip("/") + "/"
        if u not in seen and rp.can_fetch(UA["User-Agent"], u):
            seen.add(u); out.append(u)
    return out[:80]


def main():
    OUT.mkdir(exist_ok=True)
    old = {}
    f = OUT / "news.js"
    if f.exists():
        try:
            for a in json.loads(f.read_text("utf-8")[len("window.GEO_NEWS="):].rstrip().rstrip(";"))["items"]:
                old[a["url"]] = a
        except Exception:
            pass
    names, pos, city, states = build_gazetteer()
    links = article_links()
    links += [u for u, a in old.items() if a.get("v") != 4 and u not in links]
    new = 0
    for u in links:
        if u in old and old[u].get("v") == 4:
            continue
        try:
            page = get(u)
        except Exception as e:
            log.append(f"{u}: {e!r}"); continue
        title = meta(page, "og:title") or html.unescape((re.search(r"<title>([^<]+)", page) or [None, ""])[1]).strip()
        title = re.sub(r"\s*[|–-]\s*Disclose\.tv\s*$", "", title)
        desc = meta(page, "og:description") or meta(page, "description")
        if len(desc) > 240: desc = desc[:237].rsplit(" ", 1)[0] + "…"
        when = meta(page, "article:published_time") or meta(page, "og:updated_time")
        m = re.search(r'"datePublished"\s*:\s*"([^"]+)"', page)
        if not when and m: when = m.group(1)
        img = meta(page, "og:image")
        places = locate(title + " " + desc, names, pos, city, states, body_text(page))
        old[u] = {"url": u, "t": title, "d": desc, "at": when, "img": img, "places": places,
                  "seen": (old.get(u) or {}).get("seen") or datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "v": 4}
        new += 1
    cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    items = sorted((a for a in old.values() if (a.get("at") or a["seen"])[:10] >= cutoff), key=lambda a: a.get("at") or a["seen"], reverse=True)
    if new:
        f.write_text("window.GEO_NEWS=" + json.dumps({"source": "Disclose.tv", "home": BASE, "items": items}, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    log.append(f"{new} new articles, {len(items)} kept, {sum(1 for a in items if a['places'])} placed on the map")
    (OUT / "news_debug.txt").write_text("\n".join(log), "utf-8")


if __name__ == "__main__":
    main()
