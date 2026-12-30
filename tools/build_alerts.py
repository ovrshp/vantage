#!/usr/bin/env python3
"""
News bombshells: the few events big enough to interrupt the screen.

Reads   ../data/news.js and ../data/wire.js (already collected)
Writes  ../data/alerts.json and ../data/alerts_debug.txt

A headline becomes a bombshell only when all of these hold:
  1. it reports a first-order event that has happened (KINDS below), not a threat, plan, claim or reaction;
  2. at least two different outlets carry it, one of them established (ESTABLISHED);
  3. it is new: strikes in a war already under way do not count (ONGOING, plus the last three weeks of headlines),
     and the same story does not alert twice within COOLDOWN hours.
The S2 Wire alerts on its own only when S2 marks a report FLASH or IMMEDIATE.
Standard library only. Test: python3 tools/build_alerts.py --backtest
"""
import re, sys, json, hashlib, datetime
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
KEEP_DAYS = 30        # history kept, so an old story cannot alert again
COOLDOWN = 6          # hours before the same story, with a different kind of event, may alert again
SAME_KIND = {"strike": 21 * 24, "disaster": 30 * 24, "alliance": 14 * 24, "peace": 5 * 24, "ties": 30 * 24}   # hours before the same kind of event in the same place may alert again (72 for the rest)
GATHER = 24           # hours over which outlets reporting the same event are counted together

ESTABLISHED = {"reuters", "ap", "afp", "bbc", "bbcworld", "bbcnews", "bloomberg", "cnn", "nyt", "wsj", "ft", "the washington post", "the guardian", "abc", "abc news",
               "cbs", "cbsnews", "nbc", "nbcnews", "npr", "politico", "axios", "the economist", "al jazeera", "ajenglish", "france 24", "dw", "le monde", "der spiegel",
               "tagesschau", "nzz", "sky news", "the straits times", "kyiv independent", "haaretz", "haaretzcom", "timesofisrael", "the telegraph", "the independent",
               "irishtimes", "rte", "rtenews", "politicoeurope", "the hill", "nikkei", "scmp", "cbc", "globe and mail", "anadolu", "euronews", "stripes"}
# newsrooms that also count when a story is rated, though not as proof that a bombshell is real
SOLID = ESTABLISHED | {"jerusalem post", "ynetnews", "welt", "focus", "n-tv", "ntvde", "sternde", "berliner zeitung", "faz", "dpa intl", "fox news", "cnbc", "newsnation", "semafor", "la times", "washington times", "forbes", "the information",
                       "politico europe", "moscow times", "el país", "i24news en", "bleeping computer", "thehackersnews", "the register", "middle east eye", "usa today", "the times", "time", "newsweek", "yonhap", "kyodo", "the globe and mail", "ctv", "sbs", "abc australia"}
# whose article the panel links to, when one of them reported it
LINK = re.compile(r"^https?://(?:www\.|edition\.)?(reuters\.com|apnews\.com|afp\.com|bbc\.(?:com|co\.uk)|npr\.org|pbs\.org|cbsnews\.com|nbcnews\.com|abcnews\.com|cnn\.com|theguardian\.com|france24\.com|aljazeera\.com|axios\.com|politico\.(?:com|eu)|"
                  r"bloomberg\.com|ft\.com|wsj\.com|nytimes\.com|washingtonpost\.com|thehill\.com|news\.sky\.com|independent\.co\.uk|straitstimes\.com|kyivindependent\.com|aa\.com\.tr)/", re.I)
ALIAS = {"bbcworld": "BBC", "bbcnews": "BBC", "ajenglish": "Al Jazeera", "cbsnews": "CBS", "nbcnews": "NBC", "abc news": "ABC", "haaretzcom": "Haaretz", "jpost": "Jerusalem Post",
         "washtimes": "Washington Times", "independent": "The Independent", "rtenews": "RTE", "politicoeurope": "Politico"}

# wars already under way: another strike between these is news, not a bombshell
ONGOING = [{"RU", "UA"}, {"IL", "PS"}, {"IL", "LB"}, {"IL", "SY"}, {"IL", "IR"}, {"IL", "YE"}, {"US", "IR"}, {"US", "YE"}, {"SA", "YE"}, {"PK", "AF"},
           {"IR", "KW"}, {"IR", "SA"}, {"IR", "AE"}, {"IR", "QA"}, {"IR", "BH"}, {"IR", "IQ"}, {"IR", "OM"}, {"US", "IQ"}, {"TR", "SY"}]

