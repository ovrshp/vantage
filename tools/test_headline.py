#!/usr/bin/env python3
"""python3 tools/test_headline.py"""
import unittest
from headline import LEAST, PER_DAY, mark, score, toll

SOLID = {"reuters", "ap"}
s = lambda t, o=("Reuters", "AP"): score({"t": t, "o": list(o)}, SOLID, set())


class Headlines(unittest.TestCase):
    def test_big(self):
        for t in ("Cuba severs diplomatic ties with the United States after US strikes", "Floods in Kinshasa kill at least 115 people", "Houthis say Saudi strike on Yemen's Mocha kills at least 35",
                  "Ukraine and Russia agree three holiday ceasefires, U.S.-brokered", "Russian drone strikes kill seven across Ukraine"):
            self.assertGreaterEqual(s(t), LEAST, t)

    def test_small(self):
        for t in ("China condemns US strikes on Cuba and calls for them to stop", "Man in his 20s critically injured in Finglas shooting", "One dead in Bloomington mall shooting; suspect at large",
                  "Expert warns US cannot rule out Iran using Cuba for terror plots", "Israeli doctors announce nationwide strike over violence", "Democrats renew calls to impeach Trump over Cuba strike"):
            self.assertLess(s(t), LEAST, t)

    def test_wildfires_off(self):
        self.assertLess(s("Wildfire kills 60 in Chile"), LEAST)
        self.assertGreaterEqual(s("Drone attack sparks forest fire, killing 12"), LEAST)

    def test_weak_source(self):
        self.assertLess(s("Explosion hits bridge in Ukraine", ["Disclose.tv"]), s("Explosion hits bridge in Ukraine"))

    def test_toll(self):
        self.assertEqual([toll(t) for t in ("Five killed in clashes", "Strike kills at least 1,250 people", "Killed in 2024")], [5, 1250, 0])

    def test_cap_and_alert(self):
        L = [{"t": t, "key": str(i), "at": "2026-12-28T10:00:00Z", "o": ["Reuters"]} for i, t in enumerate((
            "Floods in Kinshasa kill 115", "Earthquake hits Hokkaido coast", "Tanker struck by projectile near Oman", "Finland shoots down Russian drone", "Bus crash in Peru leaves 40 dead", "Airstrike destroys Taiz market",
            "Ecuador declares state of emergency", "Landslide buries Nepal village, killing 60", "Missile hits Odesa power plant", "Hurricane batters Jamaica"))]
        L.append({"t": "Quiet headline", "key": "a", "at": "2026-12-28T10:00:00Z", "o": []})
        mark(L, {"a"}, SOLID)
        self.assertEqual(L[-1].get("top"), 1)
        self.assertLessEqual(sum(1 for a in L if a.get("top")), PER_DAY + 1)


if __name__ == "__main__":
    unittest.main()
