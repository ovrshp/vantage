#!/usr/bin/env python3
"""Checks data/publishers.json, the hand-kept file on who funds each news source.
Run after every edit: python3 tools/check_publishers.py"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KINDS = {"owner", "shareholder", "state", "licence_fee", "grant", "donation", "subscribers", "advertising", "commercial"}
bad = []
def need(ok, where, msg):
    if not ok: bad.append(f"{where}: {msg}")
def source(s, where):
    need(isinstance(s, dict) and s.get("label") and re.match(r"https?://[^\s]+$", s.get("url", "")), where, "needs a source label and link")
d = json.load(open(os.path.join(ROOT, "data", "publishers.json"), encoding="utf-8"))
need(d.get("bias_rules") and all(isinstance(x, str) and x for x in d["bias_rules"]), "file", "bias_rules must be a list of plain lines")
seen = {}
for pid, p in d["publishers"].items():
    for k in ("name", "aliases", "domains", "iso", "type", "summary", "funders", "political", "leaning"):
        need(k in p, pid, f"missing {k}")
    for a in p["aliases"] + p["domains"]:
        need(a == a.lower(), pid, f"alias not lowercase: {a}")
        need(seen.setdefault(a, pid) == pid, pid, f"alias {a} also used by {seen[a]}")
    need(p["funders"] or p["undisclosed"], pid, "no funders and no note saying why")
    for f in p["funders"]:
        w = f"{pid} / {f['name']}"
        need(f["kind"] in KINDS, w, f"unknown kind {f['kind']}")
        need(f["year"], w, "needs a year"); source(f["source"], w)
        need(f["amount"] is not None or f["share"] is not None or f["text"], w, "needs an amount, a share or a text")
        need(f["share"] is None or 0 < f["share"] <= 100, w, "share out of range")
        need(f["amount"] is None or (f["amount"] > 0 and f["currency"]), w, "amount needs a currency")
    for x in p["political"]:
        w = f"{pid} / {x['who']}"
        need(x["amount"] and x["year"] and x["to"], w, "political gift needs amount, year and recipient"); source(x["source"], w)
    l = p["leaning"]; s = l["score"]
    need(s is None or -6 <= s <= 6, pid, "leaning out of range")
    need((s is None) == (not l["ratings"]), pid, "a score needs a rating and a rating needs a score")
    for r in l["ratings"]: source(r["source"], pid)
    for g in p["bias"]["signals"] if p["bias"] else []:
        need(g["points"] in (1, 2, 3), pid, "bias points must be 1 to 3"); source(g["source"], pid)
print("\n".join(bad) or f"OK: {len(d['publishers'])} publishers, {sum(len(p['funders']) for p in d['publishers'].values())} funders")
sys.exit(bool(bad))
