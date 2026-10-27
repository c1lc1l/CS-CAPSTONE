# URL threat classifier: offline evaluation

| Field | Value |
|---|---|
| Evidence class | offline (public PhiUSIIL dataset, UCI id 967; not field data) |
| Commit | `1d65e0929aa253b1a73df214eb2c632c153d3e5b` (branch `sprint/thesis-deadline`) |
| Generated | 2026-10-27T13:45:43.271Z |
| Environment | Windows_NT 10.0.19045 (x64); AMD Ryzen 5 5600G with Radeon Graphics x12; 15.3 GB RAM; Node v22.19.0; Python 3.13.7 |

**Uncommitted changes to tracked files (4):** `D "Agentic RPA Thesis Rationale (1).md"`, `D "Agentic RPA Thesis Rationale.md"`, `M docs/evidence/ml-offline/url_threat_classifier.md`, `M docs/evidence/ml-simulated/behavioural_anomaly_model.md`. Results may not match the commit exactly if these touch tested code.

Source files: `ml/url/reports/metrics.json`, `ml/url/reports/deploy_model_comparison.json`, `ml/url/reports/baseline_comparison_deploy.json`. Figures are copied by this script, not typed.

Dataset: 219043 unique hosts, 84251 phishing (38.5%), 20 host-only lexical features. Split: domain-separated (GroupShuffleSplit); no domain spans train/test.

## Deployed (shipped) model on the hold-out

| Metric | Evaluation model | Deployed model |
|---|---|---|
| roc_auc | 0.8796 | 0.8956 |
| pr_auc | 0.8943 | 0.9043 |
| precision_at_0.7 | 0.9746 | 0.9704 |
| recall_at_0.7 | 0.5511 | 0.6217 |
| f1_at_0.7 | 0.7040 | 0.7579 |
| size_mb | 819.7000 | 15.6000 |

Deployed band composition on the hold-out:

| Band | Hosts | Share | Phishing rate |
|---|---|---|---|
| benign | 28884 | 0.5939 | 0.1559 |
| suspicious | 5986 | 0.1231 | 0.6051 |
| malicious | 13761 | 0.2830 | 0.9704 |

## Model selection with the forest as shipped

Protocol A: StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=42) on the training split; F1-macro of each model's own predictions (as train_evaluate.py).

| Model | F1-macro mean | Std | Fold 1 | Fold 2 | Fold 3 |
|---|---|---|---|---|---|
| Random Forest (shipped, calibrated) | 0.8129 | 0.0110 | 0.8141 | 0.8257 | 0.7990 |
| Random Forest (shipped configuration) | 0.8120 | 0.0081 | 0.8123 | 0.8217 | 0.8019 |
| Logistic Regression | 0.8025 | 0.0055 | 0.8030 | 0.8090 | 0.7955 |
| Random Forest (original, unregularised) | 0.7934 | 0.0083 | 0.7950 | 0.8027 | 0.7826 |
| Decision Tree | 0.7760 | 0.0101 | 0.7803 | 0.7857 | 0.7621 |
| Naive Bayes | 0.6880 | 0.0113 | 0.7028 | 0.6859 | 0.6754 |

Protocol B: each model wrapped in CalibratedClassifierCV(isotonic, cv=3, ensemble=False), fitted on the training split, scored on the domain-separated hold-out at threshold 0.7.

| Model | ROC-AUC | PR-AUC | Precision@0.7 | Recall@0.7 | F1@0.7 | Brier |
|---|---|---|---|---|---|---|
| Logistic Regression | 0.8861 | 0.8948 | 0.9675 | 0.6329 | 0.7652 | 0.1141 |
| Decision Tree | 0.8180 | 0.7843 | 0.9081 | 0.6583 | 0.7633 | 0.1426 |
| Random Forest (shipped configuration) | 0.8956 | 0.9043 | 0.9704 | 0.6217 | 0.7579 | 0.1134 |
| Naive Bayes | 0.8539 | 0.8417 | 0.9437 | 0.5506 | 0.6954 | 0.1373 |

Shipped forest reproduces the recorded deployment figures: **yes**. Environment of that run: Python 3.13.7, scikit-learn 1.5.2; data SHA-256 `81446b3c30993d8f8104205cfff03fc4796d06173d70144c4845233ee93c5ebe`.
