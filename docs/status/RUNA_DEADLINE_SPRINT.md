# RUNA Deadline Sprint (2026-10-27 to 2026-11-15)

**Hard deadlines:** complete manuscript **Sat 2026-11-07**; final defense **Sun 2026-11-15**.
**Success criterion:** a tested prototype and a defensible thesis backed by real evidence. Not the largest feature set.
**Baseline:** the audit reports in this folder, chiefly [RUNA_MASTER_PENDING_TASKS.md](RUNA_MASTER_PENDING_TASKS.md) (S-xx, M-xx, E-xx IDs) and [RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md](RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md) (C-xx IDs).
**Change log:** [RUNA_SPRINT_CHANGELOG.md](RUNA_SPRINT_CHANGELOG.md) (files, tests, results, commit hashes for every change).

## Progress (Tue Oct 27, evening: ahead of the Oct 28 milestone)

- **Closed in code:** Issue A offline approvals (desktop, CL-013), Issue A two-administrator race (approvals Lambda, CL-014), Issue B approval records in export, erase and retention (audit Lambda, CL-015). The two Lambda changes are **not deployed**.
- **ClamAV:** D-1 still open. The plan now defines the minimum safe implementation and acceptance tests ([RUNA_CLAMAV_PLAN.md](RUNA_CLAMAV_PLAN.md) sections 5 and 6). ClamAV is **not implemented** and must not be described as working.
- **Release status:** see the release-blocker register below. The Oct 31 release candidate must not be built while P0 items remain open.

## Release-blocker register (2026-10-27, evening)

### A. Code fixes (closed in the repository)

| Item | Status | Commit | Verification |
|---|---|---|---|
| T-01 approval authorization on the PC | closed | `045b162` | 13 tests; source checks fail on pre-fix code |
| T-13 local audit attribution | closed | `32c94f9` | 17 tests incl. contract against the Lambda rule |
| T-02 audit data minimization | closed | `7a912be` | 10 tests |
| T-18 Issue A, desktop: cloud-confirmed decisions, no offline approvals, once per PC | closed | `49ccf5c` | 19 tests (disconnect, reconnect, repeated, refused, ignored writes) |
| T-18 Issue A, server: one decision per request | **code closed, not live** | `4774b8b` | 7 Lambda tests; fail on deployed code |
| T-21 Issue B: approval records in export, erase, retention | **code closed, not live** | `5cd1f6a` | 4 Lambda tests; fail on deployed code |

### B. Production-deployment blockers (need explicit authorization; Claude does not deploy)

| Item | Action | Owner | Needed by |
|---|---|---|---|
| Approvals Lambda (CL-014) | `python scripts/package_lambdas.py`, then the printed `update-function-code` command for `runa_approvals_handler` | Team | Oct 30 |
| Audit Lambda (CL-015) | Same, for `runa_audit_handler` | Team | Oct 30 |
| AWS login on the release PC | `aws login --profile Marika` | Team | Oct 29 |
| Live readiness check | `node scripts/check_live_readiness.mjs` after the redeploys: deployed code must equal the repository, no unauthenticated mode, settings present | Team (Claude can run it once the login is valid) | Oct 30 |
| Lambda concurrency | Quota raise for `L-B99A9384`, or written acceptance of the 10-execution fallback | Team | Oct 30 |
| Database permissions | Supabase SQL editor: `select tablename, rowsecurity from pg_tables where schemaname = 'public';` all `true` | Team | Oct 30 |

### C. Decisions and external blockers

| Item | Owner | Needed by |
|---|---|---|
| D-1 ClamAV (implement the minimum or re-scope) | Team + adviser | Oct 29 midday |
| D-2, D-3, D-5 (escalation wording, audit claim, admin acknowledgement) | Team + adviser | Oct 29 |
| D-4 survey instruments approved | Team + adviser | Oct 30 |
| ICTC and university permission; consent forms; lab access Oct 31 and Nov 2-4 (Nov 2 may be a non-working day) | Team | Oct 30 |

### D. What the Oct 31 release candidate still needs

