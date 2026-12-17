"""Who governs: European countries, the US and Canada, every US state and Canadian province/territory.

Source: Wikidata (current head of government, their party, the party's official colour, and the
documented alliances the party belongs to: European political parties and party internationals),
plus each country's memberships of international organisations. Writes data/politics.js.
"""
import json, re, time, urllib.request, urllib.parse, datetime


def hexcol(c):
    """Wikidata sRGB colour -> #rrggbb, or None for anything that is not a plain hex value."""
    c = (c or "").strip().lstrip("#")
    return "#" + c if re.fullmatch(r"[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}", c) else None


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
        res[c] = {"place": o["place"], "hog": o["hog"], "since": o["start"], "party": party, "color": hexcol(color),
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


# ---------- Who holds power, governing parties, parliament (Wikipedia lists, updated within hours of changes) ----------
NAME_ISO = {"Albania": "AL", "Andorra": "AD", "Austria": "AT", "Belarus": "BY", "Belgium": "BE", "Bosnia and Herzegovina": "BA", "Bulgaria": "BG", "Croatia": "HR",
    "Cyprus": "CY", "Czech Republic": "CZ", "Czechia": "CZ", "Denmark": "DK", "Estonia": "EE", "Finland": "FI", "France": "FR", "Germany": "DE", "Greece": "GR",
    "Hungary": "HU", "Iceland": "IS", "Ireland": "IE", "Republic of Ireland": "IE", "Italy": "IT", "Kosovo": "XK", "Latvia": "LV", "Liechtenstein": "LI", "Lithuania": "LT",
    "Luxembourg": "LU", "Malta": "MT", "Moldova": "MD", "Monaco": "MC", "Montenegro": "ME", "Netherlands": "NL", "Kingdom of the Netherlands": "NL", "North Macedonia": "MK",
    "Norway": "NO", "Poland": "PL", "Portugal": "PT", "Romania": "RO", "Russia": "RU", "San Marino": "SM", "Serbia": "RS", "Slovakia": "SK", "Slovenia": "SI", "Spain": "ES",
    "Sweden": "SE", "Switzerland": "CH", "Ukraine": "UA", "United Kingdom": "GB", "Vatican City": "VA", "Turkey": "TR", "Türkiye": "TR", "United States": "US", "Canada": "CA"}
BOLD = "'" * 3
ITAL = "'" * 2

def wikitext(page):
    url = "https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&redirects=1&page=" + urllib.parse.quote(page)
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "VantageBot/1.0 (https://github.com/ovrshp/vantage)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode())["parse"]["wikitext"]["*"]
        except Exception as e:
            LOG.append(f"wikipedia {page} retry {i + 1}: {e}"); time.sleep(5)
    return ""

def links(t):
    """[[Target|Label]] -> (Label, Target)"""
    return [((m.group(2) or m.group(1)).strip(), m.group(1).strip()) for m in re.finditer(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]", t)]

def plain(t):
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]", r"\1", t)
    t = re.sub(r"\{\{(?:small|nowrap|hanging indent)\|([^{}]*)\}\}", r"\1", t)
    t = re.sub(r"\{\{[^{}]*\}\}", "", t)
    t = re.sub(r"<[^>]+>", " ", t).replace(BOLD, "").replace(ITAL, "")
    return re.sub(r"\s+", " ", t).strip(" ,;|")

heads = {}
w = re.sub(r"<!--.*?-->", "", wikitext("List of current heads of state and government"), flags=re.S)
chunks = w.split("\n|-")
HOG_T = re.compile(r"Prime Minister|Chancellor|Chairman|Premier|President of the Government|Taoiseach|Head of Government|Chief Minister|Minister of State", re.I)
for ci, row in enumerate(chunks):
    m = re.search(r"\{\{flag(?:country)?\|([^}|]+)", row)
    if not m or m.group(1).strip() not in NAME_ISO:
        continue
    iso = NAME_ISO[m.group(1).strip()]
    if iso in heads:
        continue
    rest = row[m.end():]
    rest = rest.split("\n", 1)[1] if "\n" in rest else ""
    # rows that continue this country (rowspan) have no flag of their own
    for nxt in chunks[ci + 1:ci + 5]:
        if re.search(r"\{\{flag", nxt): break
        rest += nxt
    cells = [c for c in re.split(r"\n\|(?!\})", "\n" + rest) if c.strip()]
    people = []
    for c in cells:
        both = "colspan=2" in c.replace(" ", "")
        c2 = re.sub(r"^\s*(?:colspan|rowspan|style|align)[^|\[{]*\|", "", c)
        power = "{{success" in c2
        acting = bool(re.search(r"\b(acting|caretaker|interim)\b", c2, re.I))
        c2 = re.sub(r"\{\{(?:success|operational|failure|small|nowrap)\s*\|(?:\s*align\s*=\s*\w+\s*\|)?", "", c2)
        parts = re.split(r"\s+[–—]\s+", c2, maxsplit=1)
        if len(parts) < 2:
            continue
        lk = links(parts[1])
        if not lk:
            continue
        title = re.sub(r"^(?:(?:colspan|rowspan|align|style)\s*=\s*[\w\"\'-]+\s*)+", "", plain(parts[0]), flags=re.I)
        title = re.sub(r"^(Acting|Caretaker|Interim)\s+", "", title, flags=re.I).strip()
        people.append({"title": title, "name": lk[0][0], "wiki": lk[0][1], "power": power, "acting": acting, "both": both})
    people = [p for p in people if not re.search(r"High Representative", p["title"], re.I)]
    if not people:
        continue
    if people[0]["both"]:
        hos = hog = people[0]
    else:
        hog = next((p for p in people if HOG_T.search(p["title"])), people[1] if len(people) > 1 else people[0])
        hos = next((p for p in people if p is not hog), hog)
    if iso == "BA" and hos is hog:
        # Bosnia's head of state is a three-member presidency; the list names them on separate rows
        hos = {"title": "Presidency (three members)", "name": "Collective presidency", "wiki": "Presidency of Bosnia and Herzegovina", "power": False, "acting": False, "both": False}
    heads[iso] = {"hos": hos, "hog": hog}
LOG.append(f"heads list: {len(heads)} countries")

ruling = {}
w = wikitext("List of ruling political parties by country")
for nm, iso in NAME_ISO.items():
    m = re.search(r"\{\{flag\+link\|List of political parties in\|" + re.escape(nm) + r"\}\}(.*?)(?=\n\|-)", w, re.S)
    if not m or iso in ruling:
        continue
    cells = [c.strip() for c in re.split(r"\n\|", m.group(1)) if c.strip() and c.strip() != "}}"]
    pc = next((c for c in cells if BOLD in c or re.search(r"<hr", c)), None)
    if pc is None:
        continue
    pc = re.sub(r"<small>.*?</small>", "", pc, flags=re.S)
    for _ in range(3):
        pc = re.sub(r"\([^()]*\)", "", pc)
    halves = re.split(r"<hr\s*/?>", pc, maxsplit=1)
    gov_part, opp_part = halves[0], (halves[1] if len(halves) > 1 else "")
    bold = re.findall(re.escape(BOLD) + r"(.*?)" + re.escape(BOLD), gov_part, re.S)
    def full(lk):
        out = []
        for label, target in lk:
            nm = label if len(label) > 5 else re.sub(r"\s*\(.*?\)\s*$", "", target)
            if nm not in out: out.append(nm)
        return out
    gov = full(links(" ".join(bold) or gov_part))
    opp = [x for x in full(links(opp_part)) if x not in gov]
    idx = cells.index(next(c for c in cells if BOLD in c or re.search(r"<hr", c)))
    ruling[iso] = {"gov": gov[:10], "opp": opp[:14], "election": plain(cells[idx + 1]) if len(cells) > idx + 1 else ""}
LOG.append(f"ruling parties list: {len(ruling)} countries")

# party and documented ties for every head of state / government named above (Wikidata, via their English Wikipedia article)
TIES = "World Economic Forum|Young Global Leader|Open Society|BlackRock|Vanguard Group|Bilderberg|Trilateral Commission|Council on Foreign Relations|Goldman Sachs|Rothschild|Brookfield|Atlantic Council"
arts = sorted({p["wiki"] for h in heads.values() for p in (h["hos"], h["hog"])})
person = {}
def art_key(u):
    return urllib.parse.unquote(u.split("/wiki/", 1)[1]).replace("_", " ")
for i in range(0, len(arts), 60):
    vals = " ".join("<https://en.wikipedia.org/wiki/" + urllib.parse.quote(a.replace(" ", "_"), safe="/_()',.-") + ">" for a in arts[i:i + 60])
    for b in sparql(f"""SELECT ?art ?p ?partyLabel ?color WHERE {{ VALUES ?art {{ {vals} }} ?art schema:about ?p .
        OPTIONAL {{ ?p p:P102 ?ps . ?ps ps:P102 ?party . FILTER NOT EXISTS {{ ?ps pq:P582 ?e }} OPTIONAL {{ ?party wdt:P465 ?color }} }}
        SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}"""):
        o = person.setdefault(art_key(v(b, "art")), {"q": None, "parties": {}, "ties": []})
        o["q"] = qid(v(b, "p"))
        if v(b, "partyLabel"):
            o["parties"][v(b, "partyLabel")] = v(b, "color")
    for b in sparql(f"""SELECT ?art ?prop ?oLabel ?s ?e ?t WHERE {{ VALUES ?art {{ {vals} }} ?art schema:about ?p .
        VALUES (?pp ?ps ?prop) {{ (p:P108 ps:P108 "worked for") (p:P463 ps:P463 "member of") (p:P39 ps:P39 "position") (p:P1344 ps:P1344 "attended") (p:P166 ps:P166 "named") }}
        ?p ?pp ?st . ?st ?ps ?o . OPTIONAL {{ ?st pq:P580 ?s }} OPTIONAL {{ ?st pq:P582 ?e }} OPTIONAL {{ ?st pq:P585 ?t }}
        ?o rdfs:label ?ol . FILTER(lang(?ol)='en') FILTER(REGEX(?ol, "{TIES}", "i"))
        SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}"""):
        yrs = "–".join(x for x in [(v(b, "s") or v(b, "t") or "")[:4], (v(b, "e") or "")[:4]] if x)
        person.setdefault(art_key(v(b, "art")), {"q": None, "parties": {}, "ties": []})["ties"].append({"k": v(b, "prop"), "org": v(b, "oLabel"), "y": yrs})
LOG.append(f"people looked up: {len(person)}; with documented ties: {sum(1 for p in person.values() if p['ties'])}")

def pinfo(p):
    o = person.get(p["wiki"].replace("_", " "), {"q": None, "parties": {}, "ties": []})
    names = sorted(o["parties"], key=lambda n: not o["parties"][n])
    names = [n for n in names if n not in EURO_PARTIES] or names
    party = names[0] if names else None
    col = o["parties"].get(party) if party else None
    if not col and party:
        for pat, c in PARTY_FALLBACK:
            if re.search(pat, party, re.I):
                col = c.lstrip("#"); break
    ties, seen = [], set()
    for t in sorted(o["ties"], key=lambda t: (t["k"], t["org"], t["y"])):
        k = (t["k"], t["org"], t["y"])
        if k not in seen:
            seen.add(k); ties.append(t)
    return {"name": p["name"], "title": p["title"], "acting": p["acting"], "power": p["power"], "party": party, "color": hexcol(col),
            "q": o["q"], "ties": ties, "wiki": "https://en.wikipedia.org/wiki/" + p["wiki"].replace(" ", "_")}

# Verified transitions the lists cannot show yet. Each expires, so a stale note never lingers.
NOTES = {
    "ES": {"until": "2027-01-31", "text": "Snap election on 29 November 2026: the People's Party and Vox won a majority. Pedro Sánchez stays on as caretaker until parliament votes in the next prime minister; Alberto Núñez Feijóo (PP) is expected.",
           "src": "https://www.euronews.com/2026/11/30/a-bad-day-a-big-loss-europes-socialists-in-mourning-over-sanchezs-defeat"},
    "RS": {"until": "2027-01-31", "text": "Parliamentary election on 25 October 2026: the Student List won 140 of 250 seats and a new government is being formed. Aleksandar Vučić resigned as president on 27 September; the speaker of parliament serves as acting president until a presidential election due by the end of December.",
           "src": "https://brusselssignal.eu/2026/10/serbian-students-end-vucics-14-years-in-power/"},
}
today = datetime.date.today().isoformat()
def euro_of(q, party):
    grp = set()
    if q:
        for row in sparql(f"""SELECT ?gLabel WHERE {{ wd:{q} p:P102 ?ps . ?ps ps:P102 ?party . FILTER NOT EXISTS {{ ?ps pq:P582 ?e }}
            ?party p:P463 ?ms . ?ms ps:P463 ?g . FILTER NOT EXISTS {{ ?ms pq:P582 ?me }} SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". }} }}"""):
            if v(row, "gLabel") in EURO_PARTIES:
                grp.add(EURO_PARTIES[v(row, "gLabel")])
    if party in EURO_PARTIES:
        grp.add(EURO_PARTIES[party])
    return sorted(grp)
for c in COUNTRIES:
    o = countries.setdefault(c, {"place": c})
    o.setdefault("orgs", mem.get(c, []))
    h = heads.get(c)
    if h:
        o["hosP"] = pinfo(h["hos"])
        o["hogP"] = o["hosP"] if h["hos"]["wiki"] == h["hog"]["wiki"] else pinfo(h["hog"])
        # who actually runs the country: the office Wikipedia marks as holding executive power
        hos_runs = h["hos"]["power"] and not h["hog"]["power"]
        boss = o["hosP"] if hos_runs else o["hogP"]
        o["exec"] = "hos" if hos_runs else "hog"
        if boss["name"] != o.get("hog") or boss["party"] != o.get("party"):
            o["euro"] = euro_of(boss["q"], boss["party"])
        o["hog"], o["party"] = boss["name"], boss["party"] or o.get("party")
        if boss["color"]:
            o["color"] = boss["color"]
    if c in ruling:
        o["parl"] = ruling[c]
    n = NOTES.get(c)
    if n and n["until"] >= today:
        o["note"] = n
    o.pop("intl", None)
for o in regions.values():
    o.pop("intl", None)

LOG.append(f"countries {len(countries)}/{len(COUNTRIES)}, regions {len(regions)}/{len(US_STATES) + len(CA_PROV)}")
if len(countries) < 35:
    raise SystemExit("too little data, keeping the previous file\n" + "\n".join(LOG))
stamp = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
open("data/politics.js", "w").write("window.GEO_POL=" + json.dumps({"built": stamp, "countries": countries, "regions": regions,
    "euro": {"EPP": "European People's Party", "PES": "Party of European Socialists", "Renew": "Renew Europe / ALDE", "ECR": "European Conservatives and Reformists",
             "PfE": "Patriots for Europe", "ESN": "Europe of Sovereign Nations", "Greens": "European Green Party", "Left": "Party of the European Left", "EFA": "European Free Alliance"},
    "intl": {"IDU": "International Democracy Union", "CDI": "Centrist Democrat International", "LI": "Liberal International", "SI": "Socialist International",
             "PA": "Progressive Alliance", "GG": "Global Greens"}}, separators=(",", ":"), ensure_ascii=False) + ";\n")
open("data/politics_debug.txt", "w").write(stamp + "\n" + "\n".join(LOG) + "\n" + "\n".join(f"{c}: HoS {(o.get('hosP') or {}).get('name', '')} | HoG {(o.get('hogP') or {}).get('name', '')} | runs: {o.get('exec')} {o.get('hog')} | {o.get('party')} | {o.get('euro')} | gov {(o.get('parl') or {}).get('gov')} | ties {len((o.get('hogP') or {}).get('ties', [])) + len((o.get('hosP') or {}).get('ties', []))}" for c, o in sorted({**countries, **regions}.items())) + "\n")
print("\n".join(LOG))
