#!/usr/bin/env python3
"""Gazetteer of exact places (airports, air bases, ports, nuclear plants, a few well-known sites) -> tools/sites.json

Run by hand when a site is missing; tools/places.py reads the result. Rows: [name, lat, lng, country, kind, rank], a higher rank wins a shared name.
Sources: OurAirports (public domain), Natural Earth ports (public domain), WRI Global Power Plant Database (CC BY 4.0), and EXTRA below.
"""
import csv, io, json, re, unicodedata, urllib.request
from pathlib import Path

RAW = "https://raw.githubusercontent.com/"
AIRPORTS = RAW + "davidmegginson/ourairports-data/main/airports.csv"
PORTS = RAW + "nvkelso/natural-earth-vector/master/geojson/ne_10m_ports.geojson"
PLANTS = RAW + "wri/global-power-plant-database/master/output_database/global_power_plant_database.csv"

# well-known sites the lists above lack; "alone": the bare name is enough, no "port" or "air base" needed after it
EXTRA = [("Havana", 23.1433, -82.3357, "CU", "port"), ("Ras Isa", 15.12, 42.6, "YE", "port"), ("Ras Issa", 15.12, 42.6, "YE", "port"), ("Umm Qasr", 30.04, 47.93, "IQ", "port"),
         ("Basra Oil Terminal", 29.68, 48.81, "IQ", "alone"), ("Naval Station Guantanamo Bay", 19.9175, -75.16, "CU", "alone"), ("Guantanamo Bay", 19.9175, -75.16, "CU", "alone"),
         ("Kerem Shalom crossing", 31.228, 34.284, "IL", "alone"), ("Rafah crossing", 31.2478, 34.2625, "PS", "alone"), ("Kerch Bridge", 45.308, 36.506, "UA", "alone"), ("Crimea Bridge", 45.308, 36.506, "UA", "alone"),
         ("Crimean Bridge", 45.308, 36.506, "UA", "alone"), ("Kharg Island", 29.24, 50.32, "IR", "alone"), ("Ras Tanura", 26.64, 50.16, "SA", "alone"), ("Abqaiq", 25.94, 49.68, "SA", "alone"),
         ("Ras Laffan", 25.91, 51.55, "QA", "alone"), ("Natanz", 33.724, 51.727, "IR", "alone"), ("Fordow", 34.885, 50.996, "IR", "alone"), ("Al Udeid", 25.117, 51.315, "QA", "alone"),
         ("RAF Lakenheath", 52.409, 0.561, "GB", "alone"), ("Diego Garcia", -7.313, 72.411, "IO", "alone"), ("Ain al-Asad", 33.786, 42.441, "IQ", "alone"), ("Zaporizhzhia", 47.512, 34.586, "UA", "nuclear"),
         ("Jizan", 16.9, 42.54, "SA", "port"), ("Jazan", 16.9, 42.54, "SA", "port"), ("Odesa", 46.49, 30.74, "UA", "port"), ("Fujairah", 25.17, 56.36, "AE", "port")]
ISO3 = {"ARG": "AR", "ARM": "AM", "BEL": "BE", "BRA": "BR", "BGR": "BG", "CAN": "CA", "CHN": "CN", "CZE": "CZ", "FIN": "FI", "FRA": "FR", "DEU": "DE", "HUN": "HU", "IND": "IN", "IRN": "IR", "JPN": "JP", "MEX": "MX",
        "NLD": "NL", "PAK": "PK", "ROU": "RO", "RUS": "RU", "SVK": "SK", "SVN": "SI", "ZAF": "ZA", "KOR": "KR", "ESP": "ES", "SWE": "SE", "CHE": "CH", "TWN": "TW", "UKR": "UA", "GBR": "GB", "USA": "US"}


def get(u):
    return urllib.request.urlopen(u, timeout=120).read().decode("utf-8")


def fold(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("’", "'")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9' ]+", " ", s)).strip()


GENERIC = re.compile(r"\b(international|intl|airport|air ?base|air force base|airfield|aerodrome|regional|municipal|naval air station|joint base|space force base|army air ?field|air reserve base|military|civil)\b")
TYPES = {"large_airport": 3, "medium_airport": 2}


def main():
    rows = {}

    def add(name, lat, lng, iso, kind, rank=1):
        k = fold(name)
        if len(k) < 3: return
        old = rows.get((k, iso, kind))
        if not old or rank > old[5]: rows[(k, iso, kind)] = [k, round(lat, 4), round(lng, 4), iso, kind, rank]

    for a in csv.DictReader(io.StringIO(get(AIRPORTS))):
        base = re.search(r"\b(air ?base|air force base|naval air station|joint base|space force base|raf |army air ?field|air reserve base)\b", a["name"], re.I)
        rank = TYPES.get(a["type"], 1 if base and a["type"] == "small_airport" else 0)
        if not rank: continue
        lat, lng, iso = float(a["latitude_deg"]), float(a["longitude_deg"]), a["iso_country"]
        kind = "base" if base else "airport"
        names = {a["name"], GENERIC.sub(" ", fold(a["name"]))}
        for part in re.split(r"\s*[/(),–-]\s*", a["name"]): names.add(GENERIC.sub(" ", fold(part)))
        for n in names: add(n, lat, lng, iso, kind, rank * 10 + (a["scheduled_service"] == "yes") * 5 + 1)
        if a["municipality"]: add(re.split(r"[(/,]", a["municipality"])[0], lat, lng, iso, kind, rank * 10 + (a["scheduled_service"] == "yes") * 5)
    import geonamescache
    cities = list(geonamescache.GeonamesCache(min_city_population=5000).get_cities().values())
    for f in json.loads(get(PORTS))["features"]:
        lng, lat = f["geometry"]["coordinates"][:2]
        near = min(cities, key=lambda c: (c["latitude"] - lat) ** 2 + (c["longitude"] - lng) ** 2)      # the list has no country column
        if abs(near["latitude"] - lat) + abs(near["longitude"] - lng) < 1.5: add(f["properties"]["name"], lat, lng, near["countrycode"], "port")
    for p in csv.DictReader(io.StringIO(get(PLANTS))):
        if p["primary_fuel"] == "Nuclear" and p["country"] in ISO3:
            add(re.sub(r"\s*[-–]?\s*\b(\d+\w?|[IVX]+|[A-C])$", "", re.sub(r"\(.*?\)", "", p["name"])).strip(), float(p["latitude"]), float(p["longitude"]), ISO3[p["country"]], "nuclear")
    for n, lat, lng, iso, kind in EXTRA: add(n, lat, lng, iso, kind, 99)
    out = sorted(rows.values())
    Path(__file__).with_name("sites.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out) + "\n]\n", "utf-8")
    print(len(out), "sites")


if __name__ == "__main__":
    main()