1. D-1 settled. If A: the ClamAV minimum built with automated tests A-1 to A-8, then M-1 to M-4 on a lab PC with ClamAV installed. If B: the badge and manuscript describe an EICAR test-signature check.
2. Small code items for whatever D-2 and D-3 decide (T-17, T-16), each with tests.
3. Both Lambda redeploys done and confirmed by the readiness check; quota and database permissions confirmed.
4. Full suite green on the release-candidate commit; evidence regenerated on that commit (`node scripts/evidence_report.mjs tests` and `ml`).
5. Then, and only then: `npm run build:sidecar`, `npm run build:win`, `node scripts/evidence_report.mjs build`.
6. Smoke test on one lab PC: sidecar healthy, both models loaded, sign-in, and one approval end to end between two PCs (including a refused approval with the network unplugged).
7. Field kit, permissions and consent forms in hand.

## Progress (end of Tue Oct 27)

- **Done:** T-01 approval authorization fix, T-13 audit attribution guard, T-02 audit data minimization, T-04 URL model-selection re-run, T-07 evidence tooling and first evidence set, T-05 ClamAV plan, T-14 RAG analysis. Details and commit hashes: [RUNA_SPRINT_CHANGELOG.md](RUNA_SPRINT_CHANGELOG.md).
- **Tests on the latest code commit (`54ac377`):** 37 of 37 suites, 290 JavaScript and 196 Python tests, all passed; 169 of 169 security cases passed.
- **Blocked:** T-03 live check (AWS login session expired on this PC; run `aws login --profile Marika`, then `node scripts/check_live_readiness.mjs`).
- **Waiting on decisions D-1 to D-6** (section 2) before T-05 code, T-16, T-17, T-18 and the manuscript method changes.
- **The released exe (2026-10-15) predates every sprint fix.** Field testing must use the release candidate built on Oct 31 (T-06).

## Ground rules

- **Scope freeze.** No new architectural components, multi-step agent orchestration, preventive network filtering, directory sync, new ML architectures, campus-wide rollout or cosmetic redesigns, unless a release-blocking defect requires it.
- **No stubs presented as working.** The removable-media check stays labelled "EICAR test-signature check" until real ClamAV scanning exists and is tested.
- **Evidence classes stay separate:** `synthetic` (behavioural reference dataset), `offline` (public dataset, automated tests, builds), `field` (real lab use). Separate folders, tables and captions.
- **No production writes without authorization.** Claude makes no Lambda deployments, database changes, cloud permission changes, live service calls, student-data collection or field tests. Read-only configuration checks only.
- **Git.** Work happens on the branch `sprint/thesis-deadline`. Each change is small, tested and committed separately. Claude does not push; the team reviews and merges.
- **After the freeze (Oct 31)** only release-blocking fixes. Every fix re-runs the full suite, rebuilds the exe and records a new checksum. Every field result names the build checksum it came from.

---

## 1. Dated schedule

