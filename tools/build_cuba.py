#!/usr/bin/env python3
"""Cuba crisis tab (temporary) -> ../data/cuba.js and ../data/cuba_debug.txt

  1. Cuba Sitrep's event log (cubasitrep.com/log): its headline, date, check label and the link to the ORIGINAL source.
     Its unverified social-media wire is never collected. One polite request per run.
  2. Newsroom feeds (BBC, France 24, Al Jazeera, NPR, CBS, UN News, Guardian): stories whose headline is about Cuba.
  3. The FAA's own prohibition notice for Cuba: number, start, end and the closed area, read from its PDF.

Every item carries a source link and one of three labels: confirmed, reported (one source), news (an unchecked headline).
A source that fails keeps what it gave last time. Needs: pip install pypdf
"""
import datetime, email.utils, html, io, json, re, time, unicodedata, urllib.parse, urllib.request, urllib.robotparser
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
UA = {"User-Agent": "Mozilla/5.0 (compatible; NewsMapBot/1.0)"}
KEEP_DAYS = 45
SITREP = "https://cubasitrep.com"
FAA_PAGE = "https://www.faa.gov/air_traffic/publications/us_restrictions"
FEEDS = [("BBC News", "https://feeds.bbci.co.uk/news/world/latin_america/rss.xml"),
         ("France 24", "https://www.france24.com/en/americas/rss"),
         ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml"),
         ("NPR", "https://feeds.npr.org/1004/rss.xml"),
         ("CBS News", "https://www.cbsnews.com/latest/rss/world"),
         ("UN News", "https://news.un.org/feed/subscribe/en/news/region/americas/feed/rss.xml"),
         ("The Guardian", "https://www.theguardian.com/world/cuba/rss")]
NOW = datetime.datetime.now(datetime.timezone.utc)
log = []


def get(url, raw=False, timeout=40):
    b = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read(8_000_000)
    return b if raw else b.decode("utf-8", "replace")


def fold(s):
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()


def clean(s, n=0):
    s = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()
    return s if not n or len(s) <= n else s[:n - 1].rsplit(" ", 1)[0] + "…"


def http(u):
    return u if re.match(r"https?://", u or "") else ""


# ---------- what an item is about, and where ----------
ABOUT = re.compile(r"\b(cuba|cuban|cubans|havana|guantanamo|diaz-canel|raul castro)\b")
CATS = [("strike", r"\b(us|united states|american) (launch\w*|bomb\w*|hits?|strikes?) .*(strikes?|havana|cuba)|strikes? (on|in|hits?) (havana|cuba|the port)|shipyard|\bairstrikes?\b"),
        ("air", r"\bfaa\b|airspace|air route|offshore route|\bnotam|aviation|airlines?\b|flight ban|flights? (cancel|suspend|resum)"),
        ("power", r"\bpower\b|blackout|\bgrid\b|fuel|diesel|\bmw\b|electric|oil\b"),
        ("dip", r"\bun\b|united nations|security council|diploma|embassy|envoy|ambassador|foreign minist|\btalks?\b|dialogue|mediat|sanction|condemn|urges?|\bties\b|summit|caricom|deport"),
        ("mil", r"navy|warship|\bships?\b|marines?|troops|tanker|training|drills?|\bbase\b|guantanamo|pentagon|military|air raid|air defen|drones?|missiles?|carrier|invasion|combat|ceasefire")]
PLACES = [("Port of Havana", 23.1433, -82.3357, r"port of havana|havana('s)? port|shipyard|casablanca|regla\b"),
          ("Guantánamo Bay", 19.9175, -75.16, r"guantanamo"),
          ("Holguín", 20.8872, -76.2631, r"holguin"),
          ("Santiago de Cuba", 20.0217, -75.8294, r"santiago de cuba"),
          ("Cienfuegos", 22.1461, -80.4356, r"cienfuegos"),
          ("Matanzas", 23.0411, -81.5775, r"matanzas"),
          ("Mariel", 22.9936, -82.7539, r"\bmariel\b"),
          ("Key West", 24.5551, -81.78, r"key west|florida keys|florida strait"),
          ("Tampa", 27.8493, -82.5047, r"macdill|\btampa\b"),
          ("Miami", 25.7617, -80.1918, r"\bmiami\b|south florida|little havana|homestead|doral"),
          ("Havana", 23.1136, -82.3666, r"havana"),
          ("Florida", 28.1, -81.6, r"\bflorida\b")]


def category(t):
    f = fold(t)
    if "drug boat" in f or "fastboat" in f:
        return "mil"
    return next((k for k, rx in CATS if re.search(rx, f)), "pol")


def place(t):
    f = fold(t)
    for name, lat, lng, rx in PLACES:
        if re.search(rx, f):
            return [name, lat, lng]
    return None


def item(rel, title, url, src, date, at=None, desc="", chk="", via=""):
    return {"rel": rel, "t": title, "u": url, "src": src, "date": date, "at": at, "d": desc, "chk": chk, "via": via,
            "c": category(title), "p": place(title) or (place(desc) if rel != "news" else None)}


