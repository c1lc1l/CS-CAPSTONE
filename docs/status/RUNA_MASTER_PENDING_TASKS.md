# RUNA Master Pending Tasks

**Audit date:** 2026-10-27
**Inputs:** [RUNA_PROGRESS_BASELINE.md](RUNA_PROGRESS_BASELINE.md), [RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md](RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md), [RUNA_CHAPTER4_READINESS.md](RUNA_CHAPTER4_READINESS.md)

**Priorities:** P0 blocks thesis completion. P1 is important for a defensible Chapter 4. P2 is optional or future work.
No completion percentages or dates are given, because there is no measurable basis for them yet.

Several tasks start with a **decision**. Where a decision has two valid outcomes, the software task and the manuscript task are paired so that either outcome closes the conflict.

---

## 1. Software backlog

| ID | Pri | Feature / defect | Current state | Required work | Prerequisites | Acceptance criteria | Code paths | Thesis impact |
|---|---|---|---|---|---|---|---|---|
| S-01 | **P0** | ClamAV malware scanning (decision C-1) | No ClamAV call; EICAR marker check on USB top-level files only; `clamd` not in sidecar deps | **If option A:** call ClamAV on Windows (`clamscan.exe` subprocess or clamd over TCP) for removable media; report signature version and age; treat "scanner unavailable" as a HIGH audit event and never as "clean"; keep the EICAR fallback labelled as such. **If option B:** no code; do manuscript task M-02 | Team + adviser decision; ClamAV for Windows on the lab image or bundled; lab permission to install | EICAR file on a USB is detected by ClamAV on a lab PC; a clean drive passes; stopping ClamAV produces a "scanner unavailable" HIGH row; health shows the real engine and signature version; new automated test for the scan wrapper | `python-service/enforcement/usb_mount_scan.py`, `python-service/service.py:53-58,313-327`, `python-service/requirements-sidecar.txt`, `python-service/build_sidecar.py`, `package.json` `extraResources` | Title, SO3, Algorithm 2, Chapter 4 malware test table |
| S-02 | **P0** | Lambda concurrency and live database checks before field tests | Account limit 10 concurrent executions; quota increase not requested; RLS manual check still open in the checklist | Request quota 1000 (code `L-B99A9384`); run the RLS query; confirm the admin SETUP tab shows every migration | AWS profile `Marika`; Supabase SQL editor | Quota shows 1000 (or the 10-limit fallback is accepted in writing); every `rowsecurity` is `true` | `docs/DEPLOYMENT_CHECKLIST.md:21,39-50` | Field tests with 10-20 PCs (E-1) |
| S-03 | **P0** | Frozen field-test build | Exe from 2026-10-15; P0/P1 fixes not yet made | After S-01 and chosen P1 items: `npm test`, `npm run build:sidecar`, `npm run build:win`, record the commit and SHA-256, smoke-launch on one lab PC | S-01 decision, S-05 | All suites pass; checksum recorded; sidecar badge green and models loaded on a lab PC; sign-in works | `scripts/`, `release/` | Every field result must name one build |
| S-04 | **P0** | URL model baseline comparison with deployment hyperparameters | README says the RF-vs-LR comparison must be re-run before Chapter 4 | Re-run the model-selection comparison on the identical domain-separated split using the compact RF settings; commit the new report | None (offline) | New `baseline_comparison.csv` for the deployed configuration; README "Open question" resolved | `ml/url/train_evaluate.py`, `ml/url/export_deploy_model.py`, `ml/url/reports/` | B4 model-selection table; "why Random Forest" defense |
| S-05 | P1 | Local role check on approval IPC (defect I-5) | `agent:approve` and `agent:reject` trust the renderer's approver ID and do not check the session role; the action still runs locally if the cloud refuses | Require an admin session in `agent:approve`/`agent:reject`; take approver and requester identity from the stored session | None | A student session calling approve gets an error and nothing executes; test added; field scenario F2/G3 unaffected | `electron/main.ts:3459-3597`, `:3716` | B3 security tests; SO5 |
| S-06 | P1 | Model-derived confidence (decision C-5) | All proposals carry constant confidences (0.8-0.9) | Option A: pass the URL model probability as confidence for blocklist proposals, and 1 - anomaly probability where the behavioural model drives a proposal. Option B: keep constants and do M-13 | Decision | Unit test shows a low model probability escalates the tier; or manuscript reworded | `LabMonitoringPanel.tsx:384,521,1176,1256`, `ProductivityAssistant.tsx:440,651`, `StudentDashboard.tsx:247-300` | SO5 "confidence-based escalation", Algorithm 4 |
| S-07 | P1 | Behavioural model in escalation (decision C-4) | Model shown to staff only | Option A: raise one tier for actions by a student whose live band is "malicious". Option B: do M-13 | Decision | Test covers both bands; or manuscript reworded | `electron/main.ts:3383-3456`, `:827`, `src/app/agentic/riskClassifier.ts` | Algorithm 1 (BDI) |
| S-08 | P1 | Data minimization in audit rows (decision C-8) | Full prompts, URLs and file paths stored | Option A: store prompt length and tool, domain instead of full URL, relative vault path only. Option B: keep and justify in M-07 | Decision; consider the field reviewer's need to label sessions | No prompt text in `chat_request` detail; tests updated | `ProductivityAssistant.tsx:506`, `studentRuntimeEnforcement.ts:143`, `StudentDashboard.tsx:287`, `electron/main.ts:3148-3265` | RA 10173 claims, SO5 |
| S-09 | P1 | Audit chain verifier gap and scope (decision C-7) | A row stripped of its hash re-anchors instead of failing; local window 500 rows; cloud unchained | Treat a missing hash after the first hashed row as a break; optionally add an append-only trigger on `audit_log` that allows changes only through the erase/retention functions | Decision on cloud scope; a new numbered migration if the trigger is added (team rule: regenerate bundle, update `SCHEMA_CHECKS`/`LATEST_MIGRATION`) | New test: removing `rowHash` from a middle row fails verification | `electron/auditChain.ts:94-130`, `electron/main.ts:841`, `aws/supabase/migrations/` | "Tamper-evident" claim, D2 field scenario |
| S-10 | P1 | RAG quality | No relevance floor; common words drive scores; only 2 team-written sources; citations not shown or logged | Add a stopword list and minimum score; display citations under answers; log citation IDs (not text) in the audit row; add curated academic sources and adopted PCU documents | Permission to use PCU documents; source list approved by adviser | Off-topic questions retrieve nothing; policy questions keep their current top chunk (baseline V9 cases as a test); citations visible | `aws/lambda/runa_ai_task_handler.py:85-160`, `ProductivityAssistant.tsx:705-800`, `knowledge/`, `scripts/seed_knowledge_base.py` | SO4, Algorithm 3 |
| S-11 | P1 | Missing automated tests for governance pieces (I-11) | No tests for risk classifier, retrieval, USB scan, refusal routing | Add small tests: classifier rules (the 7 audit cases), `_kb_select`, `scan_removable_mounts` with a temp folder, `stubRespond` refusal patterns | None | New suites listed in `scripts/run_tests.mjs` and passing | `scripts/run_tests.mjs` and the files above | B1 test evidence |
| S-12 | P1 | Administrator data-handling acknowledgement (C-9) | Not implemented | Option A: one-time admin acknowledgement before the audit panel, stored like consent with its own version. Option B: M-08 | Decision | Admin sees it once; acceptance stored and audited | `ConsentGate.tsx`, `AuditTrailsPanel.tsx`, consent ops in policy Lambda | Limitations claim (p. 8) |
| S-13 | P2 | AI Lambda takes role from the request body | Affects knowledge-base visibility only | Read role from the session token as the other Lambdas do | None | Lambda test: body `role: admin` with a student token gets student chunks | `runa_ai_task_handler.py:43-55,249` | Security consistency |
| S-14 | P2 | `distinct_domains` train/serve skew | Simulator models all browsed domains; app counts only blocked/flagged ones | Align the definition (count distinct domains from the history probe) or document it as a known skew; measured effect small (baseline V10) | None | Definition matches in both places, or limitation recorded | `src/app/agentic/sessionFeatures.ts:52,104-110`, `ml/behavioral/simulate.py:77` | Field evaluation validity |
| S-15 | P2 | Lab IDs fixed in code | Labs 08-12 hard-coded | Make labs data-driven (stations table already exists) | None | A new lab can be added without a rebuild | `electron/main.ts:496,796`, `src/app/data/comlabs` | "All labs" scope claim |
| S-16 | P2 | Reporting gaps | No malware summary or usage-analytics report; one chart | Add a summary view from existing audit rows if Chapter 4 needs it | None | Report exports as CSV | `AdminCommandCenter.tsx`, `AuditTrailsPanel.tsx` | R-05 |
| S-17 | P2 | Packaging polish | Unsigned exe; 1.15 MB renderer chunk | Code signing if a certificate is available; code-split | Certificate | SmartScreen prompt gone | `package.json` build | Deployment readiness |
| S-18 | P2 | Directory-based enrollment, preventive web filtering, multi-step plans | Not implemented | Future work unless the manuscript keeps the claims | - | - | - | Keep as limitations |
| S-19 | P2 | Repository housekeeping | Two tracked rationale files deleted but not committed; PDFs and handoff untracked | Decide: commit the deletion or restore; keep the account ID out of git | Team decision | `git status` clean | repo root | None directly |

