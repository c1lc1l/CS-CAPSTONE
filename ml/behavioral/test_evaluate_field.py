"""
Tests for evaluate_field.py.  python ml/behavioral/test_evaluate_field.py
"""

from __future__ import annotations

import csv
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate_field as ef  # noqa: E402


def row(truth, prob, band="", src="t.csv"):
    return {"ground_truth": truth, "model_probability": prob, "model_band": band, "_source": src}


class WilsonTests(unittest.TestCase):
    def test_known_interval(self):
        lo, hi = ef.wilson(8, 10)
        self.assertAlmostEqual(lo, 0.490, places=3)
        self.assertAlmostEqual(hi, 0.943, places=3)

    def test_edges_stay_inside_zero_and_one(self):
        lo, hi = ef.wilson(0, 5)
        self.assertEqual(lo, 0.0)
        self.assertGreater(hi, 0.0)
        lo, hi = ef.wilson(5, 5)
        self.assertLess(lo, 1.0)
        self.assertEqual(hi, 1.0)

    def test_no_observations(self):
        self.assertEqual(ef.wilson(0, 0), (None, None))
        self.assertIsNone(ef.rate(0, 0)["value"])


class ParseTruthTests(unittest.TestCase):
    def test_labels(self):
        self.assertEqual(ef.parse_truth(""), (False, False, None))
        self.assertEqual(ef.parse_truth("  "), (False, False, None))
        self.assertEqual(ef.parse_truth("0"), (True, False, None))
        self.assertEqual(ef.parse_truth("No"), (True, False, None))
        self.assertEqual(ef.parse_truth("1"), (True, True, None))
        self.assertEqual(ef.parse_truth("risky_url"), (True, True, "risky_url"))
        self.assertEqual(ef.parse_truth("USB_INSERTION"), (True, True, "usb_insertion"))

    def test_unknown_label_is_an_error_not_a_guess(self):
        with self.assertRaises(ValueError):
            ef.parse_truth("maybe")
        with self.assertRaises(ValueError):
            ef.parse_truth("2")


class EvaluateTests(unittest.TestCase):
    def test_confusion_matrix_and_rates(self):
        rows = [
            row("risky_url", "0.9"),   # TP
            row("1", "0.8"),           # TP
            row("usb_insertion", "0.2"),  # FN
            row("0", "0.75"),          # FP
            row("0", "0.1"),           # TN
            row("0", "0.3"),           # TN
        ]
        res = ef.evaluate(rows)
        m = res["main"]
        self.assertEqual((m["tp"], m["fp"], m["fn"], m["tn"]), (2, 1, 1, 2))
        self.assertAlmostEqual(m["precision"]["value"], 2 / 3)
        self.assertAlmostEqual(m["recall"]["value"], 2 / 3)
        self.assertAlmostEqual(m["f1"], 2 / 3)
        self.assertEqual(res["sessions_evaluated"], 6)

    def test_threshold_is_inclusive(self):
        res = ef.evaluate([row("1", "0.7"), row("0", "0.7")])
        self.assertEqual((res["main"]["tp"], res["main"]["fp"]), (1, 1))

    def test_unlabelled_and_unscored_are_excluded_and_counted(self):
        rows = [row("", "0.9"), row("1", ""), row("1", "0.9"), row("0", "0.1")]
        res = ef.evaluate(rows)
        self.assertEqual(res["excluded"], {"unlabelled": 1, "unscored": 1, "bad_label": 0})
        self.assertEqual(res["sessions_evaluated"], 2)

    def test_bad_labels_are_reported_with_their_line(self):
        res = ef.evaluate([row("1", "0.9"), row("perhaps", "0.9", src="day1.csv")])
        self.assertEqual(res["excluded"]["bad_label"], 1)
        self.assertIn("day1.csv line 3", res["bad_labels"][0])

    def test_per_behavior_detection(self):
        rows = [row("risky_url", "0.9"), row("risky_url", "0.4"), row("usb_insertion", "0.1"), row("1", "0.9")]
        res = ef.evaluate(rows)
        pb = res["per_behavior"]
        self.assertEqual((pb["risky_url"]["detected"]["successes"], pb["risky_url"]["detected"]["n"]), (1, 2))
        self.assertEqual(pb["usb_insertion"]["detected"]["successes"], 0)
        self.assertEqual(res["positives_without_behavior"], 1)

    def test_no_positives_means_no_recall_rather_than_a_fake_zero(self):
        res = ef.evaluate([row("0", "0.1"), row("0", "0.9")])
        self.assertIsNone(res["main"]["recall"]["value"])
        self.assertIsNone(res["main"]["f1"])
        self.assertTrue(any("No positive sessions" in c for c in res["caveats"]))

    def test_small_samples_carry_a_warning(self):
        res = ef.evaluate([row("1", "0.9"), row("0", "0.1")])
        self.assertTrue(any("Only 2 labelled sessions" in c for c in res["caveats"]))
        self.assertTrue(any("very few events" in c for c in res["caveats"]))

    def test_other_thresholds_are_reported(self):
        res = ef.evaluate([row("1", "0.6"), row("0", "0.4")])
        self.assertEqual(sorted(s["threshold"] for s in res["sensitivity"]), [0.3, 0.5])
        at_half = next(s for s in res["sensitivity"] if s["threshold"] == 0.5)
        self.assertEqual((at_half["tp"], at_half["fp"]), (1, 0))


class FileTests(unittest.TestCase):
    HEADERS = ["session_ref", "model_probability", "model_band", "ground_truth", "reviewer_notes"]

    def write(self, rows, headers=None):
        d = tempfile.mkdtemp()
        p = Path(d) / "export.csv"
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(headers or self.HEADERS)
        w.writerows(rows)
        p.write_text("﻿" + buf.getvalue(), encoding="utf-8")  # the export starts with a BOM
        return p

    def test_reads_a_bom_prefixed_export(self):
        p = self.write([["S-1", "0.9", "malicious", "risky_url", ""], ["S-2", "0.1", "benign", "0", ""]])
        rows = ef.load_rows([p])
        self.assertEqual(len(rows), 2)
        self.assertEqual(ef.evaluate(rows)["main"]["tp"], 1)

    def test_rejects_a_file_that_is_not_a_field_export(self):
        p = self.write([["a", "b"]], headers=["name", "email"])
        with self.assertRaises(SystemExit):
            ef.load_rows([p])

    def test_report_names_the_counts_and_the_caveats(self):
        p = self.write([["S-1", "0.9", "malicious", "risky_url", ""], ["S-2", "0.1", "benign", "0", ""]])
        text = ef.report(ef.evaluate(ef.load_rows([p])))
        self.assertIn("Confusion matrix", text)
        self.assertIn("1 (TP)", text)
        self.assertIn("95% CI", text)
        self.assertIn("Read this before quoting", text)
        self.assertIn("not comparable", text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
