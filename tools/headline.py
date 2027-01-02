#!/usr/bin/env python3
"""Which news stories are big enough for the map, the briefing and the front page? The rest live in the News tab.

mark(items, alert_keys) sets "top": 1 on at most PER_DAY stories a day, the weightiest first, and removes it from the others.
A story counts for what happened, not for who commented on it: attacks and disasters by their toll, moves between states,
wars, ceasefires, leaders falling. Reactions, opinions, studies, trials and party politics stay out.
Check changes with: python3 tools/headline.py   (prints what would be shown, day by day)
"""
import datetime, json, re, sys
from pathlib import Path

PER_DAY, LEAST = 6, 4
# Pavle, 2 Jan 2027: no wildfires "for the time being". A fire lit by an attack is still an attack. They stay readable in the News tab.
WILDFIRES = False
WILD = re.compile(r"\b(?:wild|bush|forest) ?fires?\b", re.I)

WORDS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split())}
NUM = r"(\d{1,3}(?:,\d{3})+|\d+|" + "|".join(WORDS) + r"|dozens|scores|hundreds|thousands)"
KILL = [re.compile(p, re.I) for p in (
    rf"\bkill(?:s|ed|ing)?(?: at least| more than| over| nearly| about| some)? {NUM}\b", rf"\b{NUM}(?: [\w'’-]+){{0,4}}? (?:are |were |been )?(?:killed|dead|die[sd]?|behead\w*|massacred)\b",
    rf"\b(?:dead|deaths?|toll)(?: \w+){{0,3}}? {NUM}\b", rf"\b(?:behead|massacre|execute)s?(?: at least| more than)? {NUM}\b", rf"\bleaves?(?: at least)? {NUM} dead\b")]

# (points, pattern) on the headline; the highest one counts
MOVES = [
    (8, r"\b(declares? war|invades?|invaded|invasion begins|coup|assassinat\w+|nuclear (?:test|strike|weapon used|attack)|martial law)\b"),
    (7, r"\b(sever(?:s|ed)?|cuts?|breaks? off) (?:all )?(?:diplomatic )?(?:ties|relations)\b"),
    (6, r"\b(ceasefire|truce|peace (?:deal|agreement|treaty))\b.*\b(agree\w*|sign\w*|takes? effect|begins?|announc\w+|collaps\w+|ends?)\b|\b(agree\w*|sign\w*|announc\w+)\b.*\b(ceasefires?|truce|peace (?:deal|agreement|treaty))\b"),
    (6, r"\b(president|prime minister|chancellor|supreme leader|king|pope)\b.*\b(resigns?|ousted|dies|killed|flees|impeached|arrested|overthrown)\b"),
    (5, r"\b(shoots?|shot|downs?|downed) (?:down )?(?:an? |the )?(?:[\w-]+ ){0,3}(?:jet|aircraft|plane|fighter|bomber|helicopter|drone)s?\b"),
    (5, r"\b(tankers?|carriers?|vessels?|(?:cargo |war)?ships?|frigate|destroyer|submarine|tug)\b.*\b(hits?|struck|sinks?|sunk|seiz\w+|explod\w*|mines?|fire)\b|\b(hits?|strikes?|struck|sinks?|seiz\w+|attack\w*)\b.*\b(tankers?|vessels?|ships?|port)\b"),
    (5, r"\b(emergency|emergency meeting)\b.*\bsecurity council\b|\bsecurity council\b.*\bemergency\b|\bstate of emergency\b|\bmobili[sz]\w+\b|\bdeploys? (?:the )?(?:army|troops)\b"),
    (5, r"\bairspace\b.*\b(missile|drones?|violat\w+)\b|\b(missile|drones?)\b.*\bairspace\b|\bstrikes?\b.*\b(plant|refinery|bridge|air ?base|airport|pipeline|power (?:grid|station))\b"),
    (4, r"\b(air ?strikes?|strikes?|struck|attacks?|attacked|bomb(?:s|ed|ing)|missiles?|drones?|rockets?|explosions?|blasts?|clashes)\b"),
    (4, r"\b(earthquake|hurricane|typhoon|tsunami|eruption|wildfires?|floods?|storm|collaps\w+|crash\w*|collid\w*|derail\w+|blackout)\b"),
    (4, r"\b(prisoner swap|swap \d+ prisoners|hostages? (?:freed|released)|extends? ban|sanctions? on|imposes? sanctions|blockade|closes? (?:border|airspace|strait))\b"),
    (4, r"\b(signs?|passes|approves?)\b.*\b(law|treaty|bill|deal)\b|\bwins? (?:the )?(?:presidential )?election\b|\b(?:elected|sworn in as) (?:president|prime minister|chancellor)\b"),
    (3, r"\b(hack\w*|breach\w*|cyber ?attack|stole|outage)\b"),
]
MOVES = [(p, re.compile(rx, re.I)) for p, rx in MOVES]
# words about an event rather than the event
TALK = re.compile(r"\b(condemns?|denounces?|urges?|backs?|refuses?|defends?|praises?|slams?|warns?|calls?|accuses?|reacts?|demands?|vows?|voices?|questions?|protests?|celebrat\w+|threatens?|considers?|weighs?|may|might|could|would|if|plans? to|prepar\w+|to (?:hold|meet|visit|host)|"
                  r"expects?|fears?|rules? out|raises? doubts?|scrutiny|draws attention|offers? to|warned|downplays?|declines?|planning|seeks?|commemorat\w+|mourning|mourns?|reconstructs?|assess\w*|cancell?ed|detains?|threats?|siege|not yet|decades?|responds?|says? (?:it )?(?:was|were|will|cannot|did|does|there|is|he|she|they|trump|cuba|iran|taiwan)|tells?|told|asked|solidarity|legal experts|international law|impeach|footage|reportedly|claims? responsibility for \d{4})\b", re.I)
