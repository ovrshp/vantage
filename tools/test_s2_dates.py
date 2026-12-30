#!/usr/bin/env python3
"""Checks the wrong-month correction for S2 entries. Run: python3 tools/test_s2_dates.py"""
import unittest
from build_s2 import wrong_month

NOV26 = "https://x.com/UK_MTO/status/2125922651092766776"   # posted 26 Nov 2026
DEC02 = "https://x.com/UK_MTO/status/2128115453881167956"   # posted 2 Dec 2026
DEC22 = "https://x.com/UK_MTO/status/2135334600100733205"   # posted 22 Dec 2026


class Dates(unittest.TestCase):
    def test_month_typed_one_late(self):
        self.assertEqual(wrong_month("2026-12-26", [NOV26]), "2026-11-26")
        self.assertEqual(wrong_month("2027-01-02", [DEC02]), "2026-12-02")

    def test_left_alone(self):
        self.assertIsNone(wrong_month("2026-12-22", [DEC22]))            # right
        self.assertIsNone(wrong_month("2026-12-28", [DEC22]))            # some days out: no clear answer
        self.assertIsNone(wrong_month("2026-12-26", [NOV26, DEC22]))     # a later post backs the day
        self.assertIsNone(wrong_month("2026-12-26", ["https://example.org/a"]))
        self.assertIsNone(wrong_month("2027-03-31", [NOV26]))            # no such day a month earlier
        self.assertIsNone(wrong_month(None, [NOV26]))


if __name__ == "__main__":
    unittest.main()
