"""GDP trust collector: how far each country's reported GDP growth can be taken at face value.

This is a credibility check, not a verdict. It puts three independent signals next to each other:
  1. Night lights against reported growth. Light seen from space is hard to fake and grows with
     economic activity. Following Martinez (2022, Journal of Political Economy, "How Much Should We
     Trust the Dictator's GDP Growth Estimates?"), we ask how much GDP growth a country reported for
     the growth in its night lights, compared with what democracies reported for the same light growth.
     Lights: VIIRS Nighttime Lights V2 annual composites (Earth Observation Group, Colorado School of
     Mines), summed by country in Hotham (2026), "The Earth at Night", doi:10.5281/zenodo.23857868,
     CC BY 4.0. GDP: real GDP growth from data/econ.js (IMF World Economic Outlook).
  2. Political checks: V-Dem's Regimes of the World (closed autocracy, electoral autocracy, electoral
     democracy, liberal democracy), from the V-Dem Institute's own data package. Martinez found the
     gap between lights and reported growth is concentrated in autocracies.
  3. The statistics office: the World Bank's Statistical Performance Indicators (0 to 100), which
     include whether the country follows an IMF data dissemination standard (SDDS or e-GDDS).

The comparison uses the growth from 2013-15 to 2022-24 (three-year averages at each end, to damp the
year-to-year noise in both series). The reference line is fitted on democracies only, as a reduced
major axis (it treats noise in lights and in GDP alike, where ordinary least squares would flatten the
slope and flag every fast-growing country).

Badge points: a gap of 1.5 points a year or more over the reference scores 1, 2.5 or more scores 2;
mostly autocratic rule since 2013 adds 1 when there is a gap; a statistics score below 50 adds 1.
3 or more: "Strong doubts". 2: "Some doubts". 0 or 1: "Consistent". No light comparison: not rated.
Writes data/trust.js. A log goes to data/trust_debug.txt (shown in the Actions run, not committed).
"""
import csv, io, json, math, os, statistics, tempfile, time, datetime, urllib.request
import pycountry

LOG = []
NOW = datetime.datetime.now(datetime.timezone.utc)
UA = {"User-Agent": "NorthStar GDP trust collector (github.com/ovrshp/vantage)"}

LIGHTS_REPO = "Tristan-Hotham/earth-at-night"
LIGHTS_SHA = "733c55ed6ddb1cd55281268263ab229b55ce5935"   # pinned: the published release
LIGHTS_URL = f"https://raw.githubusercontent.com/{LIGHTS_REPO}/{LIGHTS_SHA}/data/countries.csv"
SPI_URL = "https://raw.githubusercontent.com/worldbank/SPI/HEAD/03_output_data/SPI_index.csv"
VDEM_URL = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/HEAD/data/vdem.RData"
VDEM_DESC = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/HEAD/DESCRIPTION"

P0, P1 = (2013, 2014, 2015), (2022, 2023, 2024)   # the two ends of the comparison
SPAN = P1[1] - P0[1]                               # 9 years between the middles
T1, T2 = 1.5, 2.5                                  # gap thresholds, points of growth a year
SPI_LOW = 50
MIN_POP, MIN_LIGHT = 1_000_000, 1000               # below these the light sum is too small to compare

def fetch(url, tries=3, binary=False):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                b = r.read()
                LOG.append(f"{url[:120]}: {len(b):,} bytes")
                return b if binary else b.decode("utf-8-sig")
        except Exception as e:
            LOG.append(f"retry {i + 1} {url[:120]}: {e}")
            time.sleep(5 * (i + 1))
    return None

SPECIAL = {"UVK": "XK", "XKX": "XK", "KOS": "XK", "WBG": "PS", "PSE": "PS", "PSX": "PS", "TWN": "TW",
           "HKG": "HK", "MAC": "MO", "SDS": "SS", "SSD": "SS"}
def iso2(a3):
    if not a3 or a3 == "-99": return None
    if a3 in SPECIAL: return SPECIAL[a3]
    c = pycountry.countries.get(alpha_3=a3)
    return c.alpha_2 if c else None

# ---------- reported GDP growth (IMF, from the economy collector's output) ----------
src = open("data/econ.js", encoding="utf-8").read()
ECON = json.loads(src[src.index("{"): src.rstrip().rstrip(";").rindex("}") + 1])
GDP = {}
for c, o in ECON["countries"].items():
    a = (o.get("s") or {}).get("gdp")
    if a: GDP[c] = {a[0] + i: v for i, v in enumerate(a[1:]) if v is not None}