### Exact commands for checks that this audit did not run

```bash
# Live Lambda configuration (read-only)
aws lambda get-function-configuration --function-name runa_policy_handler --profile Marika --region ap-southeast-1
aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile Marika --region ap-southeast-1
```

```sql
-- Supabase SQL editor (read-only)
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
```

Packaged app smoke test: run `release/PCU Lab Portal 1.0.0.exe` on one lab PC, sign in as admin, open SETUP and STATIONS, and confirm the sidecar badge shows both models loaded.

---

## 2. Manuscript backlog

Corrections only (no software work needed) are marked **M-only**. Items that depend on a software decision name it.

| ID | Pri | Chapter / subsection | Required revision or output | Evidence available | Missing evidence | Depends on |
|---|---|---|---|---|---|---|
| M-01 | **P0** | Ch1 Scope (p. 6) | Replace the "central administrator server" with the serverless Lambda + Supabase architecture already described on pp. 25-26 | Code, baseline section 3 | - | M-only |
| M-02 | **P0** | Exec Summary (p. II), Ch1 Scope (p. 7), Definition 7, Ch2 Algorithm 2 (pp. 31-32), Software and Hardware Requirements (pp. 34-35) | Align malware-scanning text with the S-01 decision | `usb_mount_scan.py` | ClamAV test results if option A | S-01 |
| M-03 | **P0** | Exec Summary, Ch2 Algorithm 4 (p. 33), Definition 21 | Describe the threat model as a binary phishing URL host classifier with 0.3/0.7 bands, trained on PhiUSIIL; remove "file and USB events" | `ml/url/README.md`, reports | - | M-only |
| M-04 | **P0** | Ch3 Machine Learning Development Procedure (p. 38) | Correct the data source: public PhiUSIIL for URLs; synthetic reference dataset for behaviour; field data for evaluation only. Define model acceptance criteria or drop that sentence | `ml/*/README.md` | - | M-only |
| M-05 | **P0** | Ch3 Research Instruments, Data Gathering, Statistical Treatment (pp. 38-40) | Add an instrument for functionality, reliability, security support and perceived usefulness (for example an ISO/IEC 25010-based questionnaire with Likert interpretation table), or narrow SO7 and SP4 to usability. Get adviser approval **before** collecting data | Template Table 3 format; ISO/IEC 25010 already in references | Instrument text, validation method | Adviser |
| M-06 | **P0** | Ch3 Data Gathering Procedure | Add the field-test procedure (scenarios, labelling without seeing the model band, export, evaluator) as a data source alongside SUS. Chapter 4 field results need a stated method | `docs/FIELD_TEST_PROTOCOL.md` | - | M-only |
| M-07 | P1 | Ch1 Limitations (p. 8), Ch2 Web Governance (p. 20) | Data-minimization claim per S-08 decision | Code locations in S-08 | - | S-08 |
| M-08 | P1 | Ch1 Limitations (p. 8) | Admin data-handling agreement per S-12 decision; audit-access wording (students can read their own rows) | `runa_audit_handler.py:38` | - | S-12 |
| M-09 | P1 | Ch1 Limitations (p. 8), Ch2 (pp. 20, 25) | Narrow the hash-chain claim to what exists, per S-09 | `electron/auditChain.ts` | - | S-09 |
| M-10 | P1 | Ch1 Scope (p. 6) | Narrow "monitoring regardless of session" to PC online/offline status plus the optional sign-in gate | `electron/main.ts:733` | - | M-only |
| M-11 | P1 | Ch1 Scope (p. 6) | Narrow bulk provisioning to per-class roster CSV import; move directory enrollment to recommendations | `rosterImport.ts` | - | M-only |
| M-12 | P1 | Ch1 Scope and Population (pp. 6, 37) | Separate design scope (any lab an admin assigns) from evaluation scope (named labs, PC count, ICTC respondents) | `electron/main.ts:496` | Final lab list and PC count | ICTC |
| M-13 | P1 | Ch2 Algorithm 1 (pp. 30-31), Algorithm 4 (p. 33), Definitions 8-9 | Align behavioural gating and confidence with S-06/S-07 decisions | V8 | - | S-06, S-07 |
| M-14 | P1 | Ch2 Algorithm 3 (pp. 32-33) | Describe the real routing (regex rules, then LLM with retrieval and optional vault tool) and what is logged | `ProductivityAssistant.tsx` | Retrieval check (E-6) | S-10 |
| M-15 | P1 | Ch2 Theoretical Framework RAG paragraph (p. 26) | Knowledge base contents and how it is updated (seed script, no upload UI) | `knowledge/`, `seed_knowledge_base.py` | - | S-10 |
| M-16 | P1 | Ch2 Conceptual Framework (pp. 29-30) | Remove network-socket and general file-modification sensing; behavioural detection runs locally, not in the cloud | `service.py:424` | - | M-only |
| M-17 | P1 | Ch1 Scope, Ch4 | Add implemented features missing from the manuscript: professor role, class/faculty/visitor codes, exam mode, station designation, privacy requests, policy adoption | Baseline section 3 | Screenshots | M-only |
| M-18 | P1 | Ch2 Resources → Ch4 A | Move or repeat Software and Hardware Requirements in Chapter 4; correct offline claims (sign-in needs the cloud) | README offline section | Measured hardware use (E-8) | S-01 |
| M-19 | P1 | Ch3 (new paragraph) | State how requirements were gathered (SO1) | `sprint/stakeholder-decisions.md`, handoff lab facts | Meeting notes with ICTC, if any | Team |
| M-20 | P1 | Ch3 Statistical Treatment | Add treatment for ML metrics (precision, recall, F1, specificity, 95% Wilson intervals) and functional pass rates | `ml/behavioral/evaluate_field.py` | - | M-only |
| M-21 | **P0** | Ch4 A | Write FR, NFR (design part), DFDs, ERD, architecture, software requirements | Readiness report A1-A7 | Measured NFRs | S-01 for the malware lines |
| M-22 | **P0** | Ch4 B-F | Present data and interpret it | Automated tests (V1), offline ML metrics | Field data, SUS, quality survey | E-1 to E-10 |
| M-23 | P1 | Appendices A-G (template) | A instruments, B consent form, C permission letters, D user manual (base on `docs/LAB_TESTING_GUIDEBOOK.md` and `docs/DEPLOYMENT_CHECKLIST.md`), E updated Gantt, F repository link, G raw data and evaluator output | Guidebook, checklist | Signed forms, raw data | Permission |
| M-24 | P2 | Definitions 2 and 14 | Update to the services actually used (Lambda, EventBridge, Supabase, Groq) | Baseline section 3 | - | M-only |
| M-25 | P2 | Whole manuscript | Change proposal tense to completed-study tense; title page "Proposal" wording; Calendar of Activities | - | - | Final assembly |
| M-26 | P2 | References | ISO/IEC 25010 is cited but unused unless M-05 adopts it; review weak sources (a Facebook post, Scribd uploads) that a panel may question | Reference list pp. 42-46 | - | M-05 |

