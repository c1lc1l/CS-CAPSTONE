"""
compare_deploy_baselines.py

Re-runs the model-selection comparison with the Random Forest configured exactly as it ships
(sprint task T-04). The original comparison (train_evaluate.py -> reports/baseline_comparison.csv)
used an unregularised 400-tree forest; the deployed model is a regularised 150-tree forest with
isotonic calibration (export_deploy_model.py). ml/url/README.md asks for this re-run before
Chapter 4 says anything about why Random Forest was chosen.

Everything uses the identical domain-separated split as train_evaluate.py and export_deploy_model.py
(GroupShuffleSplit, test_size 0.20, seed 42; no registrable domain in both halves).

Protocol A, cross-validation on the training split (as train_evaluate.py did):
  StratifiedGroupKFold(3, shuffle, seed 42), F1-macro of each model's own predictions. The original
  unregularised forest is included so the earlier table can be checked for reproducibility.

Protocol B, the hold-out, as deployed:
  every model wrapped in the same isotonic calibration as the shipped model
  (CalibratedClassifierCV, cv=3, ensemble=False), fitted on the training split, then scored at the
  0.7 operating threshold. The shipped forest's row must reproduce reports/deploy_model_comparison.json.

Writes new files only; existing reports are untouched:
  reports/baseline_comparison_deploy_cv.csv
  reports/baseline_comparison_deploy_holdout.csv
  reports/baseline_comparison_deploy.json

    python ml/url/compare_deploy_baselines.py      (needs data/urls.csv from build_dataset.py)
"""

from __future__ import annotations

import hashlib
import json
import platform
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GroupShuffleSplit, StratifiedGroupKFold, cross_validate
from sklearn.naive_bayes import GaussianNB
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

sys.path.insert(0, str(Path(__file__).resolve().parent))
from features import FEATURE_NAMES  # noqa: E402

RANDOM_STATE = 42
OPERATING_THRESHOLD = 0.7
BASE = Path(__file__).resolve().parent
REPORTS = BASE / "reports"
DATA = BASE / "data" / "urls.csv"


def shipped_forest() -> RandomForestClassifier:
    # Identical to export_deploy_model.py.
    return RandomForestClassifier(
        n_estimators=150, max_depth=18, min_samples_leaf=10, class_weight="balanced",
        n_jobs=-1, random_state=RANDOM_STATE,
    )


def base_models() -> dict:
    # The three baselines are configured exactly as in train_evaluate.py.
    return {
        "Logistic Regression": make_pipeline(
            StandardScaler(), LogisticRegression(max_iter=1000, class_weight="balanced")),
        "Decision Tree": DecisionTreeClassifier(class_weight="balanced", random_state=RANDOM_STATE),
        "Naive Bayes": GaussianNB(),
        "Random Forest (shipped configuration)": shipped_forest(),
    }


