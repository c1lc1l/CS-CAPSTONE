# Chapter 4 evidence index

**As of:** commit `1d65e09`, 2026-10-27. Figures live in the linked files, which scripts generate; this index only says where each item is and whether it can be used yet.

Statuses: **available** (generated and committed), **pending** (needs an action listed), **blocked** (needs authorization or a decision).

## B. Presentation of Data

| Template item | Evidence | Class | Status |
|---|---|---|---|
| Functional test results (automated) | [automated/2026-10-27_1d65e09_tests.md](automated/2026-10-27_1d65e09_tests.md), sections "Functional areas" and "All suites" | offline | **available**: 38 of 38 suites passed |
| Security control and approval workflow tests (automated) | Same file, section "Security and approval safeguards: test cases" | offline | **available**: every listed case passed, including the offline-approval and duplicate-decision tests |
| Security and approval tests on the deployed cloud | The Lambda changes in change-log entries CL-014 and CL-015 are tested in code but not deployed | offline | **blocked**: redeploy needs authorization, then `node scripts/check_live_readiness.mjs` |
| Random Forest evaluation: URL threat model, including Random Forest vs Logistic Regression | [ml-offline/url_threat_classifier.md](ml-offline/url_threat_classifier.md) | offline (public PhiUSIIL dataset) | **available** |
| Behavioural anomaly model evaluation | [ml-simulated/behavioural_anomaly_model.md](ml-simulated/behavioural_anomaly_model.md) | **simulated (synthetic reference dataset)** | **available**; must be captioned as synthetic, not real-world accuracy |
| Behavioural model on real sessions | `field/` (empty) | field | **blocked**: authorized field testing (E-1, E-2) |
| Functional and integration scenarios in the lab (A1-I2) | `field/` (empty) | field | **blocked**: authorization, consent, release candidate |
| Malware scanning (ClamAV) | [../status/RUNA_CLAMAV_PLAN.md](../status/RUNA_CLAMAV_PLAN.md) acceptance tests M-1 to M-4 | field | **blocked**: decision D-1; until then report limitation L-01 |
| Windows build and checksum | [build/2026-10-27_302c0cf_build.md](build/2026-10-27_302c0cf_build.md) | offline | **pending**: this records the 2026-10-15 exe, which predates every sprint fix; the release candidate's record replaces it |
| Hardware usage and latency | `field/` (empty) | field | **blocked**: field testing (E-7, E-8) |
| SUS, ISO/IEC 25010 survey, respondent profile | `field/` (empty) | field | **blocked**: decision D-4, instruments, respondents |
| Deployment configuration | `deployment/` (none yet) | offline | **blocked**: AWS login expired on the development PC |

## C. Analysis and Interpretation: limitations

| Item | Evidence | Status |
|---|---|---|
| Observed limitations, each with how it was observed | [limitations.md](limitations.md) (L-01 to L-19) | **available**; statuses updated 2026-10-27 |
| Pending field evidence | [field/README.md](field/README.md) and the sprint plan's pending experiments | **blocked** until authorization |

## How to refresh

```bash
npm test                                   # must pass first
node scripts/evidence_report.mjs tests     # automated/<date>_<commit>_tests.md and .log
node scripts/evidence_report.mjs ml        # ml-offline/ and ml-simulated/
node scripts/evidence_report.mjs build     # after npm run build:win, for the release candidate
node scripts/check_live_readiness.mjs      # after aws login --profile Marika
```

Keep the offline, simulated and field classes in separate tables in the chapter, and quote the commit or build checksum each figure came from.