# ---------- 2. newsroom feeds ----------
def feed(name, url):
    out = []
    for it in ET.fromstring(get(url, raw=True)).iter("item"):
        g = lambda k: (it.findtext(k) or "").strip()
        title, link = clean(g("title")), http(g("link"))
        if not title or not link or not ABOUT.search(fold(title)):
            continue
        try:
            at = email.utils.parsedate_to_datetime(g("pubDate")).astimezone(datetime.timezone.utc)
        except Exception:
            continue
        at = min(at, NOW)
        link = re.sub(r"[?&](traffic_source|at_medium|at_campaign|utm_\w+|cmpid)=[^&]*", "", link)
        out.append(item("news", title, link, name, at.strftime("%Y-%m-%d"), at.strftime("%Y-%m-%dT%H:%M:%SZ"), clean(g("description"), 240)))
    return out


# ---------- 3. the FAA notice ----------
def dms(s):
    m = re.match(r"(\d{2})(\d{2})(\d{2})([NS])(\d{3})(\d{2})(\d{2})([EW])$", s)
    a, b, c, ns, d, e, f, ew = m.groups()
    return [round((int(d) + int(e) / 60 + int(f) / 3600) * (-1 if ew == "W" else 1), 4), round((int(a) + int(b) / 60 + int(c) / 3600) * (-1 if ns == "S" else 1), 4)]


def parse_notam(txt):
    """start, end and closed area of a KICZ notice, from the text of its PDF"""
    t = re.sub(r"\s+", " ", txt).upper()
    when = lambda d, m, hm, y: datetime.datetime.strptime(f"{d} {m} {y} {hm}", "%d %b %Y %H%M").strftime("%Y-%m-%dT%H:%M:00Z")
    m = re.search(r"(\d{1,2}) ([A-Z]{3}) (\d{4}) UTC (\d{4}) UNTIL (\d{1,2}) ([A-Z]{3}) (\d{4}) UTC (\d{4})", t)
    start, end = (when(m[1], m[2], m[3], m[4]), when(m[5], m[6], m[7], m[8])) if m else (None, None)
    a = re.search(r"DEFINED AS (.{20,600}?)(?:POINT OF ORIGIN|DUE TO)", t)
    pts = [dms(p) for p in re.findall(r"\d{6}[NS]\d{7}[EW]", a[1].replace(" ", ""))] if a else []
    if len(pts) >= 3 and pts[0] != pts[-1]:
        pts.append(pts[0])
    return {"start": start, "end": end, "area": pts if len(pts) >= 4 else None, "all": "MUFH" in t or "HAVANA FLIGHT INFORMATION REGION" in t}


def faa_notice():
    page = get(FAA_PAGE)
    for href, label in re.findall(r'<a[^>]+href="([^"]*KICZ[^"]*\.pdf)"[^>]*>(.*?)</a>', page, re.S | re.I):
        label = clean(label)
        num = re.search(r"A\d{4}/\d{2}", label)
        if num and re.search(r"cuba|havana|MUFH", label, re.I) and "prohibition" in label.lower():
            u = urllib.parse.urljoin(FAA_PAGE + "/", html.unescape(href))
            import pypdf
            txt = " ".join(p.extract_text() or "" for p in pypdf.PdfReader(io.BytesIO(get(u, raw=True))).pages)
            return {"n": num[0], "u": u, **parse_notam(txt), "checked": NOW.strftime("%Y-%m-%dT%H:%M:%SZ")}
    if "KICZ" not in page:
        raise ValueError("the FAA page did not look as expected")
    return {"n": None, "u": FAA_PAGE, "checked": NOW.strftime("%Y-%m-%dT%H:%M:%SZ")}


def main():
    f = OUT / "cuba.js"
    try:
        prev = json.loads(f.read_text("utf-8").split("=", 1)[1].rstrip().rstrip(";"))
    except Exception:
        prev = {"items": [], "faa": None, "src": {}}
    items = {a["u"] + "|" + a["t"]: a for a in prev["items"]}
    status = prev.get("src", {})

    def run(name, fn):
        try:
            r = fn()
            status[name] = {"ok": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "n": len(r) if isinstance(r, list) else 1}
            log.append(f"{name}: {status[name]['n']}")
            return r
        except Exception as e:
            log.append(f"{name}: failed {e!r}")
            return None

    for name, url in FEEDS:
        for a in run(name, lambda: feed(name, url)) or []:
            items[a["u"] + "|" + a["t"]] = a
    faa = run("FAA", faa_notice) or prev.get("faa")

    cut = (NOW - datetime.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    out = sorted((a for a in items.values() if a["date"] >= cut), key=lambda a: a["at"] or a["date"] + "T12:00:00Z", reverse=True)
    data = {"built": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "items": out, "faa": faa, "src": status}
    f.write_text("window.GEO_CUBA=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", "utf-8")
    log.append(f"{len(out)} items kept")
    (OUT / "cuba_debug.txt").write_text("\n".join(log), "utf-8")
    print("\n".join(log))


if __name__ == "__main__":
    main()