HEDGE = re.compile(r"\b(may|might|could|would|if|possible|possibly|potential|plans?|planned|planning|prepar\w+|weigh\w*|consider\w*|mull\w*|threat\w*|warn\w*|vows?|urges?|calls? for|"
                   r"fears?|brac\w+|risk\w*|options?|ahead of|before|alleged\w*|claims?|den(?:y|ies|ied)|rumou?rs?|hoax|foil\w*|thwart\w*|averted|drills?|exercises?|simulat\w+|"
                   r"violat\w*|illegal\w*|unlawful\w*|broke|condemn\w*|denounc\w*|slams?|voices?|reacts?|hails?|defends?|praises?|backs?|supports?|concerns?|anniversary|commemorat\w+|recalls?|study|poll|expert\w*|analysis|opinion|movie|film|game|not (?:rule|support)|refus\w+|reject\w+|after|since|amid|over)\b", re.I)
SOFT = re.compile(r"\b(may|might|could|would|if|possible|possibly|potential|plans?|planned|planning|weigh\w*|consider\w*|mull\w*|threat\w*|warn\w*|vows?|urges?|calls? for|fears?|risk\w*|"
                  r"alleged\w*|den(?:y|ies|ied)|rumou?rs?|hoax|foil\w*|thwart\w*|averted|anniversary|commemorat\w+|study|poll|refus\w+|reject\w+|former|ex-?\w*)\b", re.I)

SPEECH = re.compile(r"\b(declines? to|calls|describes?|compares?|spies|hackers?|cyber\w*|this summer|last (?:week|month|year)|in 20\d\d)\b", re.I)
NATO = {"US", "GB", "FR", "IT", "ES", "NL", "BE", "CZ", "SK", "HU", "BG", "DE", "PL", "FI", "SE", "NO", "DK", "EE", "LV", "LT", "RO", "TR", "GR", "CA"}

