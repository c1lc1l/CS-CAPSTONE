"""
evaluate_field.py

Scores the behavioural model against REAL lab sessions that a human has labelled.

Input is the CSV from the admin dashboard (Audit > Reports > Export field data), after a
reviewer has filled in the `ground_truth` column for each session:

    0 / blank         ordinary use (blank rows are reported as unlabelled and left out)
    1                 a policy-relevant behavior occurred
    <behavior id>     same as 1, and says which one. One of: usb_insertion, unattended_session,
                      risky_url, credential_sharing, off_hours_access, exam_clipboard

A session counts as flagged by the model when model_probability >= THRESHOLD (0.7, the
deployed "malicious" band). Sessions the model could not score are reported and excluded.

Percentages from small samples are misleading, so every rate is reported with the counts it
came from and a 95% Wilson confidence interval.

    python ml/behavioral/evaluate_field.py exports/*.csv
    python ml/behavioral/evaluate_field.py exports/day1.csv --threshold 0.7 --json out.json
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path

THRESHOLD = 0.7
BEHAVIORS = (
    "usb_insertion",
    "unattended_session",
    "risky_url",
    "credential_sharing",
    "off_hours_access",
    "exam_clipboard",
)
Z95 = 1.959964


def wilson(successes: int, n: int, z: float = Z95):
    """95% Wilson score interval for a proportion; (None, None) when n == 0."""
    if n == 0:
        return None, None
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    margin = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - margin), min(1.0, centre + margin)


def rate(successes: int, n: int) -> dict:
    lo, hi = wilson(successes, n)
    return {
        "value": (successes / n) if n else None,
        "successes": successes,
        "n": n,
        "ci95": [lo, hi],
    }


def parse_truth(raw: str):
    """Returns (labelled, positive, behavior_or_None), or raises ValueError on a label we do not understand."""
    v = (raw or "").strip().lower()
    if v == "":
        return False, False, None
    if v in ("0", "no", "false", "n"):
        return True, False, None
    if v in ("1", "yes", "true", "y"):
        return True, True, None
    if v in BEHAVIORS:
        return True, True, v
    raise ValueError(f"unrecognised ground_truth value: {raw!r}")


def load_rows(paths: list[Path]) -> list[dict]:
    rows: list[dict] = []
    for path in paths:
        with path.open(newline="", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            missing = {"ground_truth", "model_probability", "model_band"} - set(reader.fieldnames or [])
            if missing:
                raise SystemExit(f"{path}: not a field-data export (missing columns: {', '.join(sorted(missing))})")
            for r in reader:
                r["_source"] = path.name
                rows.append(r)
    return rows


def confusion(pairs, threshold: float) -> dict:
    tp = sum(1 for p, y in pairs if p >= threshold and y)
    fp = sum(1 for p, y in pairs if p >= threshold and not y)
    fn = sum(1 for p, y in pairs if p < threshold and y)
    tn = sum(1 for p, y in pairs if p < threshold and not y)
    precision = rate(tp, tp + fp)
    recall = rate(tp, tp + fn)
    p, r = precision["value"], recall["value"]
    f1 = (2 * p * r / (p + r)) if (p is not None and r is not None and (p + r) > 0) else None
    return {
        "threshold": threshold,
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "specificity": rate(tn, tn + fp),
        "accuracy": rate(tp + tn, tp + fp + fn + tn),
    }


def evaluate(rows: list[dict], threshold: float = THRESHOLD) -> dict:
    unlabelled = 0
    unscored = 0
    pairs: list[tuple[float, bool]] = []
    by_behavior: dict[str, list[float]] = {}
    positives_without_behavior = 0
    bad_labels: list[str] = []

    for i, r in enumerate(rows, start=2):  # line 1 is the header
        try:
            labelled, positive, behavior = parse_truth(r.get("ground_truth", ""))
        except ValueError as e:
            bad_labels.append(f"{r.get('_source', '?')} line {i}: {e}")
            continue
        if not labelled:
            unlabelled += 1
            continue
        raw_p = (r.get("model_probability") or "").strip()
        if raw_p == "":
            unscored += 1
            continue
        p = float(raw_p)
        pairs.append((p, positive))
        if positive:
            if behavior:
                by_behavior.setdefault(behavior, []).append(p)
            else:
                positives_without_behavior += 1

    result = {
        "sessions_total": len(rows),
        "sessions_evaluated": len(pairs),
        "excluded": {"unlabelled": unlabelled, "unscored": unscored, "bad_label": len(bad_labels)},
        "bad_labels": bad_labels,
        "positives": sum(1 for _, y in pairs if y),
        "negatives": sum(1 for _, y in pairs if not y),
        "main": confusion(pairs, threshold),
        "sensitivity": [confusion(pairs, t) for t in (0.3, 0.5, 0.7) if t != threshold],
        "per_behavior": {
            b: {"detected": rate(sum(1 for p in ps if p >= threshold), len(ps)), "mean_probability": sum(ps) / len(ps)}
            for b, ps in sorted(by_behavior.items())
        },
        "positives_without_behavior": positives_without_behavior,
        "caveats": [],
    }
    n_pos = result["positives"]
    if len(pairs) < 30:
        result["caveats"].append(f"Only {len(pairs)} labelled sessions: treat every rate as indicative, not conclusive.")
    if n_pos < 10:
        result["caveats"].append(f"Only {n_pos} positive sessions: recall rests on very few events.")
    if n_pos == 0:
        result["caveats"].append("No positive sessions, so recall and F1 cannot be computed.")
    if result["negatives"] == 0:
        result["caveats"].append("No negative sessions, so precision and specificity cannot be judged.")
    return result


def pct(x) -> str:
    return "n/a" if x is None else f"{x * 100:.1f}%"


def fmt_rate(r: dict) -> str:
    lo, hi = r["ci95"]
    ci = "" if lo is None else f" (95% CI {pct(lo)} to {pct(hi)})"
    return f"{pct(r['value'])} [{r['successes']}/{r['n']}]{ci}"


def report(res: dict) -> str:
    m = res["main"]
    lines = [
        "# Field evaluation of the behavioural model",
        "",
        f"Sessions exported: {res['sessions_total']}. Evaluated: {res['sessions_evaluated']} "
        f"({res['positives']} positive, {res['negatives']} negative).",
        f"Excluded: {res['excluded']['unlabelled']} unlabelled, {res['excluded']['unscored']} not scored by the model, "
        f"{res['excluded']['bad_label']} with an unreadable label.",
        "",
        f"## Confusion matrix (flag when model_probability >= {m['threshold']})",
        "",
        "|  | Flagged | Not flagged |",
        "| --- | --- | --- |",
        f"| Policy-relevant behavior | {m['tp']} (TP) | {m['fn']} (FN) |",
        f"| Ordinary use | {m['fp']} (FP) | {m['tn']} (TN) |",
        "",
        f"- Precision: {fmt_rate(m['precision'])}",
        f"- Recall: {fmt_rate(m['recall'])}",
        f"- F1: {pct(m['f1'])}",
        f"- Specificity: {fmt_rate(m['specificity'])}",
        f"- Accuracy: {fmt_rate(m['accuracy'])}",
    ]
    if res["per_behavior"]:
        lines += ["", "## Detection by behavior", "", "| Behavior | Detected | Mean probability |", "| --- | --- | --- |"]
        for b, d in res["per_behavior"].items():
            lines.append(f"| {b} | {fmt_rate(d['detected'])} | {d['mean_probability']:.2f} |")
    if res["positives_without_behavior"]:
        lines.append(f"\n{res['positives_without_behavior']} positive session(s) were labelled `1` without naming a behavior.")
    if res["sensitivity"]:
        lines += ["", "## Other thresholds", "", "| Threshold | Precision | Recall | TP / FP / FN / TN |", "| --- | --- | --- | --- |"]
        for s in res["sensitivity"]:
            lines.append(f"| {s['threshold']} | {pct(s['precision']['value'])} | {pct(s['recall']['value'])} | {s['tp']} / {s['fp']} / {s['fn']} / {s['tn']} |")
    if res["bad_labels"]:
        lines += ["", "## Labels that could not be read", ""] + [f"- {b}" for b in res["bad_labels"]]
    if res["caveats"]:
        lines += ["", "## Read this before quoting these numbers", ""] + [f"- {c}" for c in res["caveats"]]
    lines += [
        "",
        "These results describe the model on the sessions above only. The synthetic-dataset metrics in "
        "`reports/metrics.json` measure how separable modelled behaviors are and are not comparable.",
    ]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", nargs="+", type=Path, help="field-data CSV export(s) with ground_truth filled in")
    ap.add_argument("--threshold", type=float, default=THRESHOLD)
    ap.add_argument("--json", type=Path, help="also write the full result as JSON")
    args = ap.parse_args(argv)

    res = evaluate(load_rows(args.csv), args.threshold)
    sys.stdout.write(report(res))
    if args.json:
        args.json.write_text(json.dumps(res, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
