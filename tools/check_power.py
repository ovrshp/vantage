#!/usr/bin/env python3
"""Checks data/power.json, the hand-kept file behind the Power lens (who is tied to what).
Run after every edit: python3 tools/check_power.py"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = json.load(open(os.path.join(ROOT, "data", "power.json"), encoding="utf-8"))
geo = json.load(open(os.path.join(ROOT, "data", "geo-countries.json"), encoding="utf-8"))
KINDS, RELS, GROUPS = {"own", "run", "biz", "job", "sit", "att"}, {"high", "good", "mixed"}, {"gov", "fin", "co", "civ"}
DATE = re.compile(r"\d{4}(-\d\d(-\d\d)?)?$")
bad = []
def need(ok, where, msg):
    if not ok: bad.append(f"{where}: {msg}")
def srcs(keys, where):
    need(keys, where, "needs a source")
    for k in keys: need(k in d["sources"], where, f"unknown source {k}")
need(DATE.match(d.get("checked", "")), "file", "needs the date it was last checked")
for k, s in d["sources"].items():
    need(s.get("n") and re.match(r"https?://[^\s]+$", s.get("u", "")), k, "needs a name and a link")
ids = {}
for n in d["nodes"]:
    w = n["id"]
    need(w not in ids, w, "listed twice"); ids[w] = n
    need(n["t"] in "pb" and n["g"] in GROUPS and n["n"] and n["r"], w, "needs type, group, name and role")
    need("ll" not in n or (-180 <= n["ll"][0] <= 180 and -85 <= n["ll"][1] <= 85 and n.get("at")), w, "bad position")
    need("c" not in n or n["c"] in geo, w, f"no map outline for {n.get('c')}")
    need(not n.get("lead") or (n.get("since") and "ll" in n), w, "a leader needs a start date and a position")
    for k in filter(None, [n.get("ns"), n.get("pay", {}).get("s")]): srcs([k], w)
tied, seen = set(), set()
for t in d["ties"]:
    w = f"{t['a']} / {t['b']} / {t['k']}"
    need(t["a"] in ids and t["b"] in ids and t["a"] != t["b"], w, "unknown person or body")
    need((t["a"], t["b"], t["k"]) not in seen, w, "same tie twice"); seen.add((t["a"], t["b"], t["k"]))
    need(t["k"] in KINDS and t["rel"] in RELS and t["l"], w, "needs a known kind, a reliability and a description")
    need(t["from"] is None or DATE.match(t["from"]), w, "bad start date")
    # to: a date = ended, null = live, "?" = the end is not on record
    need(t["to"] in (None, "?") or DATE.match(t["to"]), w, "bad end date")
    need(not (t["from"] and t["to"] and t["to"] != "?") or t["from"][:7] <= t["to"][:7] or len(t["to"]) == 4 and t["from"][:4] <= t["to"], w, "ends before it starts")
    need(t["k"] != "att" or (t["from"] and t["to"] not in (None, "?")), w, "attending needs its years")
    srcs(t["s"], w); tied |= {t["a"], t["b"]}
for i in ids: need(i in tied, i, "has no ties")
for x in d["docs"]:
    need(DATE.match(x["d"]) and x["t"] and x["x"] and x["kind"] and x["rel"] in RELS and x["ids"], x["t"], "document needs a date, a plain summary, how it got out and a reliability")
    need(not x["kind"].startswith("Leaked") or x["rel"] != "high", x["t"], "a leak is never High")
    for i in x["ids"]: need(i in ids, x["t"], f"unknown {i}")
    srcs(x["s"], x["t"])
for x in d["changes"]:
    need(DATE.match(x["d"]) and x["t"] and x["rel"] in RELS and all(i in ids for i in x["ids"]), x["t"], "bad change"); srcs([x["s"]], x["t"])
print("\n".join(bad) or f"OK: {len(ids)} people and bodies, {len(d['ties'])} ties, {len(d['docs'])} documents, {len(d['sources'])} sources")
sys.exit(bool(bad))