C = {"US": r"US|U\.S\.|USA|United States|America|American|Washington", "RU": r"Russian?|Moscow|Kremlin", "UA": r"Ukrain(?:e|ian)|Kyiv", "CN": r"China|Chinese|Beijing", "TW": r"Taiwan(?:ese)?|Taipei",
     "IL": r"Israeli?|IDF", "IR": r"Iran(?:ian)?|Tehran", "PS": r"Gaza|Hamas|Palestinian|West Bank", "LB": r"Lebanon|Lebanese|Hezbollah|Beirut", "SY": r"Syrian?|Damascus", "YE": r"Yemeni?|Houthis?",
     "SA": r"Saudi(?: Arabia)?(?:-led coalition)?|Riyadh", "AE": r"UAE|Emirati|Dubai|Abu Dhabi", "QA": r"Qatari?|Doha", "KW": r"Kuwaiti?", "BH": r"Bahraini?", "OM": r"Omani?", "IQ": r"Iraqi?|Baghdad",
     "KP": r"North Korean?|Pyongyang", "KR": r"South Korean?|Seoul", "JP": r"Japan(?:ese)?|Tokyo", "IN": r"Indian?|New Delhi", "PK": r"Pakistani?|Islamabad", "AF": r"Afghan(?:istan)?|Taliban|Kabul",
     "CU": r"Cuban?|Havana", "VE": r"Venezuelan?|Caracas", "CO": r"Colombian?|Bogot[aá]", "MX": r"Mexic(?:o|an)", "GY": r"Guyana", "PA": r"Panama(?:nian)?", "BR": r"Brazil(?:ian)?", "AR": r"Argentin(?:a|e|ian)",
     "GB": r"UK|Britain|British", "FR": r"France|French", "DE": r"German[y]?", "PL": r"Poland|Polish", "FI": r"Finland|Finnish", "SE": r"Sweden|Swedish", "NO": r"Norway|Norwegian", "DK": r"Denmark|Danish",
     "EE": r"Estonian?", "LV": r"Latvian?", "LT": r"Lithuanian?", "RO": r"Romanian?", "MD": r"Moldovan?", "BY": r"Belarus(?:ian)?|Minsk", "RS": r"Serbian?|Belgrade", "XK": r"Kosovo", "TR": r"Turk(?:ey|ish)|Türkiye",
     "GR": r"Gree(?:ce|k)", "AM": r"Armenian?", "AZ": r"Azerbaijani?", "GE": r"Tbilisi", "EG": r"Egypt(?:ian)?|Cairo", "LY": r"Libyan?", "SD": r"Sudan(?:ese)?|RSF|Khartoum", "SS": r"South Sudan(?:ese)?",
     "ET": r"Ethiopian?", "ER": r"Eritrean?", "SO": r"Somali(?:a|land)?", "CD": r"Congo(?:lese)?|DRC|Kinshasa", "RW": r"Rwandan?|Kigali", "ML": r"Mali(?:an)?", "NE": r"Niger", "NG": r"Nigerian?", "TD": r"Chad(?:ian)?",
     "GL": r"Greenland", "PH": r"Philippines?|Manila", "VN": r"Vietnam(?:ese)?", "MM": r"Myanmar", "TH": r"Thai(?:land)?", "KH": r"Cambodian?", "AU": r"Australian?", "CA": r"Canad(?:a|ian)", "DZ": r"Algerian?", "MA": r"Morocc(?:o|an)", "VA": r"Pope|Vatican",
     "SK": r"Slovak(?:ia|ian)?", "CZ": r"Czech(?:ia)?", "HU": r"Hungar(?:y|ian)", "AT": r"Austrian?", "CH": r"Switzerland|Swiss", "IT": r"Ital(?:y|ian)", "ES": r"Spain|Spanish", "PT": r"Portug(?:al|uese)", "NL": r"Netherlands|Dutch",
     "BE": r"Belgi(?:um|an)", "IE": r"Ireland|Irish", "BG": r"Bulgarian?", "HR": r"Croatian?", "BA": r"Bosnian?", "AL": r"Albanian?", "MK": r"North Macedonia", "SI": r"Slovenian?", "ME": r"Montenegr(?:o|in)",
     "NP": r"Nepal(?:i|ese)?", "BD": r"Bangladeshi?", "LK": r"Sri Lankan?", "ID": r"Indonesian?", "MY": r"Malaysian?", "KZ": r"Kazakh(?:stan)?", "JO": r"Jordanian|Jordan(?=\W|$)", "TN": r"Tunisian?", "KE": r"Kenyan?", "UG": r"Ugandan?",
     "ZA": r"South African?", "MZ": r"Mozambi(?:que|can)", "CM": r"Cameroon(?:ian)?", "BF": r"Burkina Faso", "SN": r"Senegal(?:ese)?", "HT": r"Haitian?", "DO": r"Dominican", "NI": r"Nicaraguan?", "HN": r"Hondur(?:as|an)", "GT": r"Guatemalan?",
     "SV": r"El Salvador|Salvadoran", "EC": r"Ecuador(?:ian|ean)?", "PE": r"Peru(?:vian)?", "BO": r"Bolivian?", "CL": r"Chilean?", "PY": r"Paraguay(?:an)?", "UY": r"Uruguay(?:an)?", "TT": r"Trinidad", "NZ": r"New Zealand"}
CRX = {k: re.compile(r"(?<![\w-])(?:%s)(?:'s|’s)?(?![\w])" % v, 0) for k, v in C.items()}

ACT = r"(?:air ?strikes?|strikes?|struck|attacks?|attacked|bombs|bombed|bombards?|bombarded|shells|shelled|invades?|invaded|hits|missiles? (?:hits?|strikes?))"
LEADER = r"(?:president|prime minister|PM|chancellor|supreme leader|king|pope|crown prince|dictator)"
NUM = r"(?P<n>\d{1,3}(?:,\d{3})+|\d+)"

KINDS = {   # id: label shown on the panel
    "war": "War", "strike": "New front", "nuclear": "Nuclear", "leader": "Change at the top", "coup": "Coup", "alliance": "NATO and Russia", "ties": "Diplomatic break", "peace": "Ceasefire", "attack": "Mass attack", "disaster": "Disaster", "wire": "S2 Wire"}


def countries(t):
    hits = sorted((m.start(), k) for k, rx in CRX.items() for m in [rx.search(t)] if m)
    if any(k == "SS" for _, k in hits): hits = [h for h in hits if h[1] != "SD"]
    return [k for _, k in hits]


def attack_pair(t):
    """(attacker, target) when the headline says one state struck another, whether or not it is new."""
    for m in re.finditer(r"\b%s\b" % ACT, t, re.I):
        left, right = t[:m.start()], t[m.end():]
        a = [(mm.end(), k) for k, rx in CRX.items() for mm in rx.finditer(left)]
        if not a: continue
        end, who = max(a)
        if len(left[end:].split()) > 2: continue            # "US military strikes", "US launches strikes": the attacker sits next to the verb
        r = re.match(r"\s*(?:on|against|in|at|hit|hits|targets?|targeting)?\s*(?:[\w'-]+\s+){0,3}?", right)
        b = [(mm.start(), k) for k, rx in CRX.items() for mm in rx.finditer(right) if k != who]
        if not b: continue
        st, whom = min(b)
        if len(right[:st].split()) > 4 or re.search(r"\b(as|after|says?|while|condemn\w*|and)\b|,", right[:st], re.I): continue
        return who, whom
    return None


