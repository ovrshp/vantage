"""Who governs: European countries, the US and Canada, every US state and Canadian province/territory.

Source: Wikidata (current head of government, their party, the party's official colour, and the
documented alliances the party belongs to: European political parties and party internationals),
plus each country's memberships of international organisations. Writes data/politics.js.
"""
import json, re, time, urllib.request, urllib.parse, datetime

EUROPE = "AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA TR".split()
COUNTRIES = EUROPE + ["US", "CA"]
LOG = []

def sparql(q):
    url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)
    for i in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "VantageBot/1.0 (https://github.com/ovrshp/vantage)", "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read().decode())["results"]["bindings"]
        except Exception as e:
            LOG.append(f"retry {i + 1}: {e}"); time.sleep(10 * (i + 1))
    return []

v = lambda b, k: b[k]["value"] if k in b else None
qid = lambda u: u.rsplit("/", 1)[-1] if u else None

def leaders(code_prop, codes):
    vals = " ".join(f'"{c}"' for c in codes)
    rows = sparql(f"""SELECT ?code ?place ?placeLabel ?hog ?hogLabel ?start ?party ?partyLabel ?color ?grp ?grpLabel ?hos ?hosLabel ?hosParty ?hosPartyLabel WHERE {{
      VALUES ?code {{ {vals} }}
      ?place wdt:{code_prop} ?code .
      ?place p:P6 ?st . ?st ps:P6 ?hog . FILTER NOT EXISTS {{ ?st pq:P582 ?e }}
      OPTIONAL {{ ?st pq:P580 ?start }}
      OPTIONAL {{ ?hog p:P102 ?ps . ?ps ps:P102 ?party . FILTER NOT EXISTS {{ ?ps pq:P582 ?pe }}
        OPTIONAL {{ ?party wdt:P465 ?color }}
        OPTIONAL {{ ?party p:P463 ?ms . ?ms ps:P463 ?grp . FILTER NOT EXISTS {{ ?ms pq:P582 ?me }} }} }}
      OPTIONAL {{ ?place p:P35 ?hs . ?hs ps:P35 ?hos . FILTER NOT EXISTS {{ ?hs pq:P582 ?he }}
        OPTIONAL {{ ?hos p:P102 ?hps . ?hps ps:P102 ?hosParty . FILTER NOT EXISTS {{ ?hps pq:P582 ?hpe }} }} }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }}
    }}""")
    LOG.append(f"{code_prop}: {len(rows)} rows")
    # second signal: whoever currently holds the office (e.g. "Governor of Indiana"), which is often updated sooner
    rows2 = sparql(f"""SELECT ?code ?placeLabel ?hog ?hogLabel ?start ?party ?partyLabel ?color ?grp ?grpLabel WHERE {{
      VALUES ?code {{ {vals} }}
      ?place wdt:{code_prop} ?code . ?place wdt:P1313 ?office .
      ?hog p:P39 ?st . ?st ps:P39 ?office . ?st pq:P580 ?start . FILTER NOT EXISTS {{ ?st pq:P582 ?e }}
      FILTER(?start > "1990-01-01"^^xsd:dateTime)
      OPTIONAL {{ ?hog p:P102 ?ps . ?ps ps:P102 ?party . FILTER NOT EXISTS {{ ?ps pq:P582 ?pe }}
        OPTIONAL {{ ?party wdt:P465 ?color }}
        OPTIONAL {{ ?party p:P463 ?ms . ?ms ps:P463 ?grp . FILTER NOT EXISTS {{ ?ms pq:P582 ?me }} }} }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }}
    }}""")
    LOG.append(f"{code_prop} office holders: {len(rows2)} rows")
    return rows + rows2

EURO_PARTIES = {
    "European People's Party": "EPP", "Party of European Socialists": "PES",
    "Alliance of Liberals and Democrats for Europe Party": "Renew", "ALDE Party": "Renew", "European Democratic Party": "Renew", "Renew Europe": "Renew",
    "European Conservatives and Reformists Party": "ECR", "Patriots.eu": "PfE", "Patriots for Europe Party": "PfE", "Patriots for Europe": "PfE",
    "Europe of Sovereign Nations": "ESN", "European Green Party": "Greens", "Party of the European Left": "Left", "European Free Alliance": "EFA",
}
INTERNATIONALS = {"International Democracy Union": "IDU", "Centrist Democrat International": "CDI", "Liberal International": "LI",
                  "Socialist International": "SI", "Progressive Alliance": "PA", "Global Greens": "GG"}

