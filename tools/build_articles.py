#!/usr/bin/env python3
"""News tab: whole articles, only from publishers whose licence lets others republish them.

Writes ../data/articles.json (the list) and ../data/articles/<id>.json (one article's text each, fetched when it is opened).
Every other publisher stays a headline, the publisher's own short description and a link.

What each licence asks, and how it is met:
  Meduza              CC BY 4.0, coverage of the war in Ukraine only, no photographs -> WAR filter
  The Conversation    CC BY-ND: words unchanged, author and link shown, view counter kept, never "systematically all" -> topic filter and a daily cap
  Democracy Now!      CC BY-NC-ND 3.0 US: words unchanged, credited, non-commercial
  US State Department, White House: US government works, public domain
Not used on purpose: ProPublica (forbids automated republishing), the Guardian (needs a key, and text may not be kept for more than 24 hours),
UN News (allowed with credit, but the UN has to be told first), The New Humanitarian (licence allows it, but its site refuses automated requests).
Pictures and embeds are never copied: none of these licences covers them.
"""
import concurrent.futures, datetime, email.utils, hashlib, html, json, re, time, urllib.parse, urllib.request, urllib.robotparser
from html.parser import HTMLParser
from pathlib import Path
from build_news import build_gazetteer, importance, locate

OUT = Path(__file__).resolve().parent.parent / "data"
DIR = OUT / "articles"
UA = {"User-Agent": "Mozilla/5.0 (compatible; VantageNewsBot/1.0; +https://ovrshp.github.io/vantage/)"}
NOW = datetime.datetime.now(datetime.timezone.utc)
V = 3              # raise it when the parsing changes, so articles still in a feed are read again
KEEP_DAYS = 14
log = []

WAR = re.compile(r"\bUkrain|\bKyiv\b|\bZelensky|\bDonbas|\bDonetsk|\bLuhansk|\bKharkiv|\bOdes[as]a?\b|\bKherson|\bZaporizh|\bCrimea|front ?line", re.I)
CEREMONY = re.compile(r"Presidential Message|Christmas|Birthday|Anniversary|Pledge|Melania|National .* (Day|Week|Month)|National Day|signed into law", re.I)
CC = "https://creativecommons.org/licenses/"
PUBS = {
    "meduza": {"name": "Meduza", "lic": "CC BY 4.0", "licu": CC + "by/4.0/", "feeds": ["https://meduza.io/rss/en/all"], "days": 14, "cap": 40},
    "conversation": {"name": "The Conversation", "lic": "CC BY-ND 4.0", "licu": CC + "by-nd/4.0/", "days": 14, "cap": 30, "daily": 4,
                     "feeds": ["https://theconversation.com/global/articles.atom", "https://theconversation.com/us/politics/articles.atom", "https://theconversation.com/uk/politics/articles.atom"]},
    "democracynow": {"name": "Democracy Now!", "lic": "CC BY-NC-ND 3.0 US", "licu": CC + "by-nc-nd/3.0/us/", "feeds": ["https://www.democracynow.org/democracynow.rss"], "days": 7, "cap": 70},
    "state": {"name": "US State Department", "lic": "Public domain", "licu": "https://www.state.gov/copyright-information/", "feeds": ["https://www.state.gov/rss-feed/press-releases/feed/"], "days": 14, "cap": 20},
    "whitehouse": {"name": "White House", "lic": "Public domain", "licu": "https://www.whitehouse.gov/copyright/", "days": 14, "cap": 20,
                   "feeds": ["https://www.whitehouse.gov/presidential-actions/feed/", "https://www.whitehouse.gov/briefings-statements/feed/"]},
}


def get(url, timeout=30):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read(8_000_000).decode("utf-8", "replace")


ROBOTS = {}
def allowed(url):
    host = "https://" + urllib.parse.urlsplit(url).netloc
    if host not in ROBOTS:
        rp = urllib.robotparser.RobotFileParser()
        try: rp.parse(get(host + "/robots.txt").splitlines())
        except Exception: rp.parse([])
        ROBOTS[host] = rp
    return ROBOTS[host].can_fetch("VantageNewsBot", url)


