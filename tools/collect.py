#!/usr/bin/env python3
"""One round of every source that changes during the day -> ../data/*, and ../data/status.json

  python3 tools/collect.py            every source below
  python3 tools/collect.py news s2    only these

.github/workflows/collect.yml runs it about every 15 minutes. The sources run side by side and cannot hurt each other: when one
fails or times out its files are put back as they were. A file in which only the time stamp moved is put back too, so nobody
downloads or rebuilds the same data twice.

status.json tells the page what is new:
  at    when the last round finished
  src   per source: ok = last time it was read, changed = last time it brought something new, err = why it failed (only while it fails)
  v     per data file: a short version, which changes only when the content does
"""
import concurrent.futures, datetime, hashlib, json, re, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
STATUS = DATA / "status.json"
PY = sys.executable
LIMIT = 300     # seconds one source may take
# source: (commands, run one after the other; files it writes; the list that should never suddenly shrink)
JOBS = {
    "map": (["build_data.py"], ["data.js", "icons.js", "archive.js", "fortifications.js"], "events"),
    "news": (["build_news.py"], ["news.js", "news_debug.txt"], "items"),
    "wire": (["build_wire.py"], ["wire.js"], "reports"),
    "s2": (["build_s2.py"], ["s2.js", "s2icons.json"], "items"),
    "cuba": (["build_cuba.py"], ["cuba.js", "cuba_debug.txt"], "items"),
    "na": (["build_na.py"], ["na.js", "na_debug.txt"], None),
    "airspace": (["build_airspace.py"], ["airspace.json", "airspace_debug.txt", "sua.json"], None),
    "articles": (["build_articles.py"], ["articles.json", "articles_debug.txt", "articles"], None),
    "fires": (["build_fires.py"], ["fires.js"], None),
    "wars": (["build_wars.py"], ["wars.json", "cuba-pins.json"], "wars"),
}
AFTER = {"alerts": (["test_alerts.py", "build_alerts.py"], ["alerts.json", "alerts_debug.txt"], None)}   # reads what news and wire just wrote
STAMPS = {"built", "log", "border_at"}   # top-level fields that say when, not what


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def age(iso):
    try: return (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(iso.replace("Z", "+00:00"))).total_seconds()
    except (AttributeError, ValueError): return float("inf")


def parse(raw):
    t = raw.decode("utf-8")
    return json.loads(t if t[:1] in "{[" else t[t.index("=") + 1:].rstrip().rstrip(";"))


def content(name, raw):
    """What a file says, without the fields that only say when it was written."""
    try: d = parse(raw)
    except ValueError: return raw
    if not isinstance(d, dict): return d
    d = {k: v for k, v in d.items() if k not in STAMPS}
    if name == "cuba.js": d.pop("src", None)
    return d


def version(f):
    raw = f.read_bytes()
    if f.name == "data.js":      # the page knows its own copy of the Ukraine map by this time, which moves only when the map does
        m = re.search(rb'"built":"([^"]+)"', raw)
        if m: return m.group(1).decode()
    return hashlib.sha1(raw).hexdigest()[:10]


def snap(outs):
    s = {}
    for o in outs:
        p = DATA / o
        for f in (p.glob("*") if p.is_dir() else [p]):
            if f.is_file(): s[f] = f.read_bytes()
    return s


def restore(outs, before):
    for f in snap(outs):
        if f not in before: f.unlink()
    for f, raw in before.items():
        if not f.exists() or f.read_bytes() != raw: f.write_bytes(raw)


def run(name, job, prev):
    """Runs one source. Gives back its line for status.json."""
    cmds, outs, grows = job
    before, t0, out, err = snap(outs), time.time(), "", ""
    for c in cmds:
        try:
            r = subprocess.run([PY, "tools/" + c], cwd=ROOT, capture_output=True, text=True, timeout=LIMIT)
            out += r.stdout + r.stderr
            if r.returncode: err = (r.stderr or r.stdout).strip().splitlines()[-1:] or ["failed"]; err = err[0]
        except subprocess.TimeoutExpired:
            err = f"no answer in {LIMIT} seconds"
        if err: break
    main = DATA / outs[0]
    if not err:
        try:
            new = parse(main.read_bytes())
            # half an answer from a source looks like half the reports gone: keep the full list, unless it stays that way for hours
            if grows and main in before and len(new[grows]) < .6 * len(parse(before[main])[grows]) and age(prev.get("ok")) < 6 * 3600:
                err = f"only {len(new[grows])} of {len(parse(before[main])[grows])} entries came back"
        except (OSError, ValueError, KeyError) as e:
            err = f"unreadable output: {e!r}"
    changed = False
    if err: restore(outs, before)
    else:
        for f in snap(outs):
            if f.suffix == ".txt": continue
            if f in before and content(f.name, f.read_bytes()) == content(f.name, before[f]): f.write_bytes(before[f])
            else: changed = True
        changed = changed or any(not f.exists() for f in before)
    print(f"--- {name}: {'FAILED, ' + err if err else 'new' if changed else 'nothing new'} ({time.time() - t0:.0f} s)\n" + "\n".join(out.strip().splitlines()[-12:]), flush=True)
    return {"ok": prev.get("ok") if err else now(), "changed": now() if changed else prev.get("changed"), **({"err": err[:200]} if err else {})}


def main(names):
    try: old = json.loads(STATUS.read_text("utf-8"))
    except (OSError, ValueError): old = {}
    src = dict(old.get("src", {}))
    todo = {k: j for k, j in JOBS.items() if not names or k in names}
    with concurrent.futures.ThreadPoolExecutor(len(todo) or 1) as ex:
        for k, r in zip(todo, ex.map(lambda k: run(k, todo[k], src.get(k, {})), todo)): src[k] = r
    for k, j in AFTER.items():
        if not names or k in names: src[k] = run(k, j, src.get(k, {}))
    files = sorted(f for f in DATA.glob("*") if f.suffix in (".js", ".json") and f != STATUS)
    STATUS.write_text(json.dumps({"at": now(), "src": src, "v": {f.name: version(f) for f in files}}, separators=(",", ":")) + "\n", "utf-8")
    bad = [k for k, r in src.items() if r.get("err")]
    print("\nFailed: " + ", ".join(bad) if bad else "\nAll sources read")
    return 1 if len(bad) == len(src) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