def classify(t):
    """(kind, countries) for a headline that reports a first-order event, else None."""
    cs = countries(t)
    if re.search(r"\b(declares? war on|declaration of war against|invades?|invaded|launch\w* (?:a )?(?:ground |full-scale )?invasion)\b", t, re.I) and not SOFT.search(t) and not SPEECH.search(t) and cs \
            and not (re.search(r"invad|invasion", t, re.I) and any(set(cs[:2]) == w for w in ONGOING)):
        return "war", cs
    if re.search(r"\b(nuclear (?:bomb|weapon|warhead|device|strike)s?\b.*\b(?:detonat\w+|used|explod\w+|hits?)|detonat\w+ .*\bnuclear|(?:conducts?|carries out|tests?) .*\bnuclear (?:test|bomb|weapon|device)|(?:reactor|nuclear plant|nuclear power plant)\b.*\b(?:meltdown|radiation leak|explosion|on fire)|radiation leak)", t, re.I) and not SOFT.search(t):
        return "nuclear", cs
    if re.search(r"\b(invokes?|triggers?) (?:NATO(?:'s)? )?article (?:4|5|four|five)\b", t, re.I) and not SOFT.search(t):
        return "alliance", cs
    if "RU" in cs and any(c in NATO for c in cs) and re.search(r"\b(?:shot|shoots?|shooting) down|\bdown(?:s|ed)\b|\bopens? fire on|\bfires? on\b", t, re.I) and not SOFT.search(t) and "UA" not in cs:
        return "alliance", sorted(c for c in cs if c in NATO)[:1] + ["RU"]
    if re.search(r"\b(coup (?:in|topples|ousts|under way|underway)|(?:military|army|soldiers|junta) (?:seizes?|takes?) (?:power|control)|(?:declares?|imposes?) martial law|overthrows? (?:the )?(?:government|president))\b", t, re.I) and not SOFT.search(t):
        return "coup", cs
    if re.search(r"\b%s\b(?:(?!\b(?:aide|son|daughter|wife|adviser|advisor|guard|spokes\w+|says?|visits?|for|over)\b)[^,;]){0,40}?\b(?:assassinated|killed|shot|dies|dead|ousted|toppled|overthrown|flees|resigns|steps down|captured)\b" % LEADER, t, re.I) \
            and cs and not SOFT.search(t) and not re.search(r"\b(vice|deputy|late|company|club|university|bank|federation)\b", t, re.I):
        return "leader", cs
    if re.search(r"\b(?:severs?|severed|cuts?|breaks? off|breaks?|suspends?) (?:all )?(?:diplomatic |its )?(?:ties|relations)\b", t, re.I) and re.search(r"diplomatic|ties|relations", t, re.I) and not SOFT.search(t) and len(cs) >= 2:
        return "ties", cs
    if re.search(r"\b(?:agree|agrees|agreed|sign|signs|signed|reach|reaches|reached|announces?)\b[^,;]{0,40}\b(?:ceasefires?|truce|armistice|peace (?:deal|agreement|treaty|accord))\b", t, re.I) and not re.search(r"\btrade\b|\bextend", t, re.I) and not SOFT.search(t) and len(cs) >= 2:
        return "peace", cs
    m = re.search(r"\b(?:kills?|killed|leaves?|behead\w*|dead|toll\b.{0,30}?)\D{0,24}?" + NUM, t, re.I) or re.search(NUM + r"\D{0,30}\b(?:killed|dead|die|dies)\b", t, re.I)
    if m and not SOFT.search(t) and not re.search(r"\b(year|years|since|troops lost|raises|revis\w+|missing|ebola|cholera|measles|health ministry|total|in 20\d\d)\b", t, re.I):
        n = int(m.group("n").replace(",", ""))
        if 1900 < n < 2100 and "," not in m.group("n"): n = 0
        natural = re.search(r"\b(quakes?|earthquake|flood\w*|cyclone|hurricane|typhoon|tsunami|landslides?|storm|eruption|volcano|heat ?wave|fire|crash\w*|collapse\w*|crush|sinks|sinking|capsiz\w+|derail\w+)\b", t, re.I)
        if natural and n >= 200: return "disaster", cs
        if not natural and n >= 50 and re.search(r"\b(attack\w*|bomb\w*|gunm[ae]n|shooting|massacre\w*|blast|explosion|militants?|terror\w*|strikes?|behead\w*|boko haram|isis|islamic state)\b", t, re.I): return "attack", cs
    p = attack_pair(t)
    if p and not HEDGE.search(t) and not SPEECH.search(t): return "strike", list(p)
    return None


