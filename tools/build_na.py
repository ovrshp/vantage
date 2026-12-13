"""North America collector (every 15 minutes).

  - US presidential documents (executive orders, proclamations, memoranda): Federal Register API
  - White House presidential actions: whitehouse.gov RSS
  - Prime Minister of Canada news (statements, releases; itineraries dropped): pm.gc.ca RSS
  - US–Canada border wait times: US Customs and Border Protection
  - Earthquakes M2.5+ in North America, last 7 days: USGS
  - Markets: S&P 500, Nasdaq, Dow, TSX, WTI oil, gold, USD/CAD (Yahoo Finance chart API, Stooq fallback)
Writes data/na.js and data/na_debug.txt. Each part keeps its previous value if a source fails.
"""
import json, re, time, html, datetime, urllib.request, email.utils, os
import xml.etree.ElementTree as ET

LOG = []
UA = {"User-Agent": "Mozilla/5.0 (compatible; VantageBot/1.0; +https://github.com/ovrshp/vantage)"}
def fetch(url, tries=3, raw=False):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                b = r.read().decode("utf-8", "replace")
                return b if raw else json.loads(b)
        except Exception as e:
            LOG.append(f"retry {i + 1} {url[:90]}: {e}"); time.sleep(3 * (i + 1))
    return None

prev = {}
if os.path.exists("data/na.js"):
    try: prev = json.loads(open("data/na.js").read().split("=", 1)[1].rstrip().rstrip(";"))
    except Exception: prev = {}
out = {}
def keep(k, val, minimum=1):
    if val is not None and len(val) >= minimum: out[k] = val
    else: out[k] = prev.get(k, []); LOG.append(f"{k}: kept previous ({len(out[k])})")

def iso(dt): return dt.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
def rss(url, n=30):
    t = fetch(url, raw=True)
    if not t: return None
    try: root = ET.fromstring(t.encode("utf-8"))
    except Exception as e: LOG.append(f"rss parse {url}: {e}"); return None
    items = []
    for it in root.iter("item"):
        g = lambda k: (it.findtext(k) or "").strip()
        try: when = iso(email.utils.parsedate_to_datetime(g("pubDate")))
        except Exception: when = None
        desc = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", g("description")))).strip()
        items.append({"t": html.unescape(g("title")), "u": g("link"), "at": when, "d": desc[:280]})
    return items[:n]

# --- US presidential documents ---
fr = fetch("https://www.federalregister.gov/api/v1/documents.json?per_page=40&order=newest&conditions[type][]=PRESDOCU"
           "&fields[]=title&fields[]=signing_date&fields[]=publication_date&fields[]=html_url&fields[]=subtype&fields[]=executive_order_number&fields[]=abstract")
keep("us_docs", [{"t": d["title"], "u": d["html_url"], "at": (d.get("signing_date") or d.get("publication_date")) + "T12:00:00Z",
                  "kind": d.get("subtype") or "Presidential document", "eo": d.get("executive_order_number"), "d": (d.get("abstract") or "")[:280]}
                 for d in (fr or {}).get("results", [])] if fr else None)
# --- White House ---
wh = rss("https://www.whitehouse.gov/presidential-actions/feed/")
keep("us_wh", wh)
# --- Prime Minister of Canada ---
pm = rss("https://www.pm.gc.ca/en/news.rss", 60)
keep("ca_pm", [i for i in pm if "/media-advisories/" not in i["u"]][:30] if pm else None)

# --- Border wait times (US side, northbound into the US) ---
BORDER = {"070801": (44.347, -75.982), "300401": (49.002, -122.735), "300402": (49.002, -122.757), "300403": (49.002, -123.068), "090104": (43.153, -79.044),
          "090101": (42.907, -78.905), "090102": (43.090, -79.068), "090103": (43.108, -79.058), "011501": (45.189, -67.282), "011503": (45.172, -67.258),
          "011502": (45.163, -67.300), "071201": (45.009, -73.453), "020901": (45.005, -72.088), "380001": (42.312, -83.074), "380102": (42.287, -83.096),
          "380002": (42.328, -83.040), "021201": (45.015, -73.085), "010601": (46.143, -67.787), "360401": (48.606, -93.401), "010401": (45.805, -70.396),
          "302301": (49.002, -122.485), "L01901": (47.361, -68.330), "070401": (44.990, -74.740), "021101": (45.009, -71.793), "070101": (44.733, -75.457),
          "340101": (49.000, -97.238), "380201": (42.999, -82.424), "380301": (46.507, -84.358), "300901": (49.002, -122.265), "331001": (48.998, -111.959)}
bw = fetch("https://bwt.cbp.gov/api/bwtnew")
def mins(x):
    try: return int(x)
    except Exception: return None
