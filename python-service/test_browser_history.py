"""
The browser-history probe reads Chromium and Firefox history files and reports blocked-domain visits.

    python -m unittest python-service/test_browser_history.py
"""

import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from enforcement import chrome_history as ch  # noqa: E402


def _chromium_db(path: Path, urls, times_ms=None):
    """`times_ms` are Unix ms, stored the way Chromium does (microseconds since 1601)."""
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT)")
    conn.execute("CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER)")
    for i, u in enumerate(urls, start=1):
        t = i if times_ms is None else (times_ms[i - 1] + 11644473600000) * 1000
        conn.execute("INSERT INTO urls VALUES (?, ?)", (i, u))
        conn.execute("INSERT INTO visits VALUES (?, ?, ?)", (i, i, t))
    conn.commit()
    conn.close()


def _firefox_db(path: Path, urls, times_ms=None):
    """`times_ms` are Unix ms, stored the way Firefox does (microseconds since 1970)."""
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT)")
    conn.execute("CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER)")
    for i, u in enumerate(urls, start=1):
        t = i if times_ms is None else times_ms[i - 1] * 1000
        conn.execute("INSERT INTO moz_places VALUES (?, ?)", (i, u))
        conn.execute("INSERT INTO moz_historyvisits VALUES (?, ?, ?)", (i, i, t))
    conn.commit()
    conn.close()


class BrowserHistoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def _run(self, sources, blocked, since_ms=0):
        with mock.patch.object(ch, "_history_sources", return_value=sources):
            return ch.check_blocked_chrome_visits(blocked, since_ms=since_ms)

    # Regression (pilot audit, issue B): visits from before the student signed in, possibly by someone
    # else on the shared Windows profile, killed the browser of whoever was signed in now.
    SIGN_IN = 1_762_380_000_000  # 2025-11-05, Unix ms

    def test_chromium_visits_before_sign_in_are_ignored(self):
        h = self.dir / "History"
        _chromium_db(h, ["https://bad.example/old", "https://bad.example/new"], [self.SIGN_IN - 60_000, self.SIGN_IN + 5_000])
        r = self._run([("chrome", h, ch._CHROMIUM_SQL)], ["bad.example"], self.SIGN_IN)
        self.assertEqual([v["url"] for v in r["violations"]], ["https://bad.example/new"])
        self.assertEqual(r["violations"][0]["visitedAtMs"], self.SIGN_IN + 5_000)

    def test_firefox_visits_before_sign_in_are_ignored(self):
        ff = self.dir / "places.sqlite"
        _firefox_db(ff, ["https://evil.test/a"], [self.SIGN_IN - 1])
        self.assertEqual(self._run([("firefox", ff, ch._FIREFOX_SQL)], ["evil.test"], self.SIGN_IN)["violations"], [])
        _firefox_db(self.dir / "p2.sqlite", ["https://evil.test/b"], [self.SIGN_IN])
        r = self._run([("firefox", self.dir / "p2.sqlite", ch._FIREFOX_SQL)], ["evil.test"], self.SIGN_IN)
        self.assertEqual(r["violations"][0]["visitedAtMs"], self.SIGN_IN, "a visit at the bound counts")

    def test_a_repeat_visit_after_the_last_hit_is_found_again(self):
        # The caller moves since_ms past each hit, so only a new visit is reported, not the same one.
        h = self.dir / "History"
        _chromium_db(h, ["https://bad.example/1", "https://bad.example/2"], [self.SIGN_IN + 1_000, self.SIGN_IN + 90_000])
        first = self._run([("chrome", h, ch._CHROMIUM_SQL)], ["bad.example"], self.SIGN_IN)
        self.assertEqual(first["violations"][0]["visitedAtMs"], self.SIGN_IN + 90_000, "newest visit first")
        later = self._run([("chrome", h, ch._CHROMIUM_SQL)], ["bad.example"], first["violations"][0]["visitedAtMs"] + 1)
        self.assertEqual(later["violations"], [])

    def test_no_bound_keeps_the_old_behaviour(self):
        h = self.dir / "History"
        _chromium_db(h, ["https://bad.example/"], [self.SIGN_IN - 86_400_000])
        self.assertEqual(len(self._run([("chrome", h, ch._CHROMIUM_SQL)], ["bad.example"])["violations"]), 1)

    def test_edge_and_firefox_visits_are_found_not_just_chrome(self):
        edge, ff = self.dir / "EdgeHistory", self.dir / "places.sqlite"
        _chromium_db(edge, ["https://example.com/", "https://www.bad.example/page"])
        _firefox_db(ff, ["https://sub.evil.test/x"])
        r = self._run([("edge", edge, ch._CHROMIUM_SQL), ("firefox", ff, ch._FIREFOX_SQL)], ["bad.example", "evil.test"])
        self.assertTrue(r["ok"])
        self.assertEqual(sorted((v["browser"], v["matchedBlocked"]) for v in r["violations"]), [("edge", "bad.example"), ("firefox", "evil.test")])
        self.assertEqual(sorted(r["browsers"]), ["edge", "firefox"])

    def test_clean_history_is_clean(self):
        chrome = self.dir / "History"
        _chromium_db(chrome, ["https://example.com/"])
        r = self._run([("chrome", chrome, ch._CHROMIUM_SQL)], ["bad.example"])
        self.assertEqual((r["ok"], r["violations"]), (True, []))

    def test_same_host_in_two_browsers_is_reported_once(self):
        a, b = self.dir / "A", self.dir / "B"
        _chromium_db(a, ["https://bad.example/1"])
        _chromium_db(b, ["https://bad.example/2"])
        r = self._run([("chrome", a, ch._CHROMIUM_SQL), ("edge", b, ch._CHROMIUM_SQL)], ["bad.example"])
        self.assertEqual(len(r["violations"]), 1)

    def test_unreadable_history_is_an_error_not_a_clean_result(self):
        broken = self.dir / "History"
        broken.write_bytes(b"this is not a sqlite database")
        r = self._run([("chrome", broken, ch._CHROMIUM_SQL)], ["bad.example"])
        self.assertFalse(r["ok"])
        self.assertIn("chrome", r["error"])

    def test_one_unreadable_browser_does_not_hide_another(self):
        broken, good = self.dir / "Broken", self.dir / "Good"
        broken.write_bytes(b"nope")
        _chromium_db(good, ["https://bad.example/"])
        r = self._run([("chrome", broken, ch._CHROMIUM_SQL), ("edge", good, ch._CHROMIUM_SQL)], ["bad.example"])
        self.assertTrue(r["ok"])
        self.assertEqual(len(r["violations"]), 1)
        self.assertIn("chrome", r["detail"])

    def test_no_browsers_installed_is_ok_and_says_so(self):
        r = self._run([], ["bad.example"])
        self.assertEqual((r["ok"], r["violations"], r["detail"]), (True, [], "browser_history_unavailable"))

    def test_no_blocked_domains_means_nothing_to_check(self):
        self.assertEqual(self._run([], [])["detail"], "no_blocked_domains")


if __name__ == "__main__":
    unittest.main()