---

## 3. Dependencies

```
Decision meeting (C-1, C-4, C-5, C-7, C-8, C-9, C-11)
   |--> S-01 ClamAV ---------------------------+
   |--> S-05..S-12 chosen P1 fixes ------------+--> S-03 frozen build --> E-1 field tests --> E-2/E-3/E-7/E-8 --> Ch4 B/C
   |--> M-05/M-06 Chapter 3 methods --> adviser approval --> E-9/E-10 surveys -------------------------------------> Ch4 B/C
ICTC + institutional permission ------------------------------------> E-1, E-9, E-10, S-10 sources
S-02 quota + RLS ----------------------------------------------------> E-1
S-04 URL baseline (independent) ------------------------------------> Ch4 B4
Ch4 A (architecture, DFD, ERD, FR/NFR) can be written in parallel from now
```

**Needs ICTC or institutional permission:** field tests on lab PCs (E-1); real class rosters; installing ClamAV or changing Windows policies on the lab image (clipboard history, private browsing, unique hostnames); SUS and quality-survey respondents (E-9, E-10); using official PCU documents in the knowledge base; formally adopting the "proposed-baseline" policies.

---

## 4. Critical path to Chapter 4

### What can be documented immediately
- Architecture, DFDs, ERD, FR list, NFR design limits, software requirements (minus the ClamAV line).
- Automated test results on commit `d22ce00` (32 suites, all passing).
- Offline ML results for both models, with the synthetic-data and host-only caveats.
- Manuscript corrections marked M-only (M-01, M-03, M-04, M-06, M-10, M-11, M-16, M-17, M-20).

