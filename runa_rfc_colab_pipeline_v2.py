# ============================================================
# RUNA - Random Forest Classifier pipeline (Google Colab)
# Dataset: PhiUSIIL Phishing URL (UCI id=967, ~235K labeled URLs)
#
# This is the corrected, full chronological version. It fixes:
#   1. ValueError on string columns (URL/Domain/TLD/Title are not numeric)
#   2. OOB score = 1.0 / suspicious 100% accuracy caused by feature leakage
#      (URLSimilarityIndex, LineOfCode, NoOfExternalRef, NoOfImage, NoOfJS,
#       NoOfSelfRef, LargestLineLength, NoOfCSS all leak the label)
#   3. Random-split leakage via repeated domains (domain-separated split added)
#
# Paste each "CELL n" block into its own Colab cell, in order, in a
# FRESH runtime (Runtime -> Run all is safest after any disconnect,
# since a full restart wipes both variables AND pip-installed packages).
# ============================================================

# ---- CELL 1: install packages ----
!pip -q install ucimlrepo scikit-learn pandas numpy matplotlib seaborn joblib


# ---- CELL 2: imports and constants ----
import os
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

from sklearn.model_selection import (
    train_test_split, cross_validate, cross_val_score,
    GroupShuffleSplit, StratifiedKFold)
from sklearn.ensemble import RandomForestClassifier
from sklearn.tree import DecisionTreeClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import GaussianNB
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import (
    classification_report, ConfusionMatrixDisplay,
    roc_auc_score, average_precision_score,
    brier_score_loss, precision_score, recall_score)
from sklearn.calibration import CalibratedClassifierCV, CalibrationDisplay
import joblib

RANDOM_STATE = 42  # pinned everywhere for thesis reproducibility


# ---- CELL 3: load raw dataset, keep Domain for grouping ----
from ucimlrepo import fetch_ucirepo

ds = fetch_ucirepo(id=967)  # PhiUSIIL Phishing URL dataset
X_raw = ds.data.features.copy()
y_raw = ds.data.targets.iloc[:, 0]

print(X_raw.shape)
print(y_raw.value_counts())

# Confirm which value means "phishing" against ds.metadata, then set this:
POS_LABEL = 1
y = (y_raw == POS_LABEL).astype(int)

# Keep Domain separately for the domain-level split later (not a model feature).
groups = X_raw["Domain"].fillna("unknown_domain") if "Domain" in X_raw.columns else None


# ---- CELL 4: clean to numeric-only features (fixes the ValueError) ----
non_numeric = X_raw.select_dtypes(exclude=["number"]).columns.tolist()
print("Dropping non-numeric columns (not usable by RFC directly):", non_numeric)

X = X_raw.select_dtypes(include=["number"]).copy()
print("Remaining feature matrix:", X.shape)
print("dtypes now:", X.dtypes.unique())

print("null values:", int(X.isna().sum().sum()))
y.value_counts().sort_index().plot(kind="bar", title="Class balance")
plt.xticks([0, 1], ["legitimate", "phishing"], rotation=0)
plt.show()


# ---- CELL 5: leakage diagnostic - class-overlap check ----
diagnostics = []
for col in X.columns:
    v0 = set(X.loc[y == 0, col].dropna().unique())
    v1 = set(X.loc[y == 1, col].dropna().unique())
    diagnostics.append({
        "feature": col,
        "unique_legitimate": len(v0),
        "unique_phishing": len(v1),
        "shared_values": len(v0 & v1),
        "completely_separates_classes": len(v0 & v1) == 0
    })
leakage_check = pd.DataFrame(diagnostics).sort_values(
    ["completely_separates_classes", "shared_values"], ascending=[False, True])
print("Potential leakage features (check top rows):")
print(leakage_check.head(15).to_string(index=False))


# ---- CELL 6: leakage diagnostic - single-feature AUC ----
# Any feature that alone produces ROC-AUC above ~0.95 is very likely leaking
# the label rather than describing a genuine, generalizable URL property.
single_feature_scores = []
for col in X.columns:
    try:
        score = cross_val_score(
            RandomForestClassifier(n_estimators=100, random_state=RANDOM_STATE, n_jobs=-1),
            X[[col]], y, cv=3, scoring="roc_auc"
        ).mean()
    except Exception:
        score = np.nan
    single_feature_scores.append((col, score))

single_feat_df = pd.DataFrame(single_feature_scores, columns=["feature", "solo_auc"]) \
    .sort_values("solo_auc", ascending=False)
print(single_feat_df.head(15).to_string(index=False))