| Date | Milestone | Engineering (owner) | Evidence and manuscript (owner) | Exit check |
|---|---|---|---|---|
| **Tue Oct 27** | Sprint start | T-01 approval authorization fix and regression tests (Claude) | Sprint plan, change log (Claude) | All suites pass, including the new ones |
| **Wed Oct 28** | **M1: security patch and scope decisions** | Review and merge T-01 (Team). T-13 audit-attribution guard (Claude). T-03 read-only infrastructure check (Claude for AWS reads; Team for the Supabase SQL check and quota request). T-05 ClamAV plan for the adviser (Claude) | Adviser decisions D-1 to D-6 (Team + adviser). Send the ICTC and university permission request (Team) | Decisions recorded in this file; permission request sent |
| **Thu Oct 29** | Essential fixes | T-02 audit data minimization. T-04 URL baseline re-run. T-07 evidence report generator. T-05 ClamAV implementation starts if D-1 = A (Claude) | T-10 Chapter 3 method revisions sent to the adviser (Team, Claude drafts on request) | New tests pass; baseline report committed |
| **Fri Oct 30** | **M2: essential fixes and regression tests** | T-05 finished and EICAR-tested if approved. T-14 RAG minimum, T-15 governance tests, T-16 verifier gap, T-17 confidence recording, T-18 approvals need connectivity (Claude, as decided) | T-11 Chapter 4 section A drafts (Team). T-20 consent form, permission letter and instruments ready (Team) | Full suite green; every decided item closed or explicitly deferred |
| **Sat Oct 31** | **M3: release candidate freeze** | T-06: tests, sidecar build, exe build, checksum, evidence report (Claude on this PC). Smoke test on one lab PC (Team, needs lab access) | Field kit printed: scenario logs, attendance sheets, SUS forms (Team) | RC checksum recorded; smoke test passed |
| **Sun Nov 1** | Buffer | RC fixes only if release-blocking | Chapter 4 section A; manuscript corrections T-19 | - |
| **Mon Nov 2 to Wed Nov 4** | **M4: authorized field testing** | Install the RC exe on the pilot PCs; standby for blocking defects (Team; Claude on request) | T-08 scenarios, daily exports, blind labelling, latency and resource measurements. T-09 SUS (and ISO/IEC 25010 if approved) with ICTC (Team) | Exports and signed sheets collected each day |
| **Thu Nov 5 to Sat Nov 7** | **M5: manuscript completion** | Release stabilization (blocking fixes only) | Run the field evaluator; T-12 Chapter 4 sections B to F; tense conversion; appendices. **Submit Nov 7** (Team) | Manuscript submitted |
| **Sun Nov 8 to Sat Nov 14** | **M6: defense preparation** | No feature work. Keep the frozen build and a backup copy | Demo rehearsal on the frozen build (`sprint/demo-script.md`), slides, limitations Q&A, backup demo video (Team) | Two full rehearsals |
| **Sun Nov 15** | Defense | - | - | - |

**Calendar risk:** Nov 1 is All Saints' Day, and Nov 2 (All Souls' Day) is often declared a non-working day in the Philippines. Confirm whether PCU labs and ICTC staff are available on Nov 2. If not, field testing moves to Tue Nov 3 to Thu Nov 5, which compresses M5 to two days.

**Iteration risk:** Chapter 3 promises SUS after each development iteration. With one field window, plan two short rounds (Nov 2-3 and Nov 4 after refinements), or revise Chapter 3 to one evaluation round. Decide under D-4.

---

## 2. Decisions needed by Wed Oct 28

| ID | Decision | Options | Recommendation | Affects |
|---|---|---|---|---|
| D-1 | Malware scanning (C-1) | A: integrate ClamAV for removable media on Windows. B: re-scope the manuscript to an EICAR test-signature check | **A, minimal**, if ICTC allows ClamAV on the pilot PCs (or bundling it). Otherwise B. Plan: [RUNA_CLAMAV_PLAN.md](RUNA_CLAMAV_PLAN.md) | T-05, title claim, Algorithm 2 |
| D-2 | Model-driven escalation (C-4, C-5) | A: wire model scores into the risk tiers. B: reword Algorithms 1 and 4 so models inform humans; record the model probability as the confidence where a model drives a proposal | **B** plus the small T-17 change. Rewiring escalation now risks the approval workflow before the freeze | T-17, Algorithms 1 and 4 |
| D-3 | Audit immutability claim (C-7) | A: add cloud-side append-only enforcement. B: narrow the claim to per-PC hash chaining with audited erase and retention | **B** plus the T-16 verifier fix | T-16, Limitations p. 8 |
| D-4 | SO7 instruments (C-11) | A: SUS + ISO/IEC 25010-based questionnaire. B: SUS only and narrow SO7/SP4 to usability | Adviser's call. A needs an approved instrument **before Nov 2** | T-09, T-10 |
| D-5 | Admin data-handling acknowledgement (C-9) | A: implement a one-time acknowledgement. B: remove the sentence | **B** (no new UI before the freeze) | Limitations p. 8 |
| D-6 | Approvals while offline (new finding, see T-18) | A: approvals require the cloud and fail clearly when it is unreachable. B: keep offline approvals and add proper sync | **A**. Today an offline decision is overwritten by the next cloud read, so the request reappears as pending and can be approved twice | T-18, Chapter 2 offline claim |

---

## 3. Task register

Status values: `todo`, `in progress`, `done`, `blocked`, `deferred`.

### P0: blocks thesis completion