ports = []
for p in bw or []:
    if p.get("border") != "Canadian Border" or p.get("port_number") not in BORDER: continue
    pv, cv = p.get("passenger_vehicle_lanes", {}), p.get("commercial_vehicle_lanes", {})
    ports.append({"id": p["port_number"], "n": p["port_name"] + (" · " + p["crossing_name"].strip() if p.get("crossing_name", "").strip() else ""),
                  "lat": BORDER[p["port_number"]][0], "lng": BORDER[p["port_number"]][1], "status": p.get("port_status"),
                  "car": mins(pv.get("standard_lanes", {}).get("delay_minutes")), "carSt": pv.get("standard_lanes", {}).get("operational_status"),
                  "nexus": mins(pv.get("NEXUS_SENTRI_lanes", {}).get("delay_minutes")), "truck": mins(cv.get("standard_lanes", {}).get("delay_minutes")),
                  "upd": pv.get("standard_lanes", {}).get("update_time") or cv.get("standard_lanes", {}).get("update_time"), "hours": p.get("hours")})
keep("border", ports if bw else None, 5)
out["border_at"] = iso(datetime.datetime.now(datetime.timezone.utc)) if bw else prev.get("border_at")

# --- Earthquakes (North America incl. Caribbean & Alaska), M2.5+, past 7 days ---
q = fetch("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson")
quakes = []
for f in (q or {}).get("features", []):
    lng, lat, dep = f["geometry"]["coordinates"]
    if 12 <= lat <= 75 and (-180 <= lng <= -50):
        pr = f["properties"]
        quakes.append({"id": f["id"], "m": pr.get("mag"), "p": pr.get("place"), "lat": round(lat, 3), "lng": round(lng, 3), "dep": round(dep or 0, 1),
                       "at": iso(datetime.datetime.fromtimestamp(pr["time"] / 1000, datetime.timezone.utc)), "u": pr.get("url"), "tsu": pr.get("tsunami"), "alert": pr.get("alert")})
keep("quakes", sorted(quakes, key=lambda x: x["at"], reverse=True) if q else None, 0)

# --- Markets ---
MK = [("^GSPC", "S&P 500", "^spx"), ("^IXIC", "Nasdaq", "^ndq"), ("^DJI", "Dow", "^dji"), ("^GSPTSE", "TSX", "^tsx"),
      ("CL=F", "WTI oil", "cl.f"), ("GC=F", "Gold", "gc.f"), ("CAD=X", "USD/CAD", "usdcad")]
mk = []
for sym, name, stq in MK:
    j = fetch(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.request.quote(sym)}?range=1mo&interval=1d", tries=2)
    try:
        r = j["chart"]["result"][0]; m = r["meta"]
        closes = [round(c, 4) for c in r["indicators"]["quote"][0]["close"] if c is not None]
        price, prevc = m["regularMarketPrice"], m.get("chartPreviousClose")
        # previous close = the last daily close that differs from today's price (handles weekends and repeated rows)
        prior = [c for c in closes if abs(c - price) > max(1e-6, abs(price) * 1e-5)]
        if prior: prevc = prior[-1]
        mk.append({"s": sym, "n": name, "v": round(price, 4), "chg": round(100 * (price - prevc) / prevc, 2) if prevc else None,
                   "at": iso(datetime.datetime.fromtimestamp(m["regularMarketTime"], datetime.timezone.utc)), "spark": closes[-22:], "src": "Yahoo Finance"})
        continue
    except Exception as e:
        LOG.append(f"yahoo {sym}: {e}")
    t = fetch(f"https://stooq.com/q/l/?s={stq}&f=sd2t2ohlc&h&e=csv", tries=2, raw=True)
    try:
        row = t.strip().splitlines()[1].split(",")
        o, c = float(row[3]), float(row[6])
        mk.append({"s": sym, "n": name, "v": c, "chg": round(100 * (c - o) / o, 2), "at": f"{row[1]}T{row[2]}Z", "spark": [], "src": "Stooq (change vs open)"})
    except Exception as e:
        LOG.append(f"stooq {stq}: {e}")
keep("markets", mk, 3)

out["built"] = iso(datetime.datetime.now(datetime.timezone.utc))
for k in ("us_docs", "us_wh", "ca_pm", "border", "quakes", "markets"): LOG.append(f"{k}: {len(out.get(k, []))}")
open("data/na.js", "w").write("window.GEO_NA=" + json.dumps(out, separators=(",", ":"), ensure_ascii=False) + ";\n")
open("data/na_debug.txt", "w").write(out["built"] + "\n" + "\n".join(LOG) + "\n")
print("\n".join(LOG))
