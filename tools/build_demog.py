"""Demographics collector: Europe + US + Canada.

Sources (official statistics only):
  - Eurostat (EU/EFTA/candidate countries): total fertility rate, natural change, net migration,
    immigrants per year by citizenship, population by country of birth.
  - World Bank / UN Population Division (every country): fertility, international migrant stock,
    net migration estimates, birth and death rates, share aged 65+, population.
Writes data/demog.js. A log of what each request returned goes to data/demog_debug.txt.
"""
import json, time, urllib.request, urllib.parse, datetime

EUROPE = "AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA TR".split()
ALL = EUROPE + ["US", "CA"]
ISO3 = {"AL": "ALB", "AD": "AND", "AT": "AUT", "BY": "BLR", "BE": "BEL", "BA": "BIH", "BG": "BGR", "HR": "HRV", "CY": "CYP", "CZ": "CZE", "DK": "DNK", "EE": "EST",
        "FI": "FIN", "FR": "FRA", "DE": "DEU", "GR": "GRC", "HU": "HUN", "IS": "ISL", "IE": "IRL", "IT": "ITA", "XK": "XKX", "LV": "LVA", "LI": "LIE", "LT": "LTU",
        "LU": "LUX", "MT": "MLT", "MD": "MDA", "MC": "MCO", "ME": "MNE", "NL": "NLD", "MK": "MKD", "NO": "NOR", "PL": "POL", "PT": "PRT", "RO": "ROU", "RU": "RUS",
        "SM": "SMR", "RS": "SRB", "SK": "SVK", "SI": "SVN", "ES": "ESP", "SE": "SWE", "CH": "CHE", "UA": "UKR", "GB": "GBR", "VA": "VAT", "TR": "TUR", "US": "USA", "CA": "CAN"}
EUROSTAT_GEO = {c: ("EL" if c == "GR" else "UK" if c == "GB" else c) for c in ALL}
LOG = []

def get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Vantage demographics collector (github.com/ovrshp/vantage)"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            LOG.append(f"retry {i + 1} {url[:120]}: {e}")
            time.sleep(4 * (i + 1))
    return None

# ---------- World Bank ----------
WB = {"tfr": "SP.DYN.TFRT.IN", "mig": "SM.POP.TOTL.ZS", "netm": "SM.POP.NETM", "pop": "SP.POP.TOTL",
      "cbr": "SP.DYN.CBRT.IN", "cdr": "SP.DYN.CDRT.IN", "old": "SP.POP.65UP.TO.ZS", "young": "SP.POP.0014.TO.ZS"}
data = {c: {"s": {}, "src": {}} for c in ALL}
inv3 = {v: k for k, v in ISO3.items()}
for key, ind in WB.items():
    codes = ";".join(ISO3[c] for c in ALL if c != "VA")   # the World Bank has no Vatican series; one bad code voids the request
    j = get(f"https://api.worldbank.org/v2/country/{codes}/indicator/{ind}?format=json&date=1960:2026&per_page=20000")
    n = 0
    if j and len(j) > 1 and j[1]:
        for x in j[1]:
            c = inv3.get(x.get("countryiso3code"))
            if c and x.get("value") is not None:
                data[c]["s"].setdefault(key, {})[x["date"]] = round(float(x["value"]), 3)
                data[c]["src"][key] = "wb"; n += 1
    LOG.append(f"World Bank {ind}: {n} values" + ("" if n else f" ({str(j)[:200]})"))

# ---------- Eurostat (JSON-stat 2.0) ----------
def eurostat(ds, **flt):
    q = [(k, v) for k, vs in flt.items() for v in (vs if isinstance(vs, list) else [vs])]
    q += [("geo", EUROSTAT_GEO[c]) for c in ALL if c not in ("US", "CA")] + [("lang", "en")]
    j = get(f"https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{ds}?" + urllib.parse.urlencode(q))
    if not j or "value" not in j:
        LOG.append(f"Eurostat {ds}: nothing"); return []
    ids, size = j["id"], j["size"]
    cats = [{v: k for k, v in j["dimension"][d]["category"]["index"].items()} for d in ids]
    rows = []
    for flat, val in j["value"].items():
        flat = int(flat); idx = []
        for s in reversed(size):
            idx.append(flat % s); flat //= s
        idx.reverse()
        rows.append(({d: cats[k][idx[k]] for k, d in enumerate(ids)}, val))
    LOG.append(f"Eurostat {ds}: {len(rows)} values")
    return rows

geo_back = {v: k for k, v in EUROSTAT_GEO.items()}
def put(rows, key, pick, scale=1):
    for dims, val in rows:
        c = geo_back.get(dims.get("geo"))
        if c and val is not None and pick(dims):
            data[c]["s"].setdefault(key, {})[dims["time"]] = round(val * scale, 3)
            data[c]["src"][key] = "es"

# fertility (Eurostat replaces World Bank where it has the country: more recent and official national figures)
# Eurostat figures replace the World Bank/UN ones year by year; earlier years keep the longer World Bank history
rows = eurostat("demo_find", indic_de="TOTFERRT")
put(rows, "tfr", lambda d: True)
# population, natural change, net migration (absolute + per 1,000)
rows = eurostat("demo_gind", indic_de=["JAN", "NATGROW", "CNMIGRAT", "NATGROWRT", "CNMIGRATRT"])
for k, ind in {"es_pop": "JAN", "nat": "NATGROW", "netm_es": "CNMIGRAT", "natr": "NATGROWRT", "netmr": "CNMIGRATRT"}.items():
    put(rows, k, lambda d, ind=ind: d["indic_de"] == ind)