| ID | Task (audit ref) | Depends on | Required code changes | Acceptance criteria | Chapter 4 evidence produced | Target | Status |
|---|---|---|---|---|---|---|---|
| T-01 | Local approval authorization defect (S-05, I-5) | - | `electron/main.ts` handlers `agent:propose`, `agent:approve`, `agent:reject`, `agent:request-info`; new pure guard `electron/approvalAuth.ts`; new suite `electron/approvalAuth.test.mjs`; `scripts/run_tests.mjs` | A non-admin or signed-out session cannot approve, reject or request info; nothing executes or is written. The approver, requester and commenter are always the signed-in person, never a value the renderer sends. Self-approval rule unchanged. All existing suites still pass | Security safeguard test table (B3): case list with PASS results; regression suite log | Oct 27 | **done** (CL-002) |
| T-02 | Audit data minimization (S-08, C-8) | - | `ProductivityAssistant.tsx` (chat_request), `StudentDashboard.tsx` and `LabMonitoringPanel.tsx` (url fields), `studentRuntimeEnforcement.ts` (browser violation url), `electron/main.ts` (LOW-action evidence that can include file contents) | No raw prompt text, full URL (path or query) or file content in any audit `detail`; domains and counts remain, so behavioural features and the field export still work (session features, field data and field export suites pass); new test asserts the absence | Privacy safeguard table: before/after field list; test log | Oct 29 | **done** (CL-004) |
| T-03 | Read-only infrastructure readiness (S-02) | AWS profile `Marika` (read-only calls); Team for SQL | None | Report with Lambda runtime, memory, timeout, URL auth type, environment **variable names only**, account concurrency limit, keep-alive rule state. Team adds the RLS query result and quota status. No write calls made | Deployment readiness table; concurrency limitation if still 10 | Oct 28 | **blocked**: AWS login session expired on this PC (CL-007). Script ready: `aws login --profile Marika`, then `node scripts/check_live_readiness.mjs` |
| T-04 | URL baseline re-run with deployment hyperparameters (S-04) | `ml/url/data/urls.csv` present locally | New script under `ml/url/` that reuses the existing split and features; writes new files only; existing reports untouched | Same domain-separated split (0 shared domains re-checked); fixed seeds; deployed RF settings compared with LR, DT and NB under the same CV; README open question answered with the numbers | Model-selection table (B4, `offline`) | Oct 29 | **done** (CL-006) |
| T-05 | Minimal ClamAV removable-media scanning (S-01) | **D-1 = A**; ClamAV on the pilot PCs | Plan doc first; then `python-service/enforcement/usb_mount_scan.py`, `python-service/service.py` health, packaging | EICAR detected by ClamAV; clean drive passes; scanner missing or failing is reported as "scanner unavailable" (HIGH), never "clean"; signature version visible; tests for the wrapper | Malware scan test table (B1/B3); limitation text if B | plan Oct 28, code Oct 29-30 | plan **done** ([RUNA_CLAMAV_PLAN.md](RUNA_CLAMAV_PLAN.md)); code waits for D-1 |
| T-06 | Release candidate build and smoke test (S-03) | T-01, T-02, T-05 (if A), decided P1 items | None beyond fixes | Full suite green; `npm run build:sidecar` and `npm run build:win` succeed; checksum recorded; one lab PC shows the sidecar healthy and both models loaded | Build and checksum record; smoke-test sheet | Oct 31 | todo |
| T-07 | Reproducible evidence reports | T-01 (so counts include new tests) | New script `scripts/evidence_report.mjs` (runs the suite, parses per-suite counts, records commit, versions, date, raw log); `docs/evidence/` folders `automated/`, `offline-ml/`, `build/`, `field/` | Re-running on the same commit gives the same counts; report states commit and environment | Automated test summary (B1); build checksum record; ML artifact index | Oct 29 | **done** (CL-005 tooling; reports generated in CL-008) |
| T-08 | Field testing and evaluation (E-1, E-2, E-3, E-7, E-8) | ICTC and university permission; consent forms; T-06 | None | Scenario logs signed; exports labelled blind; `ml/behavioral/evaluate_field.py` run; latency and resource readings recorded | Field tables (B1-B4, `field`) | Nov 2-4 | blocked (authorization) |
| T-09 | SUS and quality survey (E-9, E-10) | D-4; approved instruments; ICTC respondents; consent | None | Completed forms; scores computed by the Chapter 3 method | SUS and quality tables, respondent profile (B5-B7) | Nov 2-4 | blocked (authorization) |
| T-10 | Chapter 3 method revisions (M-04, M-05, M-06, M-20) | D-4 | None | Adviser approves before Nov 2 | Methods that the Chapter 4 data can point to | Oct 29-30 | todo |
| T-11 | Chapter 4 section A (M-21) | D-1 for the malware lines | None | Architecture, DFDs, ERD, FR, NFR, software and hardware requirements drafted | Chapter 4 A | Oct 29-Nov 1 | todo |
| T-12 | Chapter 4 sections B to F (M-22) | T-07, T-08, T-09 | None | Every number traces to a file in `docs/evidence/` | Chapter 4 B-F | Nov 5-7 | todo |