SMALL = re.compile(r"\b(stud(?:y|ies)|flaws?|vulnerabilit\w+|report finds|survey|poll|experts?|analysis|analysts?|trial|court|judge|lawsuit|sentenced|charged|indict\w+|convicted|arrest\w*|suspect|inmates?|executes? \w+ (?:death|inmates?)|bets?|concert|college|sports?|football|celebrit\w+|actor|singer|flight to|not credible|hoax|"
                   r"anniversary|\d+(?:st|nd|rd|th) birthday|years? (?:ago|since|after)|in 20[0-2]\d|this year|deadliest year|record|robots?|bitcoin|crypto\w*|stocks?|shares|democrats?|republicans?|gop|senators?|schumer|jeffries|governor|mayor)\b", re.I)
IDIOM = re.compile(r"\b(?:strikes? (?:an? )?(?:\w+ )?deals?|(?:nationwide|general|hunger|labou?r|doctors'?|workers'?) strikes?|strike action|on strike|trade truce|oil holds?.*|two-day rally|supply risks?)\b", re.I)
CRIME = re.compile(r"\b(shooting|stabb\w+|gunman|gunmen|police officer|mall|school|car ramming)\b", re.I)

ATTACK = re.compile(r"\b(air ?strikes?|strikes|struck|attack\w*|bomb\w*|missiles?|drones?|rockets?|shelling|arson)\b", re.I)


def toll(t):
    best = 0
    for rx in KILL:
        for m in rx.finditer(t):
            w = m.group(1).lower().replace(",", "")
            n = {"dozens": 24, "scores": 40, "hundreds": 200, "thousands": 2000}.get(w) or WORDS.get(w) or (int(w) if w.isdigit() else 0)
            if not (1900 < n < 2100): best = max(best, n)
    return best


def score(a, solid, alerted):
    t = IDIOM.sub(" ", a["t"])
    if a.get("key") in alerted or a.get("url") in alerted: return 20.0
    if not WILDFIRES and WILD.search(t) and not ATTACK.search(t): return 0.0
    k, move = toll(t), max([p for p, rx in MOVES if rx.search(t)] or [0])
    if not k and not move: return 0.0
    n = len({o.lower() for o in a.get("o") or []} & solid)
    s = move + (5 if k >= 100 else 4 if k >= 50 else 3 if k >= 20 else 2 if k >= 10 else 1 if k >= 5 else 0) + (1 if n >= 2 else 0 if n else -3) + (3 if a.get("ev") else 0)
    if TALK.search(t): s -= 4
    if SMALL.search(t): s -= 4
    if CRIME.search(t) and k < 5: s -= 3                     # one crime is local news unless many died
    if k and k < 3 and move <= 4: s -= 1
    return s


STOP = set("a an the of in on at to for from by with and or as is are was were be been its his her their after over amid into near says say said us".split())
def toks(t): return {re.sub(r"(ing|ed|es|s)$", "", w) for w in re.findall(r"[a-z0-9]+", t.lower()) if w not in STOP and len(w) > 2}


def mark(items, alerted=(), solid=()):
    solid, alerted, days, changed = set(solid), set(alerted), {}, 0
    for a in items: days.setdefault((a.get("at") or a["seen"])[:10], []).append(a)
    for L in days.values():
        took = []
        for s, a in sorted(((score(a, solid, alerted), a) for a in L), key=lambda p: -p[0]):
            T = toks(a["t"]); twin = any(len(T & U) >= .5 * min(len(T), len(U)) for U in took)      # a second report of one event does not use up a place
            top = 1 if s >= LEAST and (len(took) < PER_DAY or twin or s >= 20) else 0
            if top and not twin: took.append(T)
            if bool(a.get("top")) != bool(top): changed += 1
            if top: a["top"] = 1
            else: a.pop("top", None)
    return changed


if __name__ == "__main__":
    D = Path(__file__).resolve().parent.parent / "data"
    N = json.loads((D / "news.js").read_text("utf-8").split("=", 1)[1].rstrip().rstrip(";"))
    al = json.loads((D / "alerts.json").read_text("utf-8"))["alerts"]
    mark(N["items"], {a.get("key") for a in al}, N["solid"])
    day, tops = "", [a for a in N["items"] if a.get("top")]
    for a in tops:
        d = (a.get("at") or a["seen"])[:10]
        if d != day: print("\n" + d); day = d
        print(f"  {score(a, set(N['solid']), {x.get('key') for x in al}):5.1f} {'PIN' if a.get('loc') else '   '} {a['t'][:120]}")
    print(f"\n{len(tops)} of {len(N['items'])} stories, {sum(1 for a in tops if a.get('loc'))} with a pin")
