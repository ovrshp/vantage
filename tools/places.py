#!/usr/bin/env python3
"""Where exactly did it happen? One pin per story, and only when the source itself names an exact place.

exact(texts, isos) -> {"n": name, "lat", "lng", "iso", "t": "site" | "town"} or None

  site  a named airport, air base, port, nuclear plant or other listed site (tools/sites.json)
  town  a town the source names as the scene, small enough that its centre is where it happened
A country, a region, a capital or a big city is never an exact place: the story stays in the feeds without a pin.
Both need a sentence that says something physically happened there, so talks, speeches and statements get no pin.
"""
import datetime, json, re, unicodedata
from pathlib import Path

TOWN_MAX = 100_000      # people; the centre of a bigger city says too little about where in it something happened
TOWN_MIN = 1_000
YEAR = datetime.date.today().year

EVENT = re.compile(r"\b(air ?strikes?|strikes?|struck|hits?|hitting|attack(?:s|ed|ing)?|explo\w+|blasts?|bomb(?:s|ed|ing|ings)?|shell(?:s|ed|ing)|kill(?:s|ed|ing)?|dead|dies|died|crash\w*|collid\w+|collision|fires?|blaze|burn\w*|shoot\w*|shot|gunm[ae]n|"
                   r"stabb\w+|missiles?|drones?|seiz(?:es?|ed|ing)|captur\w+|quakes?|earthquake|flood\w*|landslides?|collaps\w+|derail\w+|s[aiu]nk\w*|capsiz\w+|raid(?:s|ed)?|evacuat\w+|blackout|damag\w+|destroy\w*|wound\w+|injur\w+|riots?|clash\w*|"
                   r"ambush\w*|hostages?|massacre\w*|intercept\w*|land(?:s|ed) at|runway|taxiway|gunfire|erupt\w*|sabotag\w+|arson)\b", re.I)
# the sentence is about words or plans, or uses an event word for something else
TALK = re.compile(r"\b(talks?|summit|conference|speech|speaking|told reporters|interview|court|trial|sentenc\w+|elections?|voters?|rally|visit(?:s|ed|ing)?|meeting|anniversary|commemorat\w+|exercis\w+|drills?|would|could|may|might|plans? to|threat\w*|warn\w*|budget|strike action|on strike|hunger strike|workers|trade deal|market|strikes? down|struck down|calls? for|called for|releases? footage|for (?:an? )?attacks?|oppos\w+|arrests? .* over|years? (?:after|ago|since|on from)|last year)\b", re.I)
PAST = re.compile(r"\b(?:19|20)\d\d\b")      # a year in the sentence usually means an old event

W = r"[A-Z][\w'’-]*"
NAME = rf"(?:{W})(?:[ -](?:(?:al|el|of|de|da|del|di|as|ash|an|ar|ad|az)[ -])?{W}){{0,4}}"
KIND = {"airport": r"(?:[Ii]nternational )?(?:[Aa]irport|[Aa]irfield)", "base": r"(?:[Aa]ir ?[Bb]ase|[Aa]ir [Ff]orce [Bb]ase|[Aa]irbase|[Nn]aval [Aa]ir [Ss]tation|[Mm]ilitary [Bb]ase|[Aa]irfield)",
        "port": r"(?:(?:[Oo]il |[Cc]ontainer |[Ss]ea ?)?(?:[Pp]ort|[Hh]arbou?r|[Tt]erminal))", "nuclear": r"(?:[Nn]uclear (?:[Pp]ower )?(?:[Pp]lant|[Ss]tation|[Ff]acility|[Ss]ite)|[Pp]ower [Pp]lant|NPP)"}
SITE_RX = [(k, re.compile(rf"\b({NAME})(?:'s|’s)? {rx}\b")) for k, rx in KIND.items()] + [(k, re.compile(rf"\b{rx} (?:of|in|at) (?:{W}(?:'s|’s) )?({NAME})")) for k, rx in KIND.items()]
SHOW = {"airport": "Airport", "base": "Air Base", "port": "port", "nuclear": "nuclear plant"}
# "in Yemen's Mocha", "near the town of X", "in the eastern city of X", "struck X"
TOWN_RX = re.compile(rf"\b(?:in|near|outside|at|hits?|struck|strikes?|off|bombed|shelled|(?:strikes?|attacks?|raids?|assault|shelling) on)\s+(?:the\s+)?(?:(?:[\w-]+\s+){{0,3}}(?:town|city|village|port|settlement|suburb|municipality|community)\s+of\s+|(?:{W}\s)?{W}(?:'s|’s)\s+(?:(?:[a-z-]+\s+){{0,3}}(?:town|city|village|port)\s+(?:of\s+)?)?|(?:[a-z-]+\s+){{0,2}}(?:town|city|village)\s+)?({NAME})")