LOG.append(f"GDP growth series: {len(GDP)} countries ({ECON.get('weo')})")

def gdp_index(c):
    """Real GDP level, 2013 = 100, from the yearly growth rates."""
    g = GDP.get(c, {}); lv = {2013: 100.0}
    for y in range(2014, P1[-1] + 1):
        if g.get(y) is None: return None
        lv[y] = lv[y - 1] * (1 + g[y] / 100)
    return lv

def end_growth(series):
    """Average yearly growth, in log points x 100, between the three-year means at each end."""
    a = sum(math.log(series[y]) for y in P0) / 3; b = sum(math.log(series[y]) for y in P1) / 3
    return (b - a) / SPAN * 100

# ---------- night lights ----------
L = {}
txt = fetch(LIGHTS_URL)
if txt:
    for r in csv.DictReader(io.StringIO(txt)):
        c = iso2(r.get("iso_a3")) or iso2(r.get("adm0_a3"))
        if not c: continue
        try:
            L[c] = {"v": {y: float(r[f"light_{y}"]) for y in range(2012, 2025) if r.get(f"light_{y}") not in (None, "")},
                    "pop": float(r.get("population_est") or 0)}
        except ValueError:
            continue
LOG.append(f"night lights: {len(L)} countries")

# ---------- V-Dem regimes of the world ----------
VD, vdem_ver = {}, None
d = fetch(VDEM_DESC)
if d:
    for line in d.splitlines():
        if line.startswith("Version:"): vdem_ver = line.split(":", 1)[1].strip()
b = fetch(VDEM_URL, binary=True)
if b:
    try:
        import pyreadr
        with tempfile.NamedTemporaryFile(suffix=".RData", delete=False) as f: f.write(b); p = f.name
        df = next(iter(pyreadr.read_r(p).values()))
        os.unlink(p)
        df = df[["country_text_id", "year", "v2x_regime"]].dropna()
        for a3, y, rg in df[df.year >= P0[0]].itertuples(index=False):
            c = iso2(a3)
            if c: VD.setdefault(c, {})[int(y)] = int(rg)
    except Exception as e:
        LOG.append(f"V-Dem read failed: {e}")
LOG.append(f"V-Dem {vdem_ver}: {len(VD)} countries")

# ---------- World Bank Statistical Performance Indicators ----------
SPI = {}
t = fetch(SPI_URL)
if t:
    for r in csv.DictReader(io.StringIO(t)):
        c = iso2(r.get("iso3c"))
        if not c: continue
        try: y = int(r["date"])
        except (KeyError, ValueError): continue
        v, gd = r.get("SPI.INDEX"), r.get("SPI.D2.1.GDDS")
        if v and v != "NA" and (c not in SPI or y > SPI[c]["y"]):
            SPI[c] = {"y": y, "v": round(float(v), 1), "dss": float(gd) if gd and gd != "NA" else None}
LOG.append(f"SPI: {len(SPI)} countries, latest year {max((s['y'] for s in SPI.values()), default=None)}")

# ---------- the comparison ----------
def autocratic(c):
    yrs = [v for y, v in VD.get(c, {}).items() if P0[0] <= y <= P1[-1]]
    return (sum(1 for v in yrs if v <= 1), len(yrs))

rows = {}
for c in sorted(set(L) & set(GDP)):
    lv, gi = L[c]["v"], gdp_index(c)
    if not gi or any(lv.get(y, 0) <= 0 for y in range(2013, 2025)): continue
    if L[c]["pop"] < MIN_POP or lv[2024] < MIN_LIGHT: continue
    rows[c] = {"gl": end_growth(lv), "gy": end_growth(gi)}
dem = [c for c in rows if (lambda a: a[1] and a[0] * 2 < a[1])(autocratic(c))]
def rma(cs):
    xs, ys = [rows[c]["gl"] for c in cs], [rows[c]["gy"] for c in cs]
    r = statistics.correlation(xs, ys); s = math.copysign(statistics.pstdev(ys) / statistics.pstdev(xs), r)
    return s, statistics.median(y - s * x for x, y in zip(xs, ys)), r