PARTY_FALLBACK = [(r"Parti Qu[ée]b[ée]cois", "#00a3e0"), (r"Coalition Avenir", "#1e90ff"), (r"New Democratic|NDP", "#f37021"),
                  (r"Progressive Conservative|Conservative|Saskatchewan Party|Yukon Party", "#1a4b9c"), (r"Liberal", "#d71920"),
                  (r"Republican", "#e9151e"), (r"Democratic Party", "#003cba"), (r"Green", "#3d9b35")]
def build(rows):
    out = {}
    for b in rows:
        c = v(b, "code")
        o = out.setdefault(c, {"place": v(b, "placeLabel"), "hog": v(b, "hogLabel"), "hogq": qid(v(b, "hog")), "start": (v(b, "start") or "")[:10],
                                "parties": {}, "hos": None, "hosParty": None})
        if v(b, "start") and (not o["start"] or v(b, "start")[:10] > o["start"]):
            # several current office-holders listed: keep the most recent one
            o.update(hog=v(b, "hogLabel"), hogq=qid(v(b, "hog")), start=v(b, "start")[:10], parties={})
        if qid(v(b, "hog")) != o["hogq"]:
            continue
        if v(b, "party"):
            p = o["parties"].setdefault(v(b, "partyLabel"), {"q": qid(v(b, "party")), "color": v(b, "color"), "groups": set()})
            if v(b, "grpLabel"): p["groups"].add(v(b, "grpLabel"))
        if v(b, "hosLabel") and not o["hos"]:
            o["hos"], o["hosParty"] = v(b, "hosLabel"), v(b, "hosPartyLabel")
    res = {}
    for c, o in out.items():
        names = list(o["parties"])
        # a party that is itself a European party (e.g. EPP) is an affiliation, not the national party
        nat = [n for n in names if n not in EURO_PARTIES] or names
        # people often keep old party memberships without an end date: prefer the party with an official colour
        nat.sort(key=lambda n: not o["parties"][n]["color"])
        party = nat[0] if nat else None
        groups = set().union(*[o["parties"][n]["groups"] for n in names]) if names else set()
        groups |= {n for n in names if n in EURO_PARTIES}
        euro = sorted({EURO_PARTIES[g] for g in groups if g in EURO_PARTIES})
        intl = sorted({INTERNATIONALS[g] for g in groups if g in INTERNATIONALS})
        color = next((o["parties"][n]["color"] for n in nat if o["parties"][n]["color"]), None)
        if not color and party:
            # party colours not on Wikidata: use the party's standard colour, matched by name
            for pat, col in PARTY_FALLBACK:
                if re.search(pat, party, re.I): color = col.lstrip("#"); break
        res[c] = {"place": o["place"], "hog": o["hog"], "since": o["start"], "party": party, "color": ("#" + color) if color else None,
                  "euro": euro, "intl": intl, "hos": o["hos"] if o["hos"] != o["hog"] else None, "hosParty": o["hosParty"] if o["hos"] != o["hog"] else None}
    return res

ORG_KEEP = {"European Union": "EU", "NATO": "NATO", "Schengen Area": "Schengen", "Council of Europe": "Council of Europe",
            "Organisation for Economic Co-operation and Development": "OECD", "G7": "G7", "Group of Seven": "G7", "G20": "G20", "Group of Twenty": "G20",
            "Collective Security Treaty Organization": "CSTO", "Eurasian Economic Union": "EAEU", "Commonwealth of Independent States": "CIS",
            "BRICS": "BRICS", "Shanghai Cooperation Organisation": "SCO", "United Nations Security Council": "UN Security Council"}
def orgs(codes):
    vals = " ".join(f'"{c}"' for c in codes)
    rows = sparql(f"""SELECT ?code ?orgLabel ?cur WHERE {{
      VALUES ?code {{ {vals} }} ?c wdt:P297 ?code .
      OPTIONAL {{ ?c p:P463 ?ms . ?ms ps:P463 ?org . FILTER NOT EXISTS {{ ?ms pq:P582 ?e }} }}
      OPTIONAL {{ ?c wdt:P38 ?cur . }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}""")
    LOG.append(f"memberships: {len(rows)} rows")
    m = {}
    for b in rows:
        s = m.setdefault(v(b, "code"), set())
        if v(b, "orgLabel") in ORG_KEEP: s.add(ORG_KEEP[v(b, "orgLabel")])
        if qid(v(b, "cur")) == "Q4916": s.add("Eurozone")
    order = list(dict.fromkeys(ORG_KEEP.values())) + ["Eurozone"]
    return {c: sorted(s, key=order.index) for c, s in m.items()}