# ---------- HTML -> plain blocks: [kind, [text | [text, link], ...]] with kind p (paragraph), h (heading), q (quote), l (list item) ----------
BLOCK = {"p": "p", "h1": "h", "h2": "h", "h3": "h", "h4": "h", "h5": "h", "blockquote": "q", "li": "l", "div": "p", "section": "p", "td": "p", "figcaption": None}
SKIP = {"figure", "script", "style", "iframe", "svg", "form", "button", "noscript", "video", "audio", "nav", "aside"}
VOID = {"img", "br", "hr", "input", "meta", "link", "source", "wbr", "area", "col", "embed", "param", "track", "base"}


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.cur, self.kind, self.stack, self.skip, self.href, self.counter = [], [], "p", [], 0, None, ""

    def flush(self):
        seg = []
        for t, u in self.cur:
            if seg and seg[-1][1] == u: seg[-1][0] += t
            else: seg.append([t, u])
        for i, s in enumerate(seg):
            s[0] = re.sub(r"\s+", " ", s[0])
        if seg:
            seg[0][0] = seg[0][0].lstrip(); seg[-1][0] = seg[-1][0].rstrip()
        seg = [s for s in seg if s[0]]
        if any(re.search(r"\w", s[0]) for s in seg):
            self.out.append([self.kind, [[t, u] if u else t for t, u in seg]])
        self.cur = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "img":
            src = a.get("src") or ""
            # the publisher's own view counter: the licence asks for it to stay
            if re.match(r"https://(counter\.theconversation\.com)/", src) and (a.get("width") in ("1", "1px") or "count" in src or "pixel" in src or "track" in src):
                self.counter = src
            return
        if tag == "br" and not self.skip:
            self.cur.append([" ", self.href]); return
        if tag in VOID: return
        if tag in SKIP or self.skip:
            self.skip += 1; self.stack.append(tag); return
        self.stack.append(tag)
        if BLOCK.get(tag):
            self.flush(); self.kind = "q" if tag == "p" and "blockquote" in self.stack else "l" if tag in ("p", "div") and "li" in self.stack else BLOCK[tag]
        elif tag == "a":
            u = (a.get("href") or "").strip()
            self.href = u if re.match(r"https?://", u) else None

    def handle_endtag(self, tag):
        if tag in VOID or tag not in self.stack: return
        while self.stack:
            t = self.stack.pop()
            if self.skip: self.skip -= 1
            elif t == "a": self.href = None
            elif BLOCK.get(t): self.flush(); self.kind = "p"
            if t == tag: break

    def handle_data(self, d):
        if not self.skip and d: self.cur.append([d, self.href])


def blocks(h):
    p = Blocks(); p.feed(h); p.close(); p.flush()
    return p.out, p.counter


text = lambda b: "".join(s if isinstance(s, str) else s[0] for s in b[1])
clean = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(s or "")))).strip()


def short(s, n=260):
    return s if len(s) <= n else s[:n - 1].rsplit(" ", 1)[0] + "…"


def unshout(t):
    """The White House files some titles in capitals."""
    if t != t.upper(): return t
    small = {"a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "with"}
    return " ".join(w if re.search(r"\d|\.", w) else w.lower() if i and w.lower() in small else w.capitalize() for i, w in enumerate(t.split()))


def entries(x):
    """RSS items and Atom entries, read by pattern: several of these feeds are not valid XML."""
    un = lambda s: s[9:-3] if s.startswith("<![CDATA[") else html.unescape(s)
    for it in re.findall(r"<(?:item|entry)\b.*?</(?:item|entry)>", x, re.S):
        g = lambda k: un((re.search(r"<%s\b[^>]*>\s*(.*?)\s*</%s>" % (k, k), it, re.S) or [None, ""])[1].strip())
        link = g("link") or (re.search(r'<link[^>]+rel="alternate"[^>]+href="([^"]+)"', it) or [None, ""])[1]
        when, at = g("pubDate") or g("published"), None
        for f in (email.utils.parsedate_to_datetime, lambda s: datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))):
            try: at = f(when).astimezone(datetime.timezone.utc); break
            except Exception: pass
        author = clean((re.search(r"<author>\s*<name>(.*?)</name>", it, re.S) or [None, ""])[1]) or clean(g("dc:creator"))
        if link and at:
            yield {"t": clean(g("title")), "u": html.unescape(link).replace("http://", "https://"), "at": min(at, NOW), "by": author, "d": clean(g("description") or g("summary")),
                   "body": g("content:encoded") or g("content") or "", "guid": g("guid")}