def calibrated(model):
    return CalibratedClassifierCV(estimator=model, method="isotonic", cv=3, ensemble=False)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    started = time.time()
    df = pd.read_csv(DATA)
    X, y, groups = df[FEATURE_NAMES], df["label"].astype(int), df["group"]
    tr, te = next(GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=RANDOM_STATE).split(X, y, groups=groups))
    X_tr, X_te = X.iloc[tr], X.iloc[te]
    y_tr, y_te = y.iloc[tr], y.iloc[te].to_numpy()
    shared = len(set(groups.iloc[tr]) & set(groups.iloc[te]))
    print(f"split: train={len(tr)} test={len(te)} shared domains={shared} (must be 0)")
    if shared:
        print("domain leakage across the split; refusing to report", file=sys.stderr)
        return 1

    # ---- Protocol A: grouped 3-fold CV on the training split -----------------------------------
    cv_models = {
        **base_models(),
        "Random Forest (shipped, calibrated)": calibrated(shipped_forest()),
        "Random Forest (original, unregularised)": RandomForestClassifier(
            n_estimators=400, class_weight="balanced", n_jobs=-1, random_state=RANDOM_STATE),
    }
    folds = StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=RANDOM_STATE)
    cv_rows = []
    for name, model in cv_models.items():
        t0 = time.time()
        r = cross_validate(model, X_tr, y_tr, groups=groups.iloc[tr], cv=folds, scoring="f1_macro", n_jobs=1)
        scores = [round(float(s), 4) for s in r["test_score"]]
        cv_rows.append({
            "model": name,
            "f1_macro_mean": round(float(np.mean(r["test_score"])), 4),
            "f1_macro_std": round(float(np.std(r["test_score"])), 4),
            "fold_1": scores[0], "fold_2": scores[1], "fold_3": scores[2],
        })
        print(f"[A] {name:42s} f1_macro {cv_rows[-1]['f1_macro_mean']:.4f} +/- {cv_rows[-1]['f1_macro_std']:.4f}  ({time.time() - t0:.0f}s)")
    cv_table = pd.DataFrame(cv_rows).sort_values("f1_macro_mean", ascending=False)

    # ---- Protocol B: calibrated models on the hold-out, scored at the operating threshold ------
    holdout_rows = []
    for name, model in base_models().items():
        t0 = time.time()
        m = calibrated(model).fit(X_tr, y_tr)
        p = m.predict_proba(X_te)[:, 1]
        at = (p >= OPERATING_THRESHOLD).astype(int)
        half = (p >= 0.5).astype(int)
        tn, fp, fn, tp = (int(v) for v in confusion_matrix(y_te, at, labels=[0, 1]).ravel())
        holdout_rows.append({
            "model": name,
            "roc_auc": round(float(roc_auc_score(y_te, p)), 4),
            "pr_auc": round(float(average_precision_score(y_te, p)), 4),
            "precision_at_0.7": round(float(precision_score(y_te, at, zero_division=0)), 4),
            "recall_at_0.7": round(float(recall_score(y_te, at, zero_division=0)), 4),
            "f1_at_0.7": round(float(f1_score(y_te, at, zero_division=0)), 4),
            "f1_macro_at_0.5": round(float(f1_score(y_te, half, average="macro")), 4),
            "brier": round(float(brier_score_loss(y_te, p)), 4),
            # Confusion matrix at the operating threshold (positive = phishing).
            "tp_at_0.7": tp, "fp_at_0.7": fp, "fn_at_0.7": fn, "tn_at_0.7": tn,
        })
        print(f"[B] {name:42s} roc_auc {holdout_rows[-1]['roc_auc']:.4f}  f1@0.7 {holdout_rows[-1]['f1_at_0.7']:.4f}  ({time.time() - t0:.0f}s)")
    holdout_table = pd.DataFrame(holdout_rows).sort_values("f1_at_0.7", ascending=False)

    # The shipped forest must reproduce the figures recorded when the deployed model was exported.
    recorded = json.loads((REPORTS / "deploy_model_comparison.json").read_text(encoding="utf-8"))["compact_model"]
    shipped = next(r for r in holdout_rows if r["model"] == "Random Forest (shipped configuration)")
    reproduced = {k: (shipped[k], recorded[k]) for k in ("roc_auc", "pr_auc", "precision_at_0.7", "recall_at_0.7", "f1_at_0.7")}
    reproduces = all(a == b for a, b in reproduced.values())
    print(f"shipped forest reproduces deploy_model_comparison.json: {reproduces}")

    REPORTS.mkdir(exist_ok=True)
    cv_table.to_csv(REPORTS / "baseline_comparison_deploy_cv.csv", index=False)
    holdout_table.to_csv(REPORTS / "baseline_comparison_deploy_holdout.csv", index=False)
    report = {
        "purpose": "model selection re-run with the Random Forest as shipped (sprint task T-04)",
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "environment": {
            "python": platform.python_version(),
            "scikit_learn": sklearn.__version__,
            "numpy": np.__version__,
            "pandas": pd.__version__,
        },
        "data": {"file": "ml/url/data/urls.csv", "sha256": sha256(DATA), "rows": int(len(df)), "features": len(FEATURE_NAMES)},
        "split": {"method": "GroupShuffleSplit by registrable domain", "test_size": 0.20, "random_state": RANDOM_STATE,
                  "train": int(len(tr)), "test": int(len(te)), "shared_domains": shared},
        "protocol_a": {
            "description": "StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=42) on the training split; "
                           "F1-macro of each model's own predictions (as train_evaluate.py)",
            "results": cv_table.to_dict(orient="records"),
        },
        "protocol_b": {
            "description": "each model wrapped in CalibratedClassifierCV(isotonic, cv=3, ensemble=False), fitted on the "
                           "training split, scored on the domain-separated hold-out at threshold 0.7",
            "results": holdout_table.to_dict(orient="records"),
        },
        "shipped_model_reproduces_recorded_metrics": reproduces,
        "shipped_vs_recorded": {k: {"now": a, "recorded": b} for k, (a, b) in reproduced.items()},
        "runtime_seconds": round(time.time() - started, 1),
    }
    (REPORTS / "baseline_comparison_deploy.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("\nProtocol A (grouped 3-fold CV, F1-macro):")
    print(cv_table.to_string(index=False))
    print("\nProtocol B (calibrated, hold-out, threshold 0.7):")
    print(holdout_table.to_string(index=False))
    print(f"\nwrote reports/baseline_comparison_deploy_*.csv and .json in {report['runtime_seconds']}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