countries = build(leaders("P297", COUNTRIES))
mem = orgs(COUNTRIES)
for c in countries: countries[c]["orgs"] = mem.get(c, [])
US_STATES = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
CA_PROV = "AB BC MB NB NL NS NT NU ON PE QC SK YT".split()
regions = build(leaders("P300", [f"US-{s}" for s in US_STATES] + [f"CA-{p}" for p in CA_PROV]))

# Verified corrections for places where Wikidata lags behind. Each applies only while Wikidata still shows an
# older start date, so it switches itself off once Wikidata catches up.
CORRECTIONS = {
    "CA-BC": {"hog": "Lorne Doerkson", "party": "Conservative Party of British Columbia", "color": "#1b3f8b", "since": "2026-11-20",
              "src": "https://www.ctvnews.ca/vancouver/article/bc-conservatives-including-premier-designate-doerkson-take-office-oath"},
    "CA-YT": {"hog": "Currie Dixon", "party": "Yukon Party", "color": "#0b4f9c", "since": "2025-11-22", "src": "https://yukon.ca/en/news/currie-dixon-sworn-yukons-12th-premier"},
    "CA-NU": {"hog": "John Main", "party": "Consensus government (no parties)", "color": "#8a8f98", "since": "2025-11-18", "src": "https://www.premier.gov.nu.ca/en/about/about-the-premier"},
    "CA-NT": {"party": "Consensus government (no parties)", "color": "#8a8f98"},
}
for c, fix in CORRECTIONS.items():
    o = regions.get(c) or countries.get(c)
    if o is None: continue
    if "since" not in fix:
        if not o.get("party"): o.update(fix)
        continue
    if (o.get("since") or "") < fix["since"] or o.get("hog") == fix["hog"]:
        keep_hog = o.get("hog") == fix["hog"]
        if not keep_hog or not o.get("party"): o.update({k: v for k, v in fix.items() if k != "src"}, verified=fix["src"], euro=[], intl=[] if not keep_hog else o.get("intl", []))
        LOG.append(f"correction applied: {c} -> {fix['hog']}")

# Federal legislatures (not reliably in Wikidata): set by hand from reporting, with dates.
FEDERAL = {
    "US": {"as_of": "2026-12-12", "lines": [
        "Congress (119th): Republican majorities in the House and Senate until 3 January 2027.",
        "Democrats won control of both chambers in the 3 November 2026 midterms; the new Congress is seated in January 2027."],
        "src": "https://www.opb.org/article/2026/11/04/2026-midterms-democrats-win-the-senate/"},
    "CA": {"as_of": "2026-12-12", "lines": ["House of Commons: Liberal majority, 176 of 343 seats (Conservatives 137, NDP 7) after the December 2026 by-elections."],
        "src": "https://www.wcax.com/2026/12/08/carneys-liberals-expand-majority-canadian-special-elections-face-setback-left/"},
}
for c, f in FEDERAL.items():
    if c in countries: countries[c]["federal"] = f

LOG.append(f"countries {len(countries)}/{len(COUNTRIES)}, regions {len(regions)}/{len(US_STATES) + len(CA_PROV)}")
if len(countries) < 35:
    raise SystemExit("too little data, keeping the previous file\n" + "\n".join(LOG))
stamp = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
open("data/politics.js", "w").write("window.GEO_POL=" + json.dumps({"built": stamp, "countries": countries, "regions": regions,
    "euro": {"EPP": "European People's Party", "PES": "Party of European Socialists", "Renew": "Renew Europe / ALDE", "ECR": "European Conservatives and Reformists",
             "PfE": "Patriots for Europe", "ESN": "Europe of Sovereign Nations", "Greens": "European Green Party", "Left": "Party of the European Left", "EFA": "European Free Alliance"},
    "intl": {"IDU": "International Democracy Union", "CDI": "Centrist Democrat International", "LI": "Liberal International", "SI": "Socialist International",
             "PA": "Progressive Alliance", "GG": "Global Greens"}}, separators=(",", ":"), ensure_ascii=False) + ";\n")
open("data/politics_debug.txt", "w").write(stamp + "\n" + "\n".join(LOG) + "\n" + "\n".join(f"{c}: {o['hog']} | {o['party']} | {o['euro']} {o['intl']}" for c, o in sorted({**countries, **regions}.items())) + "\n")
print("\n".join(LOG))