def div(page, opening):
    """The inside of the first <div> that matches, up to its own closing tag."""
    m = re.search(opening, page); depth = 1
    for t in re.finditer(r"<(/?)div\b[^>]*>", page[m.end():]) if m else ():
        depth += -1 if t[1] else 1
        if not depth: return page[m.end():m.end() + t.start()]
    return ""


def daily(e):
    """Democracy Now!'s daily headlines are a dozen separate short stories on one page: each becomes an article of its own."""
    page = get(e["u"]) if allowed(e["u"]) else ""
    for m in re.finditer(r'<div class="headline" id="([\w-]+)">', page):
        one = div(page[m.start():], r'<div class="headline"[^>]*>')
        t = re.search(r"<h[1-4][^>]*>(.*?)</h[1-4]>", one, re.S); body = div(one, r'<div class="headline_summary"[^>]*>')
        if t and body: yield {**e, "t": clean(t[1]), "u": e["u"] + "/" + m[1], "d": "", "body": body, "daily": True}


def read(pub, e):
    """(blocks, counter, is the text whole?) for one feed entry, or None to leave it out."""
    about = e["t"] + " " + e["d"]
    bl, px = blocks(e["body"])
    if pub == "meduza":
        body = " ".join(text(b) for b in bl)
        if not (WAR.search(about) or len(WAR.findall(body)) >= 3): return None
        return bl, "", True
    if pub == "conversation":
        # a public-interest topic, a counter to keep, and a named author
        if importance(about) < 3 or not px or not e["by"]: return None
        return bl, px, True
    if pub == "democracynow":
        # the feed only carries the introduction; the page has the transcript
        if e.get("daily"): return bl, "", True
        intro, page = bl, get(e["u"]) if allowed(e["u"]) else ""
        script = blocks(div(page, r'<div[^>]+itemprop="transcript"[^>]*>'))[0]
        script = [b for b in script if not re.match(r"(This is a rush transcript|Transcript$|Related Story)", text(b))]
        return intro + ([["h", ["Transcript"]]] + script if script else []), "", bool(script)
    if pub in ("state", "whitehouse"):
        # page furniture around the text: the section name, the title again, who and when (shown above the text already), the feed's own footer
        skip = re.compile(r"(Presidential Actions|Briefings & Statements|Releases|Press Statement|Media Note|Readout|Remarks|Fact Sheets?|[A-Z][a-z]+ \d{1,2}, 20\d\d)$|The post .* appeared first on", re.I)
        who = re.sub(r"\W", "", e["by"]).lower()
        bl = [b for i, b in enumerate(bl) if not (clean(e["t"]).lower() == text(b).lower() or (skip.match(text(b)) and (i < 6 or i > len(bl) - 3)) or (i < 6 and who and re.sub(r"\W", "", text(b)).lower() == who))]
        return bl, "", True
    return None


