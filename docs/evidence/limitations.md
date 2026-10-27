# Observed limitations

Each limitation names how it was observed. "Code inspection" means read in the source; "offline measurement" means a script was run on a development PC; "simulated" means the synthetic reference dataset; "field" means authorized lab testing. **No field observations exist yet.**

Status: `open` (a fix is planned in the sprint), `decision` (waiting on an adviser decision), `accepted` (to be stated as a limitation in Chapters 4 and 5).

| ID | Limitation | Observed by | Evidence | Status |
|---|---|---|---|---|
| L-01 | No ClamAV scanning. Removable drives get an EICAR test-signature check of top-level files only (at most 64 files per drive, 4 MB each), and only while a student is signed in | Code inspection | `python-service/enforcement/usb_mount_scan.py`; `python-service/requirements-sidecar.txt` has no ClamAV client | decision (D-1) |
| L-02 | Blocked sites are detected from browser history after the visit (about every 15 s) and the browser is closed; private windows leave no history; nothing runs while no student is signed in | Code inspection | `electron/enforcement/studentRuntimeEnforcement.ts`, `python-service/enforcement/chrome_history.py`; `docs/FIELD_TEST_PROTOCOL.md` section 5 | accepted |
| L-03 | The URL threat model runs only on a manual site check, not on actual browsing | Code inspection | `src/app/components/StudentDashboard.tsx`, `src/app/components/LabMonitoringPanel.tsx` | accepted |
| L-04 | URL model uses host-only features (path and query discarded to remove a dataset collection artifact), binary labels, a single corpus | Offline measurement | `ml/url/README.md` | accepted |
| L-05 | Behavioural model trained and evaluated on a synthetic reference dataset; real-world detection accuracy unknown until field evaluation | Simulated | `ml/behavioral/README.md`, `ml/behavioral/reports/metrics.json` | accepted |
| L-06 | `distinct_domains` counts only blocked or flagged domains in the app but all browsed domains in the training data. Setting it to 0 moved the mean anomaly probability of synthetic normal sessions from 0.041 to 0.044 | Offline measurement | Audit check V10 (`docs/status/RUNA_PROGRESS_BASELINE.md`); `src/app/agentic/sessionFeatures.ts`, `ml/behavioral/simulate.py` | accepted |
| L-07 | Knowledge-base retrieval has no minimum relevance score, so off-topic questions still receive unrelated policy excerpts; the knowledge base holds two team-written documents and no academic sources | Offline measurement | Audit check V9; `aws/lambda/runa_ai_task_handler.py:89-142`; `knowledge/` | open (T-14) |
| L-08 | Confidence values attached to proposed actions are fixed per source (0.8 to 0.9), not model outputs; risk tiers come from a fixed rule table | Code inspection | `src/app/agentic/riskClassifier.ts`; `ProductivityAssistant.tsx`, `LabMonitoringPanel.tsx` | decision (D-2) |
| L-09 | The tamper-evident chain covers each PC's latest 500 local rows; a row stripped of its hash makes the verifier re-anchor; the cloud audit table is not chained and is changed by privacy erase and retention | Code inspection | `electron/auditChain.ts:94-130`, `electron/main.ts` (`setAuditRows`), `aws/lambda/runa_audit_handler.py` | decision (D-3), open (T-16) |
| L-10 | An approval decided while the cloud is unreachable is overwritten by the next cloud read, so the request shows as pending again | Code inspection (not yet reproduced on a PC) | `electron/main.ts` `readQueueShared` / `writeQueueShared` | decision (D-6), open (T-18) |
| L-11 | Student identity is self-asserted (class code plus student number or email) | Code inspection | `README.md` "Who can do what"; `docs/FIELD_TEST_PROTOCOL.md` section 5 | accepted |
| L-12 | Lab IDs 08 to 12 are fixed in code | Code inspection | `electron/main.ts` `COMLAB_STATION_IDS`; `src/app/data/comlabs` | accepted |
| L-13 | The AWS account allows 10 concurrent Lambda executions for all PCs (handoff, 2026-10-15). The live value could not be re-checked on 2026-10-27 because the AWS login session had expired | Prior record; live check blocked | `handoff-runa.md`; `docs/DEPLOYMENT_CHECKLIST.md` | open (T-03) |
| L-14 | Approval requests (requester email, escalation text) are not covered by the privacy erase or the retention sweep | Code inspection | `aws/lambda/runa_audit_handler.py` `_op_privacy_erase`, `_op_retention_sweep` | open (T-21) |
| L-15 | Cloned PCs with identical hostnames count as one machine; exam mode clears the clipboard every 100 ms and cannot stop typing or photos; time rules use a fixed UTC+8 offset | Code inspection | `docs/FIELD_TEST_PROTOCOL.md` section 5 | accepted |
| L-16 | The exe is not code-signed, so Windows SmartScreen asks before the first run | Code inspection | `package.json` build settings | accepted |
| L-17 | Relative file paths inside a person's own Runa folder are still written to audit rows | Code inspection | `electron/main.ts` `runaFiles:*` handlers; change log CL-004 | decision |
