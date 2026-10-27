# Behavioural anomaly model: evaluation on the synthetic reference dataset

| Field | Value |
|---|---|
| Evidence class | simulated (synthetic reference dataset; not real-world detection accuracy) |
| Commit | `1d65e0929aa253b1a73df214eb2c632c153d3e5b` (branch `sprint/thesis-deadline`) |
| Generated | 2026-10-27T13:45:43.271Z |
| Environment | Windows_NT 10.0.19045 (x64); AMD Ryzen 5 5600G with Radeon Graphics x12; 15.3 GB RAM; Node v22.19.0; Python 3.13.7 |

**Uncommitted changes to tracked files (4):** `D "Agentic RPA Thesis Rationale (1).md"`, `D "Agentic RPA Thesis Rationale.md"`, `M docs/evidence/ml-offline/url_threat_classifier.md`, `M docs/evidence/ml-simulated/behavioural_anomaly_model.md`. Results may not match the commit exactly if these touch tested code.

Source file: `ml/behavioral/reports/metrics.json` (written by `ml/behavioral/train_evaluate.py`). These figures measure how separable the modelled behaviours are. They are not field results; field results go in `docs/evidence/field/` after authorized testing.

Dataset: 4000 sessions, 478 anomalous (11.95%), 17 features. Source: synthetic reference dataset (see simulate.py) - not real-world detection accuracy.

| Threshold | Precision | Recall | F1 | Flagged |
|---|---|---|---|---|
| 0.5 | 0.8955 | 0.6250 | 0.7362 | 67 |
| 0.7 | 0.9592 | 0.4896 | 0.6483 | 49 |
| 0.9 | 1.0000 | 0.2812 | 0.4390 | 27 |

ROC-AUC 0.9271; PR-AUC 0.8210; OOB 0.9275; Brier (calibrated) 0.0449; maximum single-feature AUC 0.6090 (leakage screen passed).

| Model (5-fold F1-macro on the training split) | Mean | Std |
|---|---|---|
| Random Forest | 0.7650 | 0.0175 |
| Decision Tree | 0.7274 | 0.0287 |
| Naive Bayes | 0.6859 | 0.0332 |
| Logistic Regression | 0.6497 | 0.0230 |