REF = None
if len(dem) >= 30:
    s, a, r = rma(dem)
    sd = statistics.pstdev(rows[c]["gy"] - a - s * rows[c]["gl"] for c in dem)
    keep = [c for c in dem if abs(rows[c]["gy"] - a - s * rows[c]["gl"]) < 2.5 * sd]   # one pass of outlier trimming
    s, a, r = rma(keep)
    gaps = sorted(rows[c]["gy"] - a - s * rows[c]["gl"] for c in keep)
    q = lambda p: gaps[min(len(gaps) - 1, int(p * len(gaps)))]
    REF = {"slope": round(s, 3), "a": round(a, 2), "r": round(r, 2), "n": len(keep), "p90": round(q(.9), 2), "p95": round(q(.95), 2)}
    LOG.append(f"reference (democracies): {REF}")
else:
    LOG.append(f"too few democracies with lights and GDP ({len(dem)}): no comparison")

def idx(series, y0=2013, y1=2024, base=None):
    base = base or series[y0]
    return [y0] + [round(series[y] / base * 100, 1) for y in range(y0, y1 + 1)]

OUT, counts = {}, {}
for c in sorted(set(ECON["countries"]) | set(VD) | set(SPI)):
    o = {}
    ay, ny = autocratic(c)
    if VD.get(c):
        yl = max(VD[c]); o["reg"] = [VD[c][yl], yl]; o["aut"] = [ay, ny]
    if c in SPI: o["spi"] = [SPI[c]["v"], SPI[c]["y"]]; o["dss"] = SPI[c]["dss"]
    if REF and c in rows:
        R = rows[c]; exp = REF["a"] + REF["slope"] * R["gl"]; gap = round(R["gy"] - exp, 1)   # rounded as shown, so the badge matches the number on screen
        o.update({"gl": round(R["gl"], 2), "gy": round(R["gy"], 2), "exp": round(exp, 2), "gap": gap,
                  "l": idx(L[c]["v"]), "g": idx(gdp_index(c))})
        pts, why = 0, []
        if gap >= T2: pts += 2; why.append("gap2")
        elif gap >= T1: pts += 1; why.append("gap1")
        if pts and ny and ay * 2 >= ny: pts += 1; why.append("aut")
        if "spi" in o and o["spi"][0] < SPI_LOW: pts += 1; why.append("spi")
        o["b"] = "strong" if pts >= 3 else "some" if pts == 2 else "ok"; o["why"] = why
    elif c in L and c in GDP:
        o["nr"] = "small" if (L[c]["pop"] < MIN_POP or L[c]["v"].get(2024, 0) < MIN_LIGHT) else "gaps"
    elif c in GDP:
        o["nr"] = "nolights"
    if o: OUT[c] = o; counts[o.get("b", "nr")] = counts.get(o.get("b", "nr"), 0) + 1
LOG.append(f"badges: {counts}")
for k in ("strong", "some"):
    LOG.append(f"{k}: " + ", ".join(f"{c} {OUT[c]['gap']:+.1f}" for c in sorted(OUT, key=lambda c: -(OUT[c].get('gap') or 0)) if OUT[c].get("b") == k))

rated = sum(1 for o in OUT.values() if "b" in o)
if REF and rated >= 100:
    data = {"built": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "weo": ECON.get("weo"), "ref": REF, "t": [T1, T2], "spiLow": SPI_LOW,
            "per": [P0[0], P0[-1], P1[0], P1[-1]], "vdem": vdem_ver, "spiYear": max(s["y"] for s in SPI.values()) if SPI else None,
            "lights": {"doi": "10.5281/zenodo.23857868", "repo": LIGHTS_REPO, "sha": LIGHTS_SHA[:7]}, "countries": OUT}
    try:   # rewrite only when something other than the build time changed, so a quiet week makes no commit
        prev = open("data/trust.js", encoding="utf-8").read(); prev = json.loads(prev[prev.index("{"): prev.rstrip().rstrip(";").rindex("}") + 1])
        same = {k: v for k, v in prev.items() if k != "built"} == {k: v for k, v in json.loads(json.dumps(data)).items() if k != "built"}
    except Exception:
        same = False
    if same:
        LOG.append("no change since the last build")
    else:
        with open("data/trust.js", "w", encoding="utf-8") as f:
            f.write("window.GEO_TRUST=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")
        LOG.append(f"wrote data/trust.js: {rated} rated, {len(OUT)} countries")
else:
    LOG.append(f"only {rated} countries rated: kept the previous data/trust.js")
with open("data/trust_debug.txt", "w", encoding="utf-8") as f:
    f.write(NOW.isoformat() + "\n" + "\n".join(LOG) + "\n")
print("\n".join(LOG[-12:]))