def main():
    DIR.mkdir(parents=True, exist_ok=True)
    f = OUT / "articles.json"
    try: old = {a["id"]: a for a in json.loads(f.read_text("utf-8"))["items"]}
    except Exception: old = {}
    names, pos, city, states = build_gazetteer()

    def fetch(job):
        try: return job[0], job[1], get(job[1])
        except Exception as e: return job[0], job[1], e
    new = 0
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        pages = list(ex.map(fetch, [(p, u) for p, c in PUBS.items() for u in c["feeds"]]))
    for pub, u, x in pages:
        if isinstance(x, Exception): log.append(f"{pub} {u}: {x!r}"); continue
        n = kept = 0
        feed = list(entries(x)); days = [e for e in feed if re.search(r"democracynow\.org/[\d/]+/headlines$", e["u"])]
        if days:
            feed = [e for e in feed if e not in days]
            for e in days:
                if any(a["u"].startswith(e["u"] + "/") and a.get("v") == V for a in old.values()): continue
                try: feed += daily(e)
                except Exception as err: log.append(f"{pub} {e['u']}: {err!r}")
        for e in feed:
            n += 1; i = pub[:3] + hashlib.sha1(e["u"].encode()).hexdigest()[:10]
            if e["at"] < NOW - datetime.timedelta(days=PUBS[pub]["days"]) or (i in old and old[i].get("v") == V): continue
            if e.get("daily") and importance(e["t"] + " " + clean(e["body"])[:200]) < 1.5: continue
            if pub in ("state", "whitehouse") and (CEREMONY.search(e["t"]) or importance(e["t"] + " " + e["d"][:200]) < 1.5): continue
            if pub == "state": e["by"] = re.sub(r"([a-z])(Office of)", r"\1, \2", e["by"])
            if pub == "whitehouse": e["by"], e["t"] = "", unshout(e["t"])
            day = e["at"].strftime("%Y-%m-%d")
            if PUBS[pub].get("daily") and sum(a["pub"] == pub and a["at"][:10] == day for a in old.values()) >= PUBS[pub]["daily"]: continue
            try: r = read(pub, e)
            except Exception as err: log.append(f"{pub} {e['u']}: {err!r}"); continue
            if not r or not r[0]: continue
            bl, px, whole = r; words = sum(len(text(b).split()) for b in bl)
            if words < 40: continue
            d = e["d"] if len(e["d"]) > 40 and pub not in ("state", "whitehouse") else next((text(b) for b in bl if b[0] == "p" and len(text(b)) > 60), "")
            old[i] = {"id": i, "pub": pub, "t": e["t"], "d": short(d), "u": e["u"], "at": e["at"].strftime("%Y-%m-%dT%H:%M:%SZ"), "by": short(e["by"], 160), "w": words, "whole": whole,
                      "places": [p["name"] for p in locate(e["t"] + " " + d, names, pos, city, states)][:3], "v": V}
            (DIR / f"{i}.json").write_text(json.dumps({"b": bl, **({"px": px} if px else {})}, ensure_ascii=False, separators=(",", ":")), "utf-8")
            new += 1; kept += 1
        log.append(f"{pub} {u}: {n} in the feed, {kept} new")

    items, count = [], {}
    for a in sorted(old.values(), key=lambda a: a["at"], reverse=True):
        c = PUBS.get(a["pub"]); count[a["pub"]] = count.get(a["pub"], 0) + 1
        since = (NOW - datetime.timedelta(days=c["days"] if c else 0)).strftime("%Y-%m-%dT%H:%M:%SZ")
        if c and a["at"] >= since and count[a["pub"]] <= c["cap"] and (DIR / f"{a['id']}.json").exists(): items.append(a)
    keep = {a["id"] for a in items}; gone = [p for p in DIR.glob("*.json") if p.stem not in keep]
    for p in gone: p.unlink()
    if new or gone or not f.exists():
        pubs = {k: {x: c[x] for x in ("name", "lic", "licu")} for k, c in PUBS.items()}
        f.write_text(json.dumps({"pubs": pubs, "items": items}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    log.append(f"{new} new, {len(gone)} expired, {len(items)} kept: " + ", ".join(f"{k} {sum(a['pub'] == k for a in items)}" for k in PUBS))
    print("\n".join(log)); (OUT / "articles_debug.txt").write_text("\n".join(log), "utf-8")


if __name__ == "__main__":
    main()
