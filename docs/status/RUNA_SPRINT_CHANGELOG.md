# RUNA Sprint Change Log

One entry per change on the branch `sprint/thesis-deadline`. Each entry lists the files touched, the tests run with their results, and the commit hash. A commit cannot contain its own hash, so each entry's hash is filled in by the next commit.

Test counts are taken from the `npm test` output of the commit named in the entry.

| ID | Date | Task | Commit | Tests |
|---|---|---|---|---|
| CL-001 | 2026-10-27 | Audit reports and deadline sprint plan | `60d5733` | none (documentation) |
| CL-002 | 2026-10-27 | T-01 local approval authorization defect | `045b162` | 33 suites passed (250 JS, 196 Python) |
| CL-003 | 2026-10-27 | T-13 local audit attribution guard | `32c94f9` | 34 suites passed (267 JS, 196 Python) |
| CL-004 | 2026-10-27 | T-02 audit data minimization | `7a912be` | 35 suites passed (277 JS, 196 Python); renderer type check clean |
| CL-005 | 2026-10-27 | T-07 reproducible evidence reports (tooling) | `6fc3279` | 36 suites passed (281 JS, 196 Python) |
| CL-006 | 2026-10-27 | T-04 URL model selection re-run with the shipped forest | `10791ce` | offline ML run, reproduced twice; app code unchanged |
| CL-007 | 2026-10-27 | T-03 read-only live readiness check (script; live run blocked) and T-05 ClamAV plan | `17afce4` | 37 suites passed (287 JS, 196 Python) |
| CL-008 | 2026-10-27 | Fix: evidence report credited Python results to the wrong suites | `302c0cf` | 37 suites passed (288 JS, 196 Python) |
| CL-009 | 2026-10-27 | First Chapter 4 evidence set (tests, build checksums, ML tables) | `5adfb13` | evidence of `302c0cf`: 37 suites passed (288 JS, 196 Python) |
| CL-010 | 2026-10-27 | Security-case table in the test evidence; RAG minimum analysis (T-14) | `08fb180` | 37 suites passed (289 JS, 196 Python) |
| CL-011 | 2026-10-27 | Fix: two unittest cases missing from the security table | `54ac377` | 37 suites passed (290 JS, 196 Python) |
| CL-012 | 2026-10-27 | Test evidence for `54ac377` (with the 169-case security table) | `c7e2713` | 37 suites passed (290 JS, 196 Python); 169 of 169 security cases passed |
| CL-013 | 2026-10-27 | T-18 Issue A: approvals require a cloud-confirmed decision (desktop) | `49ccf5c` | 38 suites passed (309 JS, 196 Python); renderer type check clean |
| CL-014 | 2026-10-27 | T-18 Issue A: one decision per request in the approvals Lambda (**code only, not deployed**) | `4774b8b` | 38 suites passed (309 JS, 202 Python) |
| CL-015 | 2026-10-27 | T-21 Issue B: approval requests in privacy export, erase and retention (**code only, not deployed**) | `5cd1f6a` | 38 suites passed (309 JS, 206 Python) |
| CL-016 | 2026-10-27 | ClamAV minimum safe implementation and acceptance tests (plan only); functional-area evidence table; release-blocker register; limitations | `adcf000` | 38 suites passed (310 JS, 206 Python) |
| CL-017 | 2026-10-27 | Fix: security table missed the new approval and privacy tests; record dates corrected | `1d65e09` | 38 suites passed (310 JS, 206 Python) |
| CL-018 | 2026-10-27 | Chapter 4 evidence set for `1d65e09` and the evidence index | see entry | 38 suites passed (310 JS, 206 Python); 202 of 202 safeguard cases passed |

---

## CL-001: audit reports and deadline sprint plan

- **Date:** 2026-10-27
- **Task:** sprint setup
- **Files added:** `docs/status/RUNA_PROGRESS_BASELINE.md`, `docs/status/RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md`, `docs/status/RUNA_CHAPTER4_READINESS.md`, `docs/status/RUNA_MASTER_PENDING_TASKS.md`, `docs/status/RUNA_DEADLINE_SPRINT.md`, `docs/status/RUNA_SPRINT_CHANGELOG.md`
- **Application code changed:** none
- **Tests:** none needed. Baseline before the sprint, from the audit on commit `d22ce00`: 32 suites passed (237 JavaScript tests, 196 Python tests).
- **Commit:** `60d5733`

---

## CL-002: local approval authorization defect (T-01, P0)