def event_key(t):
    """"strike:US>CU" when the headline itself reports a strike outside the ongoing wars, so that differently worded reports of it can be merged (same-story.js).
    Reactions, protests and legal opinions about the strike get none: they are their own stories."""
    p = attack_pair(t)
    if not p or any(set(p) == w for w in ONGOING) or re.search(r"\b(violat\w*|broke|illegal\w*|unlawful\w*|unprovoked|evidence|warn\w*|could|would|may|might|if|plans?|threat\w*|success|again|new)\b", t, re.I): return ""
    lead = r"^(?:[\w'’.-]+(?: [\w'’.-]+){0,3} (?:announces?|says?|confirms?|reports?) )?(?:the )?(?:%s)\b" % C[p[0]]
    return f"strike:{p[0]}>{p[1]}" if re.search(lead, t) else ""


def when(a):
    try: return datetime.datetime.fromisoformat((a.get("at") or a.get("seen")).replace("Z", "+00:00"))
    except Exception: return None


def outlets(a):
    names = [s.strip() for s in (a.get("via") or "").split(",") if s.strip()]
    if a.get("src") == "afpost": names.append("AF Post")
    return list(dict.fromkeys(ALIAS.get(n.lower(), n) for n in names))


def rate(names):
    """How solid a story is, by who reported it: two proper newsrooms High, one Good, otherwise Mixed (Disclose.tv, AF Post and partisan or tabloid outlets alone).
    app.js applies the same rule (newsRel) with the SOLID list that build_news.py puts in data/news.js."""
    n = len({x.lower() for x in names if x.lower() in SOLID})
    return "high" if n >= 2 else "good" if n else "mixed"


def load(name, var):
    f = OUT / name
    try: return json.loads(f.read_text("utf-8")[len("window.%s=" % var):].rstrip().rstrip(";"))
    except Exception: return {}


def about(a, isos):
    """Does this item concern the same countries? (all of them, or the only one)"""
    t = a["t"] + " " + (a.get("d") or "")
    have = set(countries(t)) | {p.get("iso") for p in a.get("places") or []}
    return set(isos) <= have