# ---- CELL 7: drop confirmed leaky columns ----
# Confirmed via CELL 6 on the PhiUSIIL dataset: these scored 0.95-0.996 solo AUC.
# URLSimilarityIndex compares a page against its claimed brand identity, which is
# effectively circular with the phishing label. The page-structure counts
# (LineOfCode, NoOfExternalRef, NoOfImage, NoOfJS, NoOfSelfRef, LargestLineLength,
# NoOfCSS) leak because legitimate vs. phishing pages were likely collected
# through different pipelines. Re-verify against your own CELL 6 output before
# reusing this list on a different run/date.
LEAKY_COLUMNS = [
    "URLSimilarityIndex",
    "LineOfCode",
    "NoOfExternalRef",
    "NoOfImage",
    "NoOfJS",
    "NoOfSelfRef",
    "LargestLineLength",
    "NoOfCSS",
]

X_safe = X.drop(columns=LEAKY_COLUMNS, errors="ignore")
print("Cleaned feature matrix:", X_safe.shape)


# ---- CELL 8: baseline random 80/20 split, train RFC on cleaned features ----
X_train, X_test, y_train, y_test = train_test_split(
    X_safe, y, test_size=0.20, stratify=y, random_state=RANDOM_STATE)

rf = RandomForestClassifier(
    n_estimators=500,
    class_weight="balanced",
    oob_score=True,        # built-in unbiased validation estimate (supporting evidence only)
    n_jobs=-1,
    random_state=RANDOM_STATE)
rf.fit(X_train, y_train)

print("OOB score (internal training estimate only):", round(rf.oob_score_, 4))

y_pred = rf.predict(X_test)
y_proba = rf.predict_proba(X_test)[:, list(rf.classes_).index(1)]

print(classification_report(y_test, y_pred, target_names=["legitimate", "phishing"]))
print("Held-out test ROC-AUC:", round(roc_auc_score(y_test, y_proba), 4))
print("Held-out test PR-AUC :", round(average_precision_score(y_test, y_proba), 4))

ConfusionMatrixDisplay.from_predictions(
    y_test, y_pred, cmap="Blues", display_labels=["legitimate", "phishing"])
plt.title("Confusion matrix - random 80/20 split (leak-free features)")
plt.show()


# ---- CELL 9: domain-separated split - the realistic, defense-safe estimate ----
# Same domain's URLs never appear in both train and test. Report this
# number, alongside CELL 8's, as your main result.
if groups is not None:
    gss = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=RANDOM_STATE)
    train_idx, test_idx = next(gss.split(X_safe, y, groups=groups))

    X_train_g, X_test_g = X_safe.iloc[train_idx], X_safe.iloc[test_idx]
    y_train_g, y_test_g = y.iloc[train_idx], y.iloc[test_idx]

    rf_g = RandomForestClassifier(
        n_estimators=500, class_weight="balanced", oob_score=True,
        n_jobs=-1, random_state=RANDOM_STATE)
    rf_g.fit(X_train_g, y_train_g)

    y_pred_g = rf_g.predict(X_test_g)
    y_proba_g = rf_g.predict_proba(X_test_g)[:, list(rf_g.classes_).index(1)]

    print("Domain-separated OOB score:", round(rf_g.oob_score_, 4))
    print(classification_report(y_test_g, y_pred_g, target_names=["legitimate", "phishing"]))
    print("Domain-separated ROC-AUC:", round(roc_auc_score(y_test_g, y_proba_g), 4))

    ConfusionMatrixDisplay.from_predictions(
        y_test_g, y_pred_g, cmap="Greens", display_labels=["legitimate", "phishing"])
    plt.title("Confusion matrix - domain-separated split (leak-free features)")
    plt.show()
else:
    print("No Domain column found - skipping domain-separated split.")


# ---- CELL 10: 5-fold stratified cross-validation on cleaned features ----
scoring = ["accuracy", "precision_macro", "recall_macro", "f1_macro", "roc_auc"]
skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
cv = cross_validate(rf, X_safe, y, cv=skf, scoring=scoring, n_jobs=-1)

cv_table = pd.DataFrame({
    "metric": scoring,
    "mean": [round(cv[f"test_{m}"].mean(), 4) for m in scoring],
    "std":  [round(cv[f"test_{m}"].std(), 4) for m in scoring]})
print(cv_table)  # -> paste into Chapter 4 results table


# ---- CELL 11: baseline model comparison (numerically justifies choosing RFC) ----
models = {
    "Logistic Regression": make_pipeline(
        StandardScaler(), LogisticRegression(max_iter=2000, class_weight="balanced")),
    "Decision Tree": DecisionTreeClassifier(class_weight="balanced", random_state=RANDOM_STATE),
    "Naive Bayes": GaussianNB(),
    "Random Forest": rf,
}
rows = []
for name, m in models.items():
    r = cross_validate(m, X_train, y_train, cv=5, scoring="f1_macro", n_jobs=-1)
    rows.append((name, round(r["test_score"].mean(), 4), round(r["test_score"].std(), 4)))