- **Date:** 2026-10-27
- **Defect:** the main process took the approver's, requester's and commenter's identity from values the renderer sent, and never checked the signed-in role. Code running in a student's renderer could call `agent:approve` on a queued action. The approvals Lambda ignored the decision (only an administrator token may change one), but the PC had already executed the action locally and logged it with `actorRole: "admin"`. Not reachable through the shipped student screens, which never call approve; reachable by any script in the renderer.
- **Fix:** every approval handler now acts as the person signed in on that PC.
  - `agent:approve`: only a signed-in administrator, on a pending request; the self-approval rule for non-admin requests is kept (now case-insensitive). Checked before the queue is written or anything executes.
  - `agent:reject`, `agent:request-info`: only a signed-in administrator, checked before the queue is read or written.
  - `agent:propose`: the requester is the signed-in person; the renderer's `requesterId` and `requesterRole` are ignored. Signed-out calls are refused.
- **Files:**
  - `electron/approvalAuth.ts` (new): pure guard `proposerOf`, `reviewerOf`, `approverOf`
  - `electron/main.ts`: the four handlers above use the guard; identities come from the session
  - `electron/preload.ts`: comment that the identity fields are ignored (API unchanged, so no renderer change)
  - `electron/approvalAuth.test.mjs` (new): 13 regression tests (10 rule cases, 3 source checks that each handler applies the guard before writing or executing)
  - `scripts/run_tests.mjs`: lists the new suite
- **Tests:**
  - `npm test`: **33 of 33 suites passed** in 31.1 s; 250 JavaScript tests and 196 Python tests, 0 failures. The new "approval authorization" suite: 13 passed.
  - Regression proof: the 3 source checks run against the pre-fix `electron/main.ts` from `d22ce00` **fail** (`approverOf`, `reviewerOf`, `proposerOf` missing) and pass on the fix.
  - Not run: a manual check in the packaged app (admin approves a student request on two PCs). Field scenarios D1, E1 and H5 cover it on the release candidate.
- **Behaviour unchanged for real users:** only the admin dashboard renders the Approvals Queue (`src/app/components/Dashboard.tsx:99`), professors and students only propose, and vault actions were already confined to the signed-in person's folder.
- **Chapter 4 evidence:** a security-safeguard row for B3 ("non-administrator cannot approve, reject or annotate requests; identities come from the signed-in session"), with the suite output as the record.
- **Commit:** `045b162`

---

## CL-003: local audit attribution guard (T-13, P1, same defect class as T-01)