### P1: important for a defensible Chapter 4

| ID | Task (audit ref) | Depends on | Required code changes | Acceptance criteria | Chapter 4 evidence | Target | Status |
|---|---|---|---|---|---|---|---|
| T-13 | Local audit attribution guard (same defect class as T-01) | T-01 | `audit:log` handler in `electron/main.ts`; pure rule mirroring the cloud's `_may_write_audit_row` | The local log refuses rows the cloud would refuse (a student cannot write rows as another person or as staff); all renderer logging paths still work | Security table row; test log | Oct 28 | **done** (CL-003) |
| T-14 | Minimal RAG relevance and citations (S-10 subset) | Team authorization to redeploy `runa-ai-task`; curated academic sources from the team | `aws/lambda/runa_ai_task_handler.py` (stopwords, minimum score), `ProductivityAssistant.tsx` (show citation titles, log citation IDs only) | Off-topic questions retrieve nothing; the policy questions from audit check V9 keep their top chunk; Lambda tests pass | Retrieval check table (E-6) | Oct 30 | analysis **done** ([RUNA_RAG_MINIMUM.md](RUNA_RAG_MINIMUM.md)); code waits for redeploy authorization |
| T-15 | Governance unit tests (S-11) | - | Tests for the risk classifier, `_kb_select`, `scan_removable_mounts`, refusal routing | New suites pass and are listed in `scripts/run_tests.mjs` | B1 test evidence | Oct 30 | todo |
| T-16 | Audit verifier hash-strip gap (S-09 minimal, D-3) | D-3 | `electron/auditChain.ts` | A row missing its hash after the chain has started fails verification; existing chain tests pass | Security table row | Oct 30 | todo |
| T-17 | Record the model probability as confidence where a model drives a proposal (S-06 minimal, D-2) | D-2 | `LabMonitoringPanel.tsx` URL path | Confidence stored equals the model probability; tiers unchanged (blocklist stays HIGH) | Truthful Algorithm 4 description | Oct 30 | todo |
| T-18 | Approvals require connectivity (D-6), Issue A | D-6 | `electron/approvalDecision.ts`, decision handlers and `queueApproval` in `electron/main.ts`; conditional decisions in `aws/lambda/runa_approvals_handler.py` | If the decision cannot be saved to and confirmed by the cloud, nothing executes and the admin sees a clear message; reconnecting cannot run an approval twice; duplicate decisions refused | Approval-workflow safety table (B3) | Oct 28 | **desktop done** (CL-013); **server code done, not deployed** (CL-014) |
| T-19 | Manuscript corrections that need no code (M-01, M-03, M-10, M-11, M-16, M-17) | - | None | Each correction traceable to a C-xx item | Consistent Chapters 1-3 | Oct 29-Nov 1 | todo |
| T-20 | Appendices needed before field work (M-23: consent form, permission letter, instruments) | D-4 | None | Signed permission and consent forms in hand before Nov 2 | Appendices B and C | Oct 30 | todo |
| T-21 | Approval records in privacy erase and retention (found in T-02) | Team authorization to redeploy `runa_audit_handler` | `_op_privacy_erase` and `_op_retention_sweep` in `aws/lambda/runa_audit_handler.py` also cover `approval_requests`; Lambda tests | Erasing a person pseudonymizes their approval requests; retention deletes old ones; Lambda tests pass | Privacy table row (erase and retention cover every table holding personal data) | Oct 30 | **code done, not deployed** (CL-015) |