compare = pd.DataFrame(rows, columns=["model", "f1_mean", "f1_std"])
print(compare)  # -> Chapter 4 comparison table


# ---- CELL 12: probability calibration (makes the 0.7 threshold meaningful) ----
cal = CalibratedClassifierCV(estimator=rf, method="isotonic", cv=3)
cal.fit(X_train, y_train)
p_cal = cal.predict_proba(X_test)[:, 1]

print("Brier score (raw):       ", round(brier_score_loss(y_test, y_proba), 4))
print("Brier score (calibrated):", round(brier_score_loss(y_test, p_cal), 4))

CalibrationDisplay.from_predictions(y_test, y_proba, n_bins=15, name="raw")
CalibrationDisplay.from_predictions(y_test, p_cal, n_bins=15, name="calibrated")
plt.title("Calibration curve")
plt.show()


# ---- CELL 13: threshold analysis (ties to CONFIDENCE_THRESHOLD = 0.7) ----
for t in [0.5, 0.7, 0.9]:
    yhat = (p_cal >= t).astype(int)
    print(f"threshold={t}: precision={precision_score(y_test, yhat):.3f} "
          f"recall={recall_score(y_test, yhat):.3f}")


# ---- CELL 14: feature importance (defense explainability slide) ----
imp = pd.Series(rf.feature_importances_, index=X_safe.columns).sort_values()
imp.tail(15).plot(kind="barh", title="Top 15 features driving predictions (leak-free)")
plt.tight_layout()
plt.show()


# ---- CELL 15: save artifacts to Google Drive ----
from google.colab import drive
drive.mount("/content/drive")

out = "/content/drive/MyDrive/runa_ml/"
os.makedirs(out, exist_ok=True)
joblib.dump(cal, out + "runa_rfc_calibrated.joblib")
cv_table.to_csv(out + "cv_metrics.csv", index=False)
compare.to_csv(out + "baseline_comparison.csv", index=False)
leakage_check.to_csv(out + "leakage_diagnostic.csv", index=False)
single_feat_df.to_csv(out + "solo_feature_auc.csv", index=False)
print("saved to", out)


# ---- CELL 16: inference demo + risk-tier mapping ----
def threat_tier(p: float) -> str:
    """Mirror of RUNA's escalation design: low-confidence cases
    escalate to admin review instead of auto-executing."""
    if p >= 0.9:
        return "HIGH - require admin approval"
    if p >= 0.7:
        return "MEDIUM - allow with logging"
    return "LOW"

sample = X_test.iloc[[0]]
p = float(cal.predict_proba(sample)[0, 1])
print(f"P(phishing) = {p:.3f} -> {threat_tier(p)}")

# In the RUNA prototype, python-service/service.py loads the saved model:
#   import joblib
#   model = joblib.load("runa_rfc_calibrated.joblib")
#   p = model.predict_proba(feature_vector)[0, 1]


# ---- CELL 17: reproducibility record ----
!pip freeze > /content/drive/MyDrive/runa_ml/requirements.txt
print("library versions pinned to requirements.txt")


# ============================================================
# TROUBLESHOOTING NOTES (from this thesis's debugging history)
# ============================================================
#
# 1. ValueError: could not convert string to float
#    Cause: X still contains text columns (URL, Domain, TLD, Title).
#    Fix: CELL 4 - X = X_raw.select_dtypes(include=["number"]).copy()
#
# 2. OOB score = 1.0 / accuracy = 1.00 across ALL models (RF, Logistic
#    Regression, Decision Tree, Naive Bayes)
#    Cause: feature leakage, not a well-performing model. When even weak
#    baselines hit ~100%, a feature is directly encoding the label.
#    Fix: CELL 6 (solo-feature AUC) isolates the exact leaking column(s);
#    CELL 7 drops them before retraining.
#
# 3. NameError: name 'X' is not defined
#    Cause: Colab runtime disconnected/restarted; variables from earlier
#    cells no longer exist even though old output is still visible.
#    Fix: re-run all setup cells from the top (Runtime -> Run all).
#
# 4. ModuleNotFoundError: No module named 'ucimlrepo'
#    Cause: a FULL runtime restart (not just a disconnect) also wipes
#    pip-installed packages, not just variables.
#    Fix: re-run CELL 1 (!pip install ...) before re-running anything else.
# ============================================================