def build(items, wire, old=()):
    """Bombshells, oldest first. `old` is the published list: ids and first-seen times never change once shown."""
    items = sorted((a for a in items if a.get("t") and when(a)), key=when)
    found = []
    seen_pairs = {}                      # (attacker, target) -> last time a headline had it
    for i, a in enumerate(items):
        t, at = a["t"], when(a)
        k = classify(t)
        pair = attack_pair(t)
        if k:
            kind, cs = k
            isos = sorted(set(cs[:2])) or sorted({p["iso"] for p in (a.get("places") or [])[:1]})
            fresh = True
            if kind == "strike":
                last = seen_pairs.get(frozenset(cs))
                if any(set(cs) == w for w in ONGOING): fresh = False
                elif last and not any(x["kind"] == "strike" and x["_isos"] == isos for x in found): fresh = False
            mine = next((x for x in reversed(found) if x["kind"] == kind and x["_isos"] == isos and (at - x["_at"]).total_seconds() < SAME_KIND.get(kind, 72) * 3600), None)
            if fresh and isos and not mine:
                found.append({"kind": kind, "_isos": isos, "_at": at, "_a": a, "_i": i})
        if pair: seen_pairs[frozenset(pair)] = at
    out = []
    for x in found:
        a, at = x["_a"], x["_at"]
        # outlets whose own headline reports the same event in the next hours count as corroboration (reactions to it do not)
        near = [b for b in items[x["_i"]:] if (when(b) - at).total_seconds() <= GATHER * 3600 and (b is a or (classify(b["t"]) or (None,))[0] == x["kind"]) and about(b, x["_isos"])]
        names = list(dict.fromkeys(n for b in [a] + near for n in outlets(b)))
        est = [n for n in names if n.lower() in ESTABLISHED]
        x["url"] = next((b["url"] for b in [a] + near if LINK.match(b["url"]) and set(countries(b["t"])[:1]) <= set(x["_isos"])), a["url"])
        x["names"], x["est"] = est + [n for n in names if n not in est], est
        if len(names) < 2 or not est: x["why"] = "one outlet only" if len(names) < 2 else "no established outlet"; out.append(x); continue
        prev = next((y for y in reversed(out) if not y.get("why") and set(y["_isos"]) & set(x["_isos"]) and (at - y["_at"]).total_seconds() < COOLDOWN * 3600), None)
        if prev: x["why"] = f"same story as {prev['_a']['t'][:50]!r}"
        out.append(x)
    alerts = []
    for x in out:
        if x.get("why"): continue
        a = x["_a"]
        w = next((r for r in wire if abs((datetime.date.fromisoformat(r["d"]) - x["_at"].date()).days) <= 1 and set(x["_isos"]) <= set(countries((r.get("blufS") or "") + " " + r["bluf"].title()))), None)
        alerts.append({"id": hashlib.sha1((x["kind"] + ",".join(x["_isos"]) + x["_at"].strftime("%Y-%m-%d")).encode()).hexdigest()[:10], "kind": x["kind"], "label": KINDS[x["kind"]],
                       "t": a["t"], "d": a.get("d") or "", "at": x["_at"].strftime("%Y-%m-%dT%H:%M:%SZ"), "url": x["url"], "key": a.get("key") or a["url"], "img": a.get("img") or "",
                       "places": [{k: p[k] for k in ("iso", "name", "lat", "lng") if k in p} for p in (a.get("places") or [])[:2]], "loc": a.get("loc"), "isos": x["_isos"],
                       "outlets": x["names"][:6], "n": len(x["names"]), "rel": rate(x["names"]), "wire": bool(w)})
    for r in wire:
        if re.search(r"flash|immediate", r.get("prio") or "", re.I):
            it = (r.get("items") or [{}])[0]
            alerts.append({"id": "w" + r["d"] + r.get("z", ""), "kind": "wire", "label": "S2 Wire · " + r["prio"].title(), "t": r.get("blufS") or r["bluf"], "d": "", "at": f"{r['d']}T{r['z'][:2]}:{r['z'][2:]}:00Z",
                           "url": r["url"], "key": "", "img": "", "places": [{"iso": it.get("iso"), "name": it.get("place"), "lat": it["lat"], "lng": it["lng"]}] if it.get("lat") is not None else [], "loc": it.get("loc"),
                           "isos": [it["iso"]] if it.get("iso") else [], "outlets": ["S2 Underground"], "n": 1, "rel": "good", "wire": True})
    # what was published stays as published (headline, id, time); only the corroboration grows
    by = {a["id"]: a for a in old}
    for a in alerts:
        o = by.get(a["id"])
        by[a["id"]] = {**a, **{k: o[k] for k in ("t", "d", "at", "url", "key", "img", "places", "seen") if k in o}} if o else a
    return sorted(by.values(), key=lambda a: a["at"], reverse=True), out


def main():
    news, wire = load("news.js", "GEO_NEWS").get("items") or [], load("wire.js", "GEO_WIRE").get("reports") or []
    if "--backtest" in sys.argv:
        al, all_ = build(news, wire)
        for a in al: print("ALERT ", a["at"][:16], a["kind"], a["rel"], a["isos"], a["t"], "|", ", ".join(a["outlets"]))
        for x in all_:
            if x.get("why"): print("  skip", x["_at"].strftime("%m-%d %H:%M"), x["kind"], x["_a"]["t"][:100], "→", x["why"])
        return
    f = OUT / "alerts.json"
    try: old = json.loads(f.read_text("utf-8"))["alerts"]
    except Exception: old = []
    now = datetime.datetime.now(datetime.timezone.utc)
    al, all_ = build(news, wire, old)
    cutoff = (now - datetime.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    al = [{**a, "seen": a.get("seen") or now.strftime("%Y-%m-%dT%H:%M:%SZ")} for a in al if a["at"][:10] >= cutoff]
    if al != old or not f.exists():
        f.write_text(json.dumps({"alerts": al}, ensure_ascii=False, indent=1) + "\n", "utf-8")
    (OUT / "alerts_debug.txt").write_text("\n".join([f"{len(al)} bombshells in {KEEP_DAYS} days"] + [f"held back: {x['_a']['t'][:110]} ({x['why']})" for x in all_ if x.get("why")][-40:]) + "\n", "utf-8")


if __name__ == "__main__":
    main()