def fold(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode() if s.isascii() is False else s
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9' ]+", " ", s.lower().replace("’", "'"))).strip()


def sentences(t):
    return [s for s in re.split(r"(?<=[.!?])\s+(?=[A-Z\"“])|\n+", t or "") if s.strip()]


class Places:
    def __init__(self):
        import geonamescache
        gc = geonamescache.GeonamesCache(min_city_population=1000)
        big = geonamescache.GeonamesCache(min_city_population=15000)
        self.sites, self.alone = {}, []
        for n, lat, lng, iso, kind, rank in json.loads(Path(__file__).with_name("sites.json").read_text("utf-8")):
            self.sites.setdefault((kind if kind != "alone" else "alone", n), []).append((rank, iso, lat, lng))
        self.alone = [(re.compile(r"\b%s\b" % re.escape(n).replace(r"\ ", r"[\s-]+"), re.I), n, v[0]) for (k, n), v in self.sites.items() if k == "alone"]
        self.countries = {fold(c["name"]) for c in gc.get_countries().values()} | {"gaza", "west bank", "crimea", "kashmir", "kurdistan", "america", "england", "scotland", "wales",
                          "hormuz", "strait", "gulf", "north", "south", "east", "west", "central"}
        caps = {(iso, fold(c.get("capital") or "")) for iso, c in gc.get_countries().items()}
        self.towns, self.large = {}, set()
        for c in gc.get_cities().values():
            pop = int(c["population"])
            names = {c["name"]} | ({a for a in c["alternatenames"] if a.isascii() and len(a) > 3 and a[:1].isupper() and not a.isupper()})
            for nm in names:
                k = fold(nm)
                if len(k) < 4 or k in self.countries: continue
                if pop >= TOWN_MAX or (c["countrycode"], fold(c["name"])) in caps: self.large.add((k, c["countrycode"])); continue
                if pop >= TOWN_MIN: self.towns.setdefault(k, []).append((pop, nm == c["name"], c))
        self.big = {"kherson", "mariupol", "luhansk", "donetsk"} | {fold(c["name"]) for c in big.get_cities().values() if int(c["population"]) >= 400_000}       # the war has emptied some cities; they are still big places
        self.states = {fold(s["name"]): s["code"] for s in gc.get_us_states().values()}

    def _strip(self, name):
        """Yemen's Mocha -> Mocha; the longest tail of the name that is a known place is tried first."""
        w = re.split(r"\s+", re.sub(r"^.*?(?:'s|’s)\s+", "", name) if re.search(r"(?:'s|’s)\s+\S", name) else name)
        return [" ".join(w[i:]) for i in range(len(w))]

    def site(self, s, isos):
        for rx, n, (rank, iso, lat, lng) in self.alone:
            m = rx.search(s)
            if m: return {"n": m.group(0), "lat": lat, "lng": lng, "iso": iso, "t": "site"}
        for kind, rx in SITE_RX:
            for m in rx.finditer(s):
                for nm in self._strip(m.group(1)):
                    k = re.sub(r"\b(international|intl)\b", "", fold(nm)).strip()
                    k = re.sub(r"'s$", "", k)
                    c = sorted((x for x in self.sites.get((kind, k), []) if not isos or x[1] in isos), reverse=True)
                    if not c or (not isos and len({x[1] for x in c}) > 1): continue
                    _, iso, lat, lng = c[0]
                    pre = re.sub(r"(?:'s|’s)$", "", nm)
                    lab = ("Port of " + pre) if kind == "port" else pre + (" " if "nternational" not in pre else " ") + SHOW[kind]
                    return {"n": lab.replace("International Airport", "Airport"), "lat": lat, "lng": lng, "iso": iso, "t": "site"}
        return None

    def town(self, s, isos, states, whole):
        for m in TOWN_RX.finditer(s):
            words = m.group(1).split()
            for j in range(len(words), 0, -1):          # the longest known name wins: "Khan Younis", not "Khan"
                nm = re.sub(r"(?:'s|’s)$", "", " ".join(words[:j])); k = fold(nm)
                if k in self.countries or k in self.states or k in self.big or any((k, i) in self.large for i in isos): break
                c = [x for x in self.towns.get(k, []) if x[2]["countrycode"] in isos and (x[2]["countrycode"] != "US" or x[2]["admin1code"] in states)]
                if not c: continue
                pop, _, t = max(c, key=lambda x: (x[1], x[0]))
                after = s[m.start(1) + len(nm):][:24]
                if re.search(r"\b%s(?:'s|’s)?\s+(?:\w+\s+)?(?:region|province|governorate|oblast|state|county|district|coast|strait|sea|desert|mountains)\b" % re.escape(nm), whole, re.I): break      # the region, not the town
                if re.match(r"\s+[A-Z][a-z]+", after) and j == len(words): break       # part of a longer name
                return {"n": nm, "lat": round(float(t["latitude"]), 4), "lng": round(float(t["longitude"]), 4), "iso": t["countrycode"], "t": "town"}
        return None

    def exact(self, texts, isos, lead=2):
        """texts: the headline, then the summary, of which only the first `lead` sentences are about the event itself."""
        isos = {i for i in isos if i}
        S = [s for i, t in enumerate(texts) for s in sentences(t)[:lead if i else None]]
        states = {code for name, code in self.states.items() if re.search(r"\b%s\b" % re.escape(name), fold(" ".join(S)))}
        if not S or TALK.search(S[0]) or PAST.search(re.sub(str(YEAR), "", S[0])): return None        # the headline itself is about words, plans or an old event
        good = [s for s in S if EVENT.search(s) and not TALK.search(s) and not PAST.search(re.sub(str(YEAR), "", s))]
        for s in good:
            p = self.site(s, isos)
            if p: return p
        for s in good:
            p = self.town(s, isos, states, " ".join(S))
            if p: return p
        return None