### P2: after Nov 7, or documented as limitations

S-12 admin acknowledgement (only if D-5 = A), S-13 AI Lambda role from token, S-14 `distinct_domains` skew, S-15 configurable lab IDs, S-16 extra reports, S-17 code signing and bundle splitting, S-18 directory enrollment, preventive filtering, multi-step plans, S-19 repository housekeeping.

---

## 4. Dependencies

```
T-01 --> T-13 --> T-07 (counts include new suites)
D-1 --> T-05 --+
D-2 --> T-17   |
D-3 --> T-16   +--> T-06 RC freeze (Oct 31) --> T-08 field tests --+
D-6 --> T-18   |                                                    +--> T-12 Chapter 4 B-F --> Nov 7
T-02 ----------+                                                    |
D-4 --> T-10 --> T-20 --> T-09 surveys ------------------------------+
Permission (ICTC, university) ----------> T-08, T-09
T-04 (independent) ----------------------> T-12
T-03 (+ quota, RLS by Team) ------------> T-08
T-11 Chapter 4 A (parallel from Oct 29)
```

---

## 5. Chapter 4 evidence map

| Evidence (template section) | Produced by | Location | Class |
|---|---|---|---|
| Automated test summary and pass/fail by suite (B1) | T-07 after each milestone | `docs/evidence/automated/` | offline |
| Security and approval safeguards (B3) | T-01, T-13, T-16, T-18 tests; field scenarios D1, E1, F1-F3, G3 | `docs/evidence/automated/`, `docs/evidence/field/` | offline + field (separate tables) |
| Functional and integration scenarios (B1, B2) | T-08 scenario logs | `docs/evidence/field/` | field |
| Random Forest evaluation and model selection (B4) | committed `ml/*/reports/`; T-04; `evaluate_field.py` | `docs/evidence/offline-ml/`, `docs/evidence/field/` | offline (URL), synthetic (behavioural), field |
| Windows build and checksum | T-06 | `docs/evidence/build/` | offline |
| Hardware usage and latency (A2, A6) | T-08 measurements | `docs/evidence/field/` | field |
| Observed limitations (C) | all tasks | `docs/evidence/limitations.md` | stated per class |

Nothing in `docs/evidence/field/` is created before authorized field testing.

---

## 6. External blockers

| Blocker | Needed for | Owner | Needed by |
|---|---|---|---|
| Adviser decisions D-1 to D-6 | T-05, T-09, T-10, T-16 to T-18 | Team + adviser | Oct 28 |
| ICTC and university permission for lab field tests and respondents | T-08, T-09 | Team | Oct 30 (letter out Oct 28) |
| Informed consent forms for student testers and ICTC respondents | T-08, T-09 | Team | Nov 1 |
| Lambda concurrency quota (10 today) or written acceptance of the 10-limit fallback | T-08 with 10-20 PCs | Team (AWS console) | Oct 30 |
| Supabase RLS query result | T-03, T-06 | Team (SQL editor) | Oct 30 |
| Permission to install or bundle ClamAV on pilot PCs | T-05 option A | ICTC | Oct 29 |
| Lab PC access for the smoke test (Saturday) and for Nov 2-4 | T-06, T-08 | ICTC | Oct 31 |
| Authorization to redeploy Lambdas for T-14 or other cloud fixes | T-14 | Team | Oct 30 |
| Curated academic and PCU sources for the knowledge base | T-14 | Team | Oct 30 |
| Nov 2 holiday status | T-08 schedule | Team | Oct 29 |

---

## 7. Decision record

| ID | Decision | Decided by | Date |
|---|---|---|---|
| D-1 | pending | | |
| D-2 | pending | | |
| D-3 | pending | | |
| D-4 | pending | | |
| D-5 | pending | | |
| D-6 | **A**: approvals require a cloud-confirmed decision; offline approve, reject and request-info are refused | Team instruction | 2026-10-27 (implemented in CL-013; server half CL-014) |
