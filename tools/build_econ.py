"""Economy collector: the basic health of every country's economy, with the source of each figure.

Sources (all official, all free, no keys):
  - IMF World Economic Outlook, through the IMF DataMapper API: real GDP growth, government budget
    balance and gross debt (% of GDP), inflation, unemployment, GDP in US dollars and per person.
    Updated in April and October; years from the current one onwards are IMF projections.
  - World Bank World Development Indicators: only to fill a series the IMF does not publish for a
    country (for example where the IMF has suspended its forecasts).
  - US Treasury Fiscal Data: the Monthly Treasury Statement (federal deficit month by month and by
    fiscal year) and Debt to the Penny (total public debt outstanding).
Writes data/econ.js. A log of what each request returned goes to data/econ_debug.txt.
"""
import json, time, datetime, urllib.request, urllib.parse
import pycountry

LOG = []
NOW = datetime.datetime.now(datetime.timezone.utc)
Y0, Y1 = 2000, NOW.year + 2           # years kept: enough history for a chart, plus two years of projections
# growth and the budget balance keep everything the IMF has (its WEO history starts in 1980), so the
# country panel can chart the full trend; the other series stay from 2000 to keep the file small
HIST = {"gdp": 1980, "bal": 1980}

def get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "NorthStar economy collector (github.com/ovrshp/vantage)", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            LOG.append(f"retry {i + 1} {url[:140]}: {e}")
            time.sleep(5 * (i + 1))
    return None

SPECIAL = {"UVK": "XK", "XKX": "XK", "WBG": "PS", "PSE": "PS", "TWN": "TW", "HKG": "HK", "MAC": "MO"}
def iso2(a3):
    if a3 in SPECIAL: return SPECIAL[a3]
    c = pycountry.countries.get(alpha_3=a3)
    return c.alpha_2 if c else None

# key: (IMF indicator, World Bank fallback indicator, decimals)
IND = {
    "gdp":   ("NGDP_RPCH", "NY.GDP.MKTP.KD.ZG", 1),    # real GDP growth, % a year
    "bal":   ("GGXCNL_NGDP", "GC.NLD.TOTL.GD.ZS", 1),  # government net lending (+) / borrowing (-), % of GDP
    "debt":  ("GGXWDG_NGDP", "GC.DOD.TOTL.GD.ZS", 1),  # government gross debt, % of GDP
    "cpi":   ("PCPIPCH", "FP.CPI.TOTL.ZG", 1),         # inflation, average consumer prices, % a year
    "unemp": ("LUR", "SL.UEM.TOTL.ZS", 1),             # unemployment, % of labour force
    "usd":   ("NGDPD", None, 1),                       # GDP, billions of US dollars at current prices
    "pc":    ("NGDPDPC", None, 0),                     # GDP per person, US dollars at current prices
}
C = {}   # iso2 -> {"s": {key: {year: value}}, "src": {key: "imf"|"wb"}}
A3 = {}  # iso2 -> the IMF's three-letter code, for links to its country pages
def put(c, key, y, v, src, dec):
    if v is None or not (HIST.get(key, Y0) <= y <= Y1): return
    d = C.setdefault(c, {"s": {}, "src": {}})
    d["s"].setdefault(key, {})[y] = round(float(v), dec)
    d["src"][key] = src

# ---------- IMF World Economic Outlook ----------
edition = None
meta = get("https://www.imf.org/external/datamapper/api/v1/indicators")
if meta and "indicators" in meta:
    src = (meta["indicators"].get("NGDP_RPCH") or {}).get("source") or ""
    if "World Economic Outlook" in src: edition = src.split("(")[-1].rstrip(")").strip() if "(" in src else None
LOG.append(f"IMF indicators: edition {edition!r}")
names = {}
cj = get("https://www.imf.org/external/datamapper/api/v1/countries")
if cj and "countries" in cj:
    for a3, o in cj["countries"].items():
        c = iso2(a3)
        if c and o.get("label"): names[c] = o["label"]
for key, (imf, _, dec) in IND.items():
    j = get(f"https://www.imf.org/external/datamapper/api/v1/{imf}")
    vals = ((j or {}).get("values") or {}).get(imf) or {}
    n = 0
    for a3, series in vals.items():
        c = iso2(a3)
        if not c: continue
        A3.setdefault(c, a3)
        for y, v in series.items():
            if y.isdigit(): put(c, key, int(y), v, "imf", dec); n += 1
    LOG.append(f"IMF {imf}: {len(vals)} areas, {n} values")

# ---------- World Bank: fill only what the IMF leaves empty ----------
for key, (_, wb, dec) in IND.items():
    if not wb: continue
    j = get(f"https://api.worldbank.org/v2/country/all/indicator/{wb}?format=json&date={HIST.get(key, Y0)}:{NOW.year}&per_page=20000")
    rows = j[1] if j and len(j) > 1 and j[1] else []
    fresh = {}
    for x in rows:
        c = iso2(x.get("countryiso3code") or "")
        if c and x.get("value") is not None: fresh.setdefault(c, {})[int(x["date"])] = x["value"]
    n = 0
    for c, s in fresh.items():
        have = C.get(c, {}).get("s", {}).get(key) or {}
        # the IMF series is missing, or stops more than two years ago (forecasts suspended)
        if have and max(have) >= NOW.year - 2: continue
        if have: C[c]["s"].pop(key, None)
        for y, v in s.items(): put(c, key, y, v, "wb", dec); n += 1
    LOG.append(f"World Bank {wb}: {len(rows)} rows, {n} values used as fallback")