# immigrants per year by citizenship
rows = eurostat("migr_imm1ctz", citizen=["TOTAL", "NAT", "EU27_2020_FOR", "NEU27_2020_FOR"], agedef="COMPLET", age="TOTAL", sex="T")
for k, ct in {"imm": "TOTAL", "imm_nat": "NAT", "imm_eu": "EU27_2020_FOR", "imm_neu": "NEU27_2020_FOR"}.items():
    put(rows, k, lambda d, ct=ct: d["citizen"] == ct)
# population by country of birth
rows = eurostat("migr_pop3ctb", c_birth=["TOTAL", "NAT", "FOR", "EU27_2020_FOR", "NEU27_2020_FOR"], age="TOTAL", sex="T")
for k, cb in {"cob_tot": "TOTAL", "cob_nat": "NAT", "cob_for": "FOR", "cob_eu": "EU27_2020_FOR", "cob_neu": "NEU27_2020_FOR"}.items():
    put(rows, k, lambda d, cb=cb: d["c_birth"] == cb)

# migration background (Labour Force Survey, people aged 15-74 in private households):
# first generation = born abroad; second generation = born in the country with one or both parents born abroad
rows = eurostat("lfsa_pgaccpm", mgstatus=["TOTAL", "FBO", "NBO_ABR", "NBO_ABR_PAR1", "NBO_ABR_PAR2"], c_birth=["TOTAL", "NEU27_2020_FOR"],
                c_bthpar=["TOTAL", "NEU27_2020_FOR"], age="Y15-74", sex="T")
mb = {}
for dims, val in rows:
    c = geo_back.get(dims.get("geo"))
    if c and val is not None:
        mb.setdefault(c, {}).setdefault(dims["time"], {})[(dims["mgstatus"], dims["c_birth"], dims["c_bthpar"])] = val
for c, yrs in mb.items():
    s_ = data[c]["s"]
    for y, d in yrs.items():
        tot = d.get(("TOTAL", "TOTAL", "TOTAL"))
        if not tot: continue
        g1, g2 = d.get(("FBO", "TOTAL", "TOTAL")), d.get(("NBO_ABR", "TOTAL", "TOTAL"))
        if g1 is None or g2 is None: continue
        s_.setdefault("mb", {})[y] = round(100 * (g1 + g2) / tot, 2)
        s_.setdefault("mb1", {})[y] = round(100 * g1 / tot, 2)
        s_.setdefault("mb2", {})[y] = round(100 * g2 / tot, 2)
        p2 = d.get(("NBO_ABR_PAR2", "TOTAL", "TOTAL"))
        if p2 is not None: s_.setdefault("mb2b", {})[y] = round(100 * p2 / tot, 2)
        n1, n2 = d.get(("FBO", "NEU27_2020_FOR", "TOTAL")), d.get(("NBO_ABR", "TOTAL", "NEU27_2020_FOR"))
        if n1 is not None and n2 is not None: s_.setdefault("mbneu", {})[y] = round(100 * (n1 + n2) / tot, 2)
    for k in ("mb", "mb1", "mb2", "mb2b", "mbneu"):
        if k in s_: data[c]["src"][k] = "es"
LOG.append("migration background: " + ", ".join(f"{c} {max(data[c]['s']['mb'])}" for c in ALL if data[c]["s"].get("mb")))

# derived: foreign-born share (%) from Eurostat where available, otherwise UN migrant stock (% of population)
for c, d in data.items():
    s = d["s"]
    if s.get("cob_for") and s.get("cob_tot"):
        s["fb"] = {y: round(100 * v / s["cob_tot"][y], 2) for y, v in s["cob_for"].items() if s["cob_tot"].get(y)}
        s["fb_neu"] = {y: round(100 * v / s["cob_tot"][y], 2) for y, v in s.get("cob_neu", {}).items() if s["cob_tot"].get(y)}
        d["src"]["fb"] = "es"
    if not s.get("fb") and s.get("mig"):
        s["fb"] = dict(s["mig"]); d["src"]["fb"] = "un"
    # net migration per 1,000: Eurostat, else World Bank/UN estimate divided by population
    if not s.get("netmr") and s.get("netm") and s.get("pop"):
        s["netmr"] = {y: round(1000 * v / s["pop"][y], 2) for y, v in s["netm"].items() if s["pop"].get(y)}
        d["src"]["netmr"] = "un"
    # natural change per 1,000: Eurostat, else birth rate minus death rate
    if not s.get("natr") and s.get("cbr") and s.get("cdr"):
        s["natr"] = {y: round(v - s["cdr"][y], 2) for y, v in s["cbr"].items() if y in s["cdr"]}
        d["src"]["natr"] = "wb"
    # immigrants per 1,000 residents
    pop = s.get("es_pop") or s.get("pop") or {}
    if s.get("imm"):
        s["immr"] = {y: round(1000 * v / pop[y], 2) for y, v in s["imm"].items() if pop.get(y)}
        d["src"]["immr"] = "es"
    for k in list(s):
        s[k] = dict(sorted(s[k].items()))

stamp = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
out = {"built": stamp, "countries": ALL, "data": data,
       "sources": {"es": "Eurostat", "wb": "World Bank (UN Population Division)", "un": "UN Population Division via World Bank"}}
good = sum(1 for c in ALL if data[c]["s"].get("tfr"))
LOG.append(f"countries with fertility data: {good}/{len(ALL)}")
if good < 30:
    raise SystemExit("too little data, keeping the previous file\n" + "\n".join(LOG))
open("data/demog.js", "w").write("window.GEO_DEMOG=" + json.dumps(out, separators=(",", ":")) + ";\n")
open("data/demog_debug.txt", "w").write(stamp + "\n" + "\n".join(LOG) + "\n")
print("\n".join(LOG))
