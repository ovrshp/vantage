#!/usr/bin/env python3
"""Checks what does and does not count as a news bombshell. Run: python3 tools/test_alerts.py"""
import unittest
from build_alerts import build, classify

YES = {
    "Trump announces US strike on Cuba against drone and missile program": "strike", "US military strikes Cuba after weeks of anticipation": None, "China invades Taiwan": "war",
    "Venezuela launches airstrikes on Guyana": "strike", "North Korea fires missiles, strikes South Korea": "strike", "Sudan declares war on Ethiopia": "war", "North Korea conducts nuclear test": "nuclear",
    "Poland invokes NATO Article 4": "alliance", "Finland says missile it shot down was likely Russian": "alliance", "Military seizes power in Niger": "coup", "South Korean president declares martial law": "coup",
    "Slovak prime minister shot in Handlova": "leader", "Iran's supreme leader killed in strike": "leader", "Japanese prime minister resigns": "leader", "Pope Leo dies aged 71": "leader",
    "Cuba severs diplomatic ties with the United States after US strikes": "ties", "Ukraine and Russia agree three holiday ceasefires, U.S.-brokered": "peace", "Israel and Hamas sign ceasefire deal": "peace",
    "Boko Haram attack kills 56 Chadian soldiers, army says": "attack", "Earthquake in Turkey kills at least 1,200": "disaster"}
NO = ["US steps up military planning for possible strikes on Cuba", "Trump warns chip bill could lead to World War III, Taiwan invasion", "UK refuses to back US strikes on Cuba, citing lack of evidence",
      "China condemns US strikes on Cuba and calls for them to stop", "Kushner and Witkoff decline to say Russia illegally invaded Ukraine", "Burnham says Russian spies attacked UK energy sector this summer",
      "Nepal raises flood death toll to 4,568 after declaring missing people dead", "Gaza death toll reaches 75,000, health ministry says", "Ebola death toll in Congo surpasses 7,000", "Police officer shot in Davidson, North Carolina; suspect found dead",
      "Former Cuban president Raúl Castro reportedly told family to kill him if US invades", "US and China agree to extend trade truce by six months", "Media company president resigns", "Two F-16 jets collide on Tucson airport taxiway, both pilots safe",
      "Japan's education minister Seki resigns over fundraising scandal", "Trump trolls rivals after president dies in film", "North Korea vows to expand its nuclear forces", "Rep. Lauren Boebert announces resignation from Congress"]


def item(t, at, via, **k):
    return {"t": t, "d": "", "at": at, "via": via, "url": "https://example.org/" + str(abs(hash(t))), "places": k.get("places", [])}


class Bombshells(unittest.TestCase):
    def test_events(self):
        for t, kind in YES.items():
            if kind: self.assertEqual((classify(t) or [None])[0], kind, t)

    def test_not_events(self):
        for t in NO: self.assertIsNone(classify(t), t)

    def test_needs_two_outlets_one_established(self):
        one = [item("China invades Taiwan", "2026-12-01T10:00:00Z", "Reuters")]
        self.assertEqual(build(one, [])[0], [])
        weak = [item("China invades Taiwan", "2026-12-01T10:00:00Z", "Some Blog, Other Blog")]
        self.assertEqual(build(weak, [])[0], [])
        two = one + [item("China invades Taiwan, landing craft reach Kinmen", "2026-12-01T10:30:00Z", "BBC")]
        self.assertEqual(len(build(two, [])[0]), 1)

    def test_old_war_and_repeats_are_quiet(self):
        war = [item("Russia strikes Ukraine with missiles", "2026-12-01T10:00:00Z", "Reuters, AP")]
        self.assertEqual(build(war, [])[0], [])
        rep = [item("US strikes Cuba", "2026-12-01T10:00:00Z", "Reuters, AP"), item("US strikes Cuba again", "2026-12-05T10:00:00Z", "Reuters, AP")]
        self.assertEqual(len(build(rep, [])[0]), 1)

    def test_published_alert_keeps_its_id_and_headline(self):
        first = [item("US strikes Cuba", "2026-12-01T10:00:00Z", "Reuters, AP")]
        a = build(first, [])[0]
        b = build(first + [item("US bombs Cuba, Pentagon confirms", "2026-12-01T12:00:00Z", "BBC")], [], a)[0]
        self.assertEqual((len(b), b[0]["id"], b[0]["t"], b[0]["n"]), (1, a[0]["id"], "US strikes Cuba", 3))

    def test_wire_flash(self):
        w = {"d": "2026-12-01", "z": "0900", "bluf": "X", "blufS": "X", "url": "https://example.org", "items": [], "comment": ""}
        self.assertEqual([len(build([], [{**w, "prio": p}])[0]) for p in ("ROUTINE", "PRIORITY", "IMMEDIATE", "FLASH")], [0, 0, 1, 1])


if __name__ == "__main__":
    unittest.main()