# ---------- US Treasury ----------
FD = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service"
us = {}
last = get(f"{FD}/v1/accounting/mts/mts_table_1?sort=-record_date&page[size]=1&fields=record_date")
if last and last.get("data"):
    rd = last["data"][0]["record_date"]
    j = get(f"{FD}/v1/accounting/mts/mts_table_1?filter=record_date:eq:{rd}&fields=classification_desc,current_month_gross_rcpt_amt,current_month_gross_outly_amt,current_month_dfct_sur_amt,record_type_cd,src_line_nbr&page[size]=200")
    rows = sorted((j or {}).get("data") or [], key=lambda r: int(r["src_line_nbr"]))
    fy, months, ytd = None, [], {}
    num = lambda v: None if v in (None, "null", "") else round(float(v) / 1e9, 1)   # billions of dollars
    for r in rows:
        d = r["classification_desc"]
        if d.startswith("FY "): fy = int(d[3:]); continue
        if r["record_type_cd"] == "MTH" and fy:
            mi = datetime.datetime.strptime(d, "%B").month
            cy = fy - 1 if mi >= 10 else fy                  # the US fiscal year starts on 1 October
            # Treasury reports a deficit as a positive number: flip it so a deficit is negative, as in the IMF data
            dv = num(r["current_month_dfct_sur_amt"])
            months.append({"m": f"{cy}-{mi:02d}", "fy": fy, "bal": -dv if dv is not None else None,
                           "rec": num(r["current_month_gross_rcpt_amt"]), "out": num(r["current_month_gross_outly_amt"])})
        elif d == "Year-to-Date" and fy:
            dv = num(r["current_month_dfct_sur_amt"])
            ytd[fy] = {"bal": -dv if dv is not None else None, "rec": num(r["current_month_gross_rcpt_amt"]), "out": num(r["current_month_gross_outly_amt"])}
    us["mts"] = {"asOf": rd, "months": months, "ytd": ytd}
    LOG.append(f"Treasury MTS {rd}: {len(months)} months, fiscal years {sorted(ytd)}")
# full fiscal years from each September statement
j = get(f"{FD}/v1/accounting/mts/mts_table_1?filter=record_calendar_month:eq:09,classification_desc:eq:Year-to-Date&fields=record_date,record_fiscal_year,current_month_gross_rcpt_amt,current_month_gross_outly_amt,current_month_dfct_sur_amt,src_line_nbr&sort=-record_date&page[size]=200")
fys = {}
for r in (j or {}).get("data") or []:
    y = int(r["record_fiscal_year"])
    if y in fys and int(r["src_line_nbr"]) < fys[y][0]: continue      # the last Year-to-Date row of a September report is the full year
    try:
        fys[y] = (int(r["src_line_nbr"]), {"bal": -round(float(r["current_month_dfct_sur_amt"]) / 1e9, 1), "rec": round(float(r["current_month_gross_rcpt_amt"]) / 1e9, 1), "out": round(float(r["current_month_gross_outly_amt"]) / 1e9, 1)})
    except (TypeError, ValueError): pass
us["fy"] = {y: v for y, (_, v) in sorted(fys.items()) if y >= 2005}
LOG.append(f"Treasury fiscal years: {sorted(us['fy'])}")
j = get(f"{FD}/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=1")
if j and j.get("data"):
    r = j["data"][0]
    d0 = datetime.date.fromisoformat(r["record_date"])
    k = get(f"{FD}/v2/accounting/od/debt_to_penny?filter=record_date:lte:{(d0 - datetime.timedelta(days=365)).isoformat()}&sort=-record_date&page[size]=1")
    prev = k["data"][0] if k and k.get("data") else None
    us["debt"] = {"asOf": r["record_date"], "total": round(float(r["tot_pub_debt_out_amt"]) / 1e12, 3), "public": round(float(r["debt_held_public_amt"]) / 1e12, 3),
                  "yearAgo": round(float(prev["tot_pub_debt_out_amt"]) / 1e12, 3) if prev else None, "yearAgoAsOf": prev["record_date"] if prev else None}
    LOG.append(f"Debt to the Penny {r['record_date']}: {us['debt']['total']} trillion")

# ---------- write ----------
def pack(s):
    """{year: v} -> [first year, v, v, ...] with null for gaps: about half the size of a dict."""
    if not s: return None
    a, b = min(s), max(s)
    return [a] + [s.get(y) for y in range(a, b + 1)]
out = {}
for c, d in sorted(C.items()):
    if not d["s"].get("gdp") and not d["s"].get("cpi"): continue
    out[c] = {"n": names.get(c) or (pycountry.countries.get(alpha_2=c).name if pycountry.countries.get(alpha_2=c) else c),
              "a3": A3.get(c), "s": {k: pack(v) for k, v in d["s"].items()}, "src": d["src"]}
doc = {"built": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "weo": edition, "year": NOW.year, "countries": out, "us": us}
if len(out) < 120:
    LOG.append(f"Only {len(out)} countries: keeping the previous file")
else:
    with open("data/econ.js", "w") as f:
        f.write("window.GEO_ECON=" + json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + ";\n")
LOG.append(f"countries written: {len(out)}")
with open("data/econ_debug.txt", "w") as f:
    f.write("\n".join(LOG) + "\n")
print("\n".join(LOG))