### What must be implemented before testing
- S-01 (or its manuscript alternative), S-05, and whichever of S-06 to S-12 the team chooses to keep as claims. Then S-03.

### What must be tested before writing results
- E-1 field scenarios, E-2 behavioural field evaluation, E-3 attendance reconciliation, E-4 URL baseline, E-5 ClamAV test (if option A), E-6 retrieval check, E-7 latency, E-8 resource use, E-9 SUS, E-10 quality survey (if adopted).

### What a defensible undergraduate prototype needs
- Working attendance, web governance and USB scanning, each with its limits stated honestly.
- A real signature engine behind "malware scanning", or a title-consistent re-scope agreed with the adviser.
- The HITL approval workflow demonstrated end to end on separate PCs.
- Two evaluated models with their data sources stated correctly.
- Field evidence from at least the pilot PCs, and SUS results from ICTC.

### What can reasonably stay a documented limitation or future work
- Preventive (DNS or proxy) web filtering and the private-browsing gap.
- Directory-based enrollment and Google sign-in.
- Training the behavioural model on real labelled data.
- Multi-class threat labels and URL path features.
- Cloud-wide audit chaining, if the claim is narrowed.
- Multi-step agent plans, if Algorithm 1 is narrowed to single-step tool use.
- Code signing and self-asserted student identity.