- **Date:** 2026-10-27
- **Defect:** the renderer's `audit:log` call wrote whatever `actorUserId` and `actorRole` it was given into the PC's hash-chained audit log. The cloud already refused such rows (`_may_write_audit_row`), but the local chain kept them, so a script in a student's renderer could put rows in an administrator's or another student's name into the log that the integrity check vouches for.
- **Fix:** `audit:log` applies the audit Lambda's own rule on the PC before logging. An administrator may write any row; anyone else only rows about themselves, the machine or the assistant, in their own role; a PC with nobody signed in only machine rows. Refused rows raise `forbidden` and are not written.
- **Files:**
  - `electron/auditActor.ts` (new): pure `mayWriteAuditRow`
  - `electron/main.ts`: `audit:log` calls it before `logEvent`
  - `electron/auditActor.test.mjs` (new): 17 tests (15 rule cases, 1 contract test that runs the same cases through the Lambda's `_may_write_audit_row` and requires identical answers, 1 source check)
  - `scripts/run_tests.mjs`: lists the new suite
- **Compatibility check:** every renderer caller of `audit.log` (App heartbeat, error screens, assistant, monitoring panel, student dashboard) already writes rows the cloud accepts, so none is refused.
- **Tests:**
  - `npm test`: **34 of 34 suites passed** in 19.1 s; 267 JavaScript tests and 196 Python tests, 0 failures. New "audit attribution" suite: 17 passed.
  - Regression proof: the source check run against `electron/main.ts` from `045b162` **fails** ("guard missing").
- **Chapter 4 evidence:** B3 row "the local audit log accepts only rows the cloud would accept; the rule is proven identical to the cloud's on 15 cases".
- **Commit:** `32c94f9`

---

## CL-004: audit data minimization (T-02, P0 before participant data)

- **Date:** 2026-10-27
- **Problem:** audit rows, which are uploaded to the cloud, carried personal content: every assistant prompt in full (`chat_request`), reminder text, full URLs from the site check (`url_flagged`) and from blocked-site enforcement (`browser_policy_enforcement`), and the **entire text of any file read through the assistant** (the read action's evidence was logged as is). Approval requests for vault actions also stored up to 500 characters of the student's prompt.
- **Change (what each row now records):**

  | Row / record | Before | After |
  |---|---|---|
  | `chat_request` | full prompt | prompt length (`chars`) and role |
  | `student_reminder_fired` | reminder text and delay | delay only |
  | `url_flagged` (student site check) | full URL | domain (normalized by the main process) |
  | `browser_policy_enforcement` | full URL and host | browser, host, matched blocklist entry |
  | `action_executed` / `action_hard_failed` evidence | file text for assistant file reads | path, byte length, `contentOmitted: true` |
  | Approval request payload and reasoning (vault actions, admin assistant) | up to 500 chars of the prompt; 80-char excerpt in the reasoning | no request text; the payload's path says what would change |
  | Approval request for a student escalation (email/LMS) | prompt | **unchanged**: staff must read the request to act on it |
  | Main-process console line for executed actions | full payload (could include written file text) | action type only |

  The text the student sees is unchanged: the assistant still shows a file it read, and reminders still show their text in the toast.
- **Files:**
  - `electron/auditPrivacy.ts` (new): pure `evidenceForAudit`
  - `electron/main.ts`: the three audit rows that record action evidence use it; console line trimmed
  - `electron/enforcement/studentRuntimeEnforcement.ts`: no full URL in the violation row
  - `src/app/components/agentic/ProductivityAssistant.tsx`: chat, reminder and approval-payload changes above
  - `src/app/components/StudentDashboard.tsx`: domain instead of URL in `url_flagged`
  - `electron/auditPrivacy.test.mjs` (new): 10 tests (2 filter cases, 7 source checks, 1 check that the behavioural model's `distinct_domains`, `blocked_url_count` and `chat_request_count` still come out right from minimized rows)
  - `scripts/run_tests.mjs`: lists the new suite
- **Tests:**
  - `npx tsc --noEmit -p tsconfig.json`: clean.
  - `npm test`: **35 of 35 suites passed** in 14.2 s; 277 JavaScript tests and 196 Python tests, 0 failures. New "audit data minimization" suite: 10 passed. Session features, field data and field export suites still pass, so the field export is unaffected.
  - Regression proof: run against the sources of `32c94f9`, **7 of the 10 tests fail** (every source check); the 3 behaviour tests pass on both.
- **Not changed (remaining gaps, for the team to decide):**
  - Relative file paths inside the person's own Runa folder are still logged (`runa_files_*` rows, action messages). They say what changed; drop them if the panel reads file names as personal content.
  - **New finding:** `approval_requests` rows (requester email, escalation text) are not covered by the privacy erase or the retention sweep in `aws/lambda/runa_audit_handler.py` (`_op_privacy_erase`, `_op_retention_sweep`). Fixing it needs a Lambda redeploy, so it is listed as sprint task T-21 and is not done here.
  - Rows already in the cloud from before this change keep their old content. The handoff says the database was cleared on 2026-10-15; anything written since then is development testing. Clearing it before field testing is the team's call.
- **Chapter 4 evidence:** privacy-safeguard table (the before/after table above) with the suite output; supports the RA 10173 data-minimization statement once the manuscript wording matches (M-07).
- **Commit:** `7a912be`

---

## CL-005: reproducible evidence reports, tooling (T-07, P0)

- **Date:** 2026-10-27
- **What:** one script produces the Chapter 4 evidence files, so no figure is typed by hand and every file names its commit, branch, date and environment, plus any uncommitted changes to tracked files.
  - `node scripts/evidence_report.mjs tests`: runs `npm test`, parses each suite's counts, writes `docs/evidence/automated/<date>_<commit>_tests.md` and the raw `.log`. A failed suite, or a compile step that never reached the suites, is reported as FAIL and the script exits non-zero.
  - `node scripts/evidence_report.mjs build`: SHA-256, size and time of the packaged exe and sidecar, checked against `release/SHA256SUMS.txt`.
  - `node scripts/evidence_report.mjs ml`: model tables read from the committed `ml/*/reports/*.json`, written to `docs/evidence/ml-offline/` (URL model, public dataset) and `docs/evidence/ml-simulated/` (behavioural model, synthetic reference dataset).
- **Files:**
  - `scripts/evidence_report.mjs` (new)
  - `scripts/evidence_report.test.mjs` (new): 4 tests for the log parser (exact counts, failures never reported as passes, Windows line endings, a run that never reached the suites)
  - `scripts/run_tests.mjs`: lists the new suite
  - `docs/evidence/README.md` (new): folder per evidence class and the rules for keeping simulated, offline and field results apart
  - `docs/evidence/field/README.md` (new): states that no field data exists and what each authorized test day must add
  - `docs/evidence/limitations.md` (new): 17 observed limitations, each with how it was observed and its status
- **Tests:** `npm test`: **36 of 36 suites passed** in 28.5 s (run while the T-04 model comparison used the CPU); 281 JavaScript tests and 196 Python tests, 0 failures. New "evidence report parser" suite: 4 passed. `node scripts/evidence_report.mjs bogus` prints usage and exits 2.
- **Chapter 4 evidence:** the generated files themselves (first run recorded in a later entry).
- **Commit:** `6fc3279`

---

## CL-006: URL model selection re-run with the forest as shipped (T-04, P0)

- **Date:** 2026-10-27
- **Why:** `ml/url/README.md` said the Random Forest vs Logistic Regression comparison had used an unregularised forest and must be re-run with the deployed configuration before Chapter 4 says anything about why Random Forest was chosen.
- **Files:**
  - `ml/url/compare_deploy_baselines.py` (new): identical domain-separated split (GroupShuffleSplit, seed 42; 0 shared domains re-checked); protocol A = the original grouped 3-fold CV with the shipped forest added; protocol B = every model calibrated like the shipped one and scored on the hold-out at 0.7, with confusion counts. Writes new files only.
  - `ml/url/reports/baseline_comparison_deploy_cv.csv`, `..._holdout.csv`, `baseline_comparison_deploy.json` (new)
  - `ml/url/README.md`: the "Open question" replaced by the results and what they do and do not support; the old table kept and scoped to the unregularised forest
- **Verification (offline, in the sidecar build environment `python-service/.venv-sidecar`: Python 3.13.7, scikit-learn 1.5.2, numpy 2.3.2, pandas 3.0.5):**
  - The earlier table reproduces exactly: Logistic Regression 0.8025, unregularised forest 0.7934, Decision Tree 0.7760, Naive Bayes 0.6880.
  - The shipped forest reproduces `deploy_model_comparison.json` on the hold-out (ROC-AUC 0.8956, precision 0.9704, recall 0.6217, F1 0.7579).
  - Two runs (193.7 s and 181.4 s) gave identical results. Confusion counts reconcile with the reported precision and recall (TP 13,353, FP 408, FN 8,124, TN 26,746; 48,631 hosts).
- **Result:**
  - Protocol A: shipped forest F1-macro 0.8120 ± 0.0081 (0.8129 ± 0.0110 calibrated) vs Logistic Regression 0.8025 ± 0.0055; the forest is higher in all three folds; the margin is about one standard deviation.
  - Protocol B: the forest has the best ROC-AUC, PR-AUC, precision and Brier score and the fewest false blocks; Logistic Regression has a slightly higher F1 at 0.7 (0.7652 vs 0.7579) through higher recall.
  - Conclusion allowed in the thesis: best or joint-best on this feature set, chosen for precision at the operating point, ranking quality and interpretability. Not allowed: "beat every baseline on every metric".
- **Tests:** application code unchanged, so `npm test` was not re-run for this entry.
- **Chapter 4 evidence:** B4 model-selection table (both protocols) and the deployed model's confusion matrix at the operating threshold. Class: offline (public PhiUSIIL dataset).
- **Commit:** `10791ce`

---

## CL-007: read-only live readiness check (T-03) and ClamAV plan (T-05)

- **Date:** 2026-10-27
- **T-03 outcome: BLOCKED.** The live check could not run. `aws sts get-caller-identity --profile Marika` returned "Your session has expired. Please reauthenticate using 'aws login'", and the stored keys of the lowercase `marika` profile were rejected as invalid (`InvalidClientTokenId`). Signing in again is interactive, so it is left to the team. No other profile was used, and no AWS call succeeded, so nothing was read or changed.
- **What was built instead:** `scripts/check_live_readiness.mjs`, one command that runs only read operations once the login is renewed:
  - account concurrency limit and any quota-increase requests (`L-B99A9384`);
  - for each of the four functions: state, runtime, timeout, memory, **environment variable names only** (never values), absence of `RUNA_ALLOW_UNAUTHENTICATED`, function URL auth type, reserved concurrency, last-7-day invocations, errors and throttles;
  - **deployed code compared with the repository file** (the code package is fetched through its temporary link, which is never printed);
  - the `runa-supabase-keepalive` EventBridge rule.
  It writes `docs/evidence/deployment/<date>_live_readiness.md` and exits 1 on any FAIL. With no valid login it prints the `aws login` instruction, writes nothing and exits 3 (verified today).
- **T-05:** `docs/status/RUNA_CLAMAV_PLAN.md`: options, recommendation (on-demand `clamscan.exe`, installed by ICTC, signatures updated by a scheduled SYSTEM task), behaviour when the scanner is missing (never "clean"), code changes, acceptance tests and risks, with ClamAV documentation sources. No ClamAV code written: waits for decision D-1.
- **Files:** `scripts/check_live_readiness.mjs` (new), `scripts/check_live_readiness.test.mjs` (new, 6 tests of the grading rules: a missing secret or an unauthenticated-mode flag is a FAIL, drift is a WARN, code that differs from the repository is a FAIL), `scripts/run_tests.mjs`, `docs/evidence/README.md` (deployment folder), `docs/status/RUNA_CLAMAV_PLAN.md` (new), `docs/status/RUNA_DEADLINE_SPRINT.md` (statuses).
- **Tests:** `npm test`: **37 of 37 suites passed** in 14.3 s; 287 JavaScript tests and 196 Python tests, 0 failures. `node scripts/check_live_readiness.mjs` without a valid login: exit 3, nothing written. The script's AWS path is **untested against the live account** until the login is renewed.
- **Commit:** `17afce4`

---

## CL-008: evidence report credited Python results to the wrong suites (defect in CL-005)

- **Date:** 2026-10-27
- **Defect:** the first run of `node scripts/evidence_report.mjs tests` captured stdout and stderr separately and joined them. Python unittest writes its results to stderr, so every Python result landed after the last suite header: the report showed one Python suite with 168 tests credited to "field evaluation" and three Python suites as unparsed checks. Those files were never committed and have been deleted.
- **Fix:** the test run's stdout and stderr now go to one file through the shell (`> file 2>&1`), keeping the order the suites wrote them, exactly like a manual `npm test > log 2>&1`.
- **Files:** `scripts/evidence_report.mjs` (`runMerged`), `scripts/evidence_report.test.mjs` (new test: output written alternately to stdout and stderr is read back in order and credited to the right suites; it fails with the old capture).
- **Tests:** `npm test`: **37 of 37 suites passed** in 14.4 s; 288 JavaScript tests and 196 Python tests, 0 failures. The evidence parser suite now has 5 tests.
- **Correction to CL-006:** the model comparison ran in `python-service/.venv-sidecar`, which is Python 3.13.7 (not 3.12 as first written); scikit-learn 1.5.2 as pinned.
- **Commit:** `302c0cf`

---

## CL-009: first Chapter 4 evidence set

- **Date:** 2026-10-27
- **Generated on commit `302c0cf`** with `node scripts/evidence_report.mjs tests | build | ml`:
  - `docs/evidence/automated/2026-10-27_302c0cf_tests.md` and `.log`: **37 of 37 suites passed**; 32 JavaScript suites with 288 tests, 4 Python unittest suites with 196 tests, 1 SQL bundle check; 0 failures.
  - `docs/evidence/build/2026-10-27_302c0cf_build.md`: the released exe's SHA-256 matches `release/SHA256SUMS.txt`; the sidecar exe hash is recorded. **This exe was built on 2026-10-15 from pre-sprint code** and does not contain the sprint fixes; the release candidate (T-06) replaces it.
  - `docs/evidence/ml-offline/url_threat_classifier.md`: deployed model on the hold-out, band composition and both model-selection protocols (class: offline, public dataset).
  - `docs/evidence/ml-simulated/behavioural_anomaly_model.md`: thresholds, ROC/PR-AUC, calibration, leakage screen and baseline comparison (class: simulated, synthetic reference dataset).
- **Every file lists the 2 uncommitted deletions** of the old rationale drafts at the repository root, which do not touch tested code.
- The raw test log was scanned for credential-like strings before committing; none found.
- **Commit:** `5adfb13`

---

## CL-010: security-case table in the test evidence; RAG minimum analysis (T-14)

- **Date:** 2026-10-27
- **Security cases:** the test evidence now lists every case of the authorization, audit, session and secret-handling suites, and of the Lambda authorization test classes (`AuthBlockTests`, `ApprovalTests`, `SignInTests`, `ClassCodeSignInTests`, `MultiKeyTests`, `AiTaskAuthTests`), each with its result. This is the case-by-case table for Chapter 4 B3 ("admin approval enforcement and security safeguards").
- **RAG analysis:** `docs/status/RUNA_RAG_MINIMUM.md` identifies the five smallest changes (relevance floor, visible sources, grounding recorded as IDs, team-curated academic content, a retrieval check on a team-written question list), what each needs, acceptance criteria, and what Chapter 4 may claim with or without them. No code changed: the Lambda part needs redeploy authorization and the content and question list must come from the team.
- **Files:** `scripts/evidence_report.mjs` (`securityCases`, case parsing), `scripts/evidence_report.test.mjs` (1 new test, 1 updated), `docs/status/RUNA_RAG_MINIMUM.md` (new), `docs/status/RUNA_DEADLINE_SPRINT.md` (T-14 status).
- **Tests:** `npm test`: **37 of 37 suites passed** in 16.8 s; 289 JavaScript tests and 196 Python tests, 0 failures. Evidence parser suite: 6 passed.
- **Commit:** `08fb180`

---

## CL-011: two unittest cases missing from the security table (defect in CL-010)

- **Date:** 2026-10-27
- **Defect:** the first security table for `08fb180` listed 3 of the 5 sidecar-token cases. Two cases log a sidecar warning while they run, so unittest prints their result on the next line, which the case pattern did not allow. That evidence file was never committed and has been deleted.
- **Fix:** the pattern accepts one line of log output between a case name and its result. New test with interleaved output.
- **Files:** `scripts/evidence_report.mjs`, `scripts/evidence_report.test.mjs` (7 tests).
- **Tests:** `npm test`: **37 of 37 suites passed** in 14.2 s; 290 JavaScript tests and 196 Python tests, 0 failures.
- **Commit:** `54ac377`

---

## CL-012: test evidence for `54ac377`

- **Date:** 2026-10-27
- **Files:** `docs/evidence/automated/2026-10-27_54ac377_tests.md` and `.log`, generated by `node scripts/evidence_report.mjs tests`.
- **Content:** 37 of 37 suites passed (32 JavaScript suites with 290 tests, 4 Python suites with 196 tests, 1 SQL bundle check), and the security and approval safeguards table: **169 cases, 169 passed**, from the approval authorization, audit attribution, audit data minimization, audit hash chain, integrity, cloud auth, secrets, session policy and sidecar token suites and six Lambda authorization classes.
- The earlier file for `302c0cf` stays as the record of that commit.
- **Commit:** `c7e2713`

---

## CL-013: approvals require a cloud-confirmed decision (Issue A, T-18, desktop part)

- **Date:** 2026-10-27
- **Defect:** an administrator could approve while the cloud was unreachable. The decision was saved on that PC only and the action ran there; the next cloud read put the request back to "pending", so it could be approved and run a second time. Decisions were also written by re-sending the PC's whole cached queue with administrator rights, so a stale copy could put other, already decided requests back to "pending".
- **Fix (smallest safe change, no cloud change needed):** approve, reject and request-info go through `decideInCloud` (`electron/approvalDecision.ts`):
  1. the signed-in administrator is checked before anything is read (unchanged rules from T-01);
  2. the request is read fresh from the cloud, never from the PC's cache, and must still be pending;
  3. only that one row is written;
  4. the cloud is read again and must show exactly this decision (same status, decider and decision time) before anything runs;
  5. the same request cannot be decided twice at once on one PC;
  6. an approval runs at most once on a PC (the existing per-PC executed-ID record, shared with dispatched actions).
  Any failure stops before execution, changes nothing on the PC, shows the administrator a plain message ("The server could not be reached, so nothing was decided..."), and writes an `approval_decision_failed` audit row with the reason. New requests are also sent as their single row, never as the whole cached queue; the unused whole-queue writer was removed.
- **Files:** `electron/approvalDecision.ts` (new), `electron/main.ts` (the three decision handlers, `queueApproval`, cloud adapter, failure logging), `src/app/components/agentic/ApprovalsQueue.tsx` (plain error text; request-info failures now shown), `electron/approvalDecision.test.mjs` (new), `electron/approvalAuth.test.mjs` (T-01 source checks updated to the new structure), `scripts/run_tests.mjs`.
- **Tests:**
  - New suite "approval decisions (offline, duplicates)": **19 passed**. Behaviour against a simulated cloud: disconnected; connection lost after reading; cloud refuses the write; cloud accepts but ignores the write (non-administrator token); confirmation read fails; reconnect then approve exactly once; two simultaneous decisions on one PC; request already decided elsewhere; another administrator decides between our read and write (patched Lambda: conflict); another administrator overwrites before we confirm (deployed Lambda: nothing runs here); a request reappearing as pending is not run twice on the same PC; non-administrator refused before any cloud call; self-approval refused; rejection and request-info confirmed. Plus 3 source checks that `main.ts` follows the same policy; they **fail** against `c7e2713`.
  - `npx tsc --noEmit -p tsconfig.json`: clean. `npm test`: **38 of 38 suites passed** in 24.2 s; 309 JavaScript and 196 Python tests, 0 failures.
- **Remaining limits (stated, not hidden):**
  - With the **deployed** Lambda, two administrators approving the same request within about a second can both see their own decision confirmed, if neither write lands between the other's write and confirmation. A dispatched action still runs once (each target PC runs an approval ID once); an action that runs on the approving PC could run once on each of the two PCs. The Lambda patch in CL-014 closes this, but needs deployment.
  - If the confirmation read fails after a successful write, the action does not run on the approving PC; a dispatched action still runs on its target. The administrator sees "not confirmed" and can raise the request again.
  - A request **proposed** while offline is still kept on that PC only and disappears at the next cloud read (new limitation L-18). Fixing it needs an upload queue like the audit log's; not done in this sprint.
- **Chapter 4 evidence:** approval-workflow safety table (B3) from the suite above; the manuscript's offline statement must say approvals need connectivity (M-18).
- **Commit:** `49ccf5c`

---

## CL-014: one decision per request in the approvals Lambda (Issue A, T-18, server part; NOT deployed)

- **Date:** 2026-10-27
- **Why:** the desktop fix (CL-013) cannot stop two administrators on two PCs from both deciding the same request within the same second, because the deployed Lambda writes an administrator's rows unconditionally. The same unconditional write lets an older client's stale copy reopen a decided request or erase a target PC's execution report.
- **Change (`aws/lambda/runa_approvals_handler.py`):** for an administrator, a change to an existing request is applied with a **conditional update** on the status just read (`PATCH ...?id=eq.<id>&status=eq.<status>`). If the request is no longer open, nothing is written and the id is returned in `conflicts`. Decided requests can be neither reopened nor re-decided. Unchanged rows are not rewritten. Only `status`, `decision` and `comments` change; the request itself (action, requester, evidence) stays as filed. New requests are filed as before. Student and professor paths are unchanged. The desktop already reads `conflicts` (CL-013) and still works with the deployed Lambda, which does not send it.
- **Files:** `aws/lambda/runa_approvals_handler.py`, `aws/lambda/test_lambdas.py` (1 test replaced, 7 added), `aws/lambda/README.md`.
- **Tests:**
  - Lambda suite: **174 passed** (was 168). New: decision lands only while open (conditional on the status read); decided meanwhile, so a conflict and no overwrite; stale copy cannot reopen or re-decide; an older admin copy cannot erase an execution report; unchanged rows not rewritten; new admin request filed; a decision cannot rewrite the request or use an unknown status.
  - Regression proof: run against the **deployed** handler code (`c7e2713`), the 7 new tests **fail** (2 failures, 5 errors).
  - `npm test`: **38 of 38 suites passed** in 13.8 s; 309 JavaScript and 202 Python tests, 0 failures.
- **Deployment: NOT done.** Needs explicit authorization. When authorized: `python scripts/package_lambdas.py`, then the printed `aws lambda update-function-code ... --function-name runa_approvals_handler` command with the team's profile, then `node scripts/check_live_readiness.mjs` to confirm the deployed code matches the repository.
- **Commit:** `4774b8b`

---

## CL-015: approval requests in the privacy lifecycle (Issue B, T-21; NOT deployed)

- **Date:** 2026-10-27
- **Finding (inspection):** `approval_requests` (`aws/supabase/ALL_MIGRATIONS.sql`: id text primary key, created_at, requester_id, requester_role, action jsonb, risk_tier, evidence jsonb, status, decision jsonb, comments jsonb) can name a person in `requester_id`, in the action payload (a target student, a vault path built from their address, an escalated request's text), in the decision (decider, dispatch target, each PC's execution report) and in comments. `_op_privacy_export`, `_op_privacy_erase` and `_op_retention_sweep` in `aws/lambda/runa_audit_handler.py` did not touch the table. `audit_log.approval_id` points at requests by value; there is no foreign key.
- **Design, chosen to keep accountability and links intact:**
  - **Erase:** every approval row that mentions the person anywhere is rewritten, replacing the address (any letter case) with the **same one-way alias** the erase already gives their audit rows. Free text the person wrote (the escalated request in `action.payload.prompt`) becomes `[erased]`. Request ids never change, so audit rows that point at a request stay linked, and decisions stay attributable to a pseudonym.
  - **Retention:** a request is deleted only when it was **decided before the cutoff and its decision and every reported execution also happened before it**. Then the audit rows about it are older than the cutoff too and are deleted by the same sweep, so no kept audit row points at a deleted request. Open requests (pending, waiting for information) are never deleted by retention.
  - **Export:** "Download my data" now includes the requests the person filed.
- **Files:** `aws/lambda/runa_audit_handler.py` (`APPROVALS_TABLE`, `_scrub`, `_approval_rows`, `_pseudonymise_approvals`, `_approval_ended_before`, `_delete_ended_approvals`; erase, retention and export call them), `aws/lambda/test_lambdas.py` (4 tests), `aws/lambda/README.md`.
- **Tests:**
  - New: erase rewrites every mention in two rows and leaves an unrelated row alone, keeps ids, removes only the erased person's own text, leaves other people's identities; erase reads past the first 1,000 rows; retention deletes only the request whose whole life ended before the cutoff (keeps a late execution report, a late decision, pending, waiting-for-information and a decision without a time); export includes the person's own requests.
  - Regression proof: against the **deployed** handler code (`c7e2713`) all 4 **fail** (2 failures, 2 errors).
  - Lambda suite: **178 passed**. `npm test`: **38 of 38 suites passed** in 13.1 s; 309 JavaScript and 206 Python tests, 0 failures.
- **Limits:** a scan reads at most 20,000 approval rows per erase or sweep (retention keeps the table far smaller). A person named without their address (for example a first name in a comment) is not found. File paths in USB threat details are kept for their security value. Per-PC copies (the local hash-chained audit log, the cached queue) are not erased by a cloud operation; the cached queue is replaced at the next cloud read. No live data was read or changed.
- **Deployment: NOT done.** Needs explicit authorization: redeploy `runa_audit_handler` the same way as in CL-014.
- **Commit:** `5cd1f6a`

---

## CL-016: ClamAV minimum safe implementation (plan), functional evidence table, release-blocker register

- **Date:** 2026-10-27
- **ClamAV (D-1 still open, nothing implemented):** review of `docs/status/RUNA_CLAMAV_PLAN.md` found two safety gaps in the first draft: the USB check shares a pass with blocked-site enforcement, so a slow ClamAV scan would delay it; and files ClamAV skips at its size limits could let a drive look clean. Sections 5 and 6 now define the minimum safe implementation (scanner discovery, signature age, limits with limit breaches reported, a strict "clean only on exit 0 with no findings" rule, an independent USB cycle, the health readout) and two tiers of acceptance tests: A-1 to A-8 automated with a fake scanner, M-1 to M-5 on a lab PC with ClamAV. Only M-1 to M-4 can show ClamAV works.
- **Evidence tooling:** the test report now has a "Functional areas" table (each suite mapped to a module; an unmapped suite shows as "Other"). One new parser test (8 in total).
- **Limitations register:** L-10 fixed in desktop code (server half awaits redeploy); L-14 fixed in code (awaits redeploy); new L-18 (offline proposals stay on the PC and are lost) and L-19 (a cloud erase does not reach per-PC copies).
- **Sprint plan:** D-6 recorded as decided (approvals require the cloud); T-18 and T-21 statuses; a release-blocker register that separates code fixes, production-deployment blockers and external decisions; and the Oct 31 release-candidate checklist.
- **Files:** `docs/status/RUNA_CLAMAV_PLAN.md`, `scripts/evidence_report.mjs`, `scripts/evidence_report.test.mjs`, `docs/evidence/limitations.md`, `docs/status/RUNA_DEADLINE_SPRINT.md`.
- **Tests:** `npm test`: **38 of 38 suites passed** in 13.3 s; 310 JavaScript and 206 Python tests, 0 failures.
- **Commit:** `adcf000`

---

## CL-017: security table missed the new tests; record dates corrected

- **Date:** 2026-10-27
- **Defect (found by checking the generated file against the new evidence index):** the security and approval table was built from a fixed list of suites. The new "approval decisions (offline, duplicates)" suite was not on it, and the four Issue B privacy tests sit in the audit Lambda's general test class, so neither appeared. The evidence generated on `adcf000` was never committed and has been deleted.
- **Fix:** the new suite is on the list, and audit-Lambda test cases about export, erasure, retention or privacy are listed as "lambda: privacy lifecycle". The parser test covers both.
- **Record dates corrected:** entries CL-013 to CL-016, the sprint plan's progress and register headings, the D-6 decision and the ClamAV plan said 2026-10-28; the work was done on the evening of 2026-10-27 (system clock and commit times), ahead of the Oct 28 milestone. Schedule dates are unchanged.
- **Files:** `scripts/evidence_report.mjs`, `scripts/evidence_report.test.mjs`, `docs/status/RUNA_SPRINT_CHANGELOG.md`, `docs/status/RUNA_DEADLINE_SPRINT.md`, `docs/status/RUNA_CLAMAV_PLAN.md`, `aws/lambda/README.md`, `docs/evidence/README.md`.
- **Tests:** `npm test`: **38 of 38 suites passed** in 13.3 s; 310 JavaScript and 206 Python tests, 0 failures.
- **Commit:** `1d65e09`

---

## CL-018: Chapter 4 evidence set for `1d65e09` and the evidence index

- **Date:** 2026-10-27
- **Files:**
  - `docs/evidence/automated/2026-10-27_1d65e09_tests.md` and `.log`: 38 of 38 suites passed (33 JavaScript suites with 310 tests, 4 Python suites with 206 tests, 1 SQL bundle check); the functional-area table; and the **security and approval safeguards table: 202 cases, 202 passed**, now including the 19 offline and duplicate-decision tests and 8 privacy-lifecycle tests.
  - `docs/evidence/ml-offline/url_threat_classifier.md` and `docs/evidence/ml-simulated/behavioural_anomaly_model.md`: regenerated on this commit; figures unchanged (they are read from the committed model reports).
  - `docs/evidence/CHAPTER4_INDEX.md` (new): each Chapter 4 item, its evidence file, its class and whether it is available, pending or blocked.
- **What the safeguard tests do not show:** the Lambda changes (CL-014, CL-015) are tested against simulated database calls and are **not deployed**; nothing in this set was run against the live cloud.
- **Commit:** pending (recorded in the next entry)