---

## 5. Sequential action plan

1. **Hold one decision meeting with the adviser** on C-1 (ClamAV), C-4/C-5 (model-driven escalation), C-7 (audit claim), C-8 (data minimization), C-9 (admin acknowledgement) and C-11 (instruments). Record each outcome in the repo. Every later step depends on it.
2. **Start the institutional requests in parallel:** ICTC and university permission for lab field tests and respondents; Lambda quota (S-02); RLS check.
3. **Revise Chapter 3 methods** (M-04, M-05, M-06, M-20) and get adviser approval, because data cannot be collected under an unapproved instrument.
4. **Implement the decided software items:** S-01 first (largest and title-critical), then S-05, then the chosen S-06 to S-12, with S-11 tests alongside.
5. **Run S-04** (URL baseline re-run) at any point; it is independent.
6. **Freeze and verify the field build** (S-03): tests, rebuild, checksum, one-PC smoke test.
7. **Write Chapter 4 section A** and the M-only corrections while steps 2-6 proceed.
8. **Run the field tests** (E-1) following `docs/FIELD_TEST_PROTOCOL.md`, then label, export and evaluate (E-2, E-3, E-7, E-8).
9. **Run the ICTC evaluation sessions** (E-9, E-10), refine, and repeat the SUS round as Chapter 3's iterative design requires.
10. **Write Chapter 4 sections B to F**, then convert Chapters 1-3 to completed-study tense and assemble the appendices.

**Single most valuable next task:** step 1, the scope decision on ClamAV malware scanning. It is the largest gap between the title and the code. It decides whether the next engineering work is an integration or a rewrite. It must be settled before the field-test build is frozen.
