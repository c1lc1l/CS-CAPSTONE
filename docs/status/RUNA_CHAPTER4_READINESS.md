# RUNA Chapter 4 Readiness

**Audit date:** 2026-10-27
**Template followed:** `Manuscript-Template CONTENT FORMAT.pdf`, Chapter 4 "Results, Discussion, Conclusion, and Recommendations": Project Requirements and Design (FR, NFR, DFD, ERD, Software and Hardware Requirements), Presentation of Data, Analysis and Interpretation, Summary of Findings, Conclusion, Recommendations. The template also lists Appendices A-G.
**Evidence base:** [RUNA_PROGRESS_BASELINE.md](RUNA_PROGRESS_BASELINE.md) (checks V1-V10) and [RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md](RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md).

**Rule used in this report:** no respondent counts, survey means, field scores or conclusions are invented. Anything not yet measured is marked **PENDING DATA**.

### Readiness at a glance

| Section | Ready to draft now? | Main blocker |
|---|---|---|
| A1 Functional requirements | **Yes** (from the implemented system) | Malware-scanning scope decision (C-1) changes 2-3 items |
| A2 Non-functional requirements | **Partly** | Measured performance figures need a lab PC |
| A3 DFD (Context, Level 0, Level 1) | **Yes** (design artifact) | None; must be drawn |
| A4 ERD | **Yes** | None; derive from migrations 001-011 |
| A5 Software requirements | **Yes** | C-1 decides whether ClamAV is listed |
| A6 Hardware requirements | **Partly** | Measured RAM/CPU/disk on a lab PC: PENDING DATA |
| A7 Architecture diagram | **Yes** | None |
| B1 Functional test results | **Partly** | Unit/integration results exist; field scenario results PENDING DATA |
| B2 System integration tests | **Partly** | Contract tests exist; live multi-PC run PENDING DATA |
| B3 Security and approval workflow tests | **Partly** | Lambda-level tests exist; field D1, E1, F1-F3, G3 PENDING DATA; defect I-5 open |
| B4 Random Forest evaluation | **Partly** | Offline metrics exist for both models; URL baseline re-run outstanding; field evaluation PENDING DATA |
| B5 SUS | **No** | No instrument file, no respondents |
| B6 ISO/IEC 25010 | **No** | Not in Chapter 3; no instrument |
| B7 Respondent profile | **No** | No respondents yet |
| C Analysis and interpretation | **No** (outline only) | Depends on B |
| D-F Summary, Conclusion, Recommendations | **No** (Recommendations can be outlined) | Depends on B and C |

---

## A. Project Requirements and Design

### A1. Functional requirements: can be written now

Written from the implemented system, in "The system shall..." form. Candidate inventory with the code that implements each item:

| # | Candidate requirement | Implemented in | Verified by |
|---|---|---|---|
| FR-01 | Sign in students with a class code and student number or email; professors with a faculty code; visitors with a lab code; administrators with email and passphrase | `runa_policy_handler.py:586-785`, `LoginPage.tsx` | Lambda SignIn and ClassCode tests |
| FR-02 | Show a versioned privacy notice once per person and record consent in the cloud | `ConsentGate.tsx`, `privacyNotice.ts` | privacy notice tests 6 |
| FR-03 | Record attendance per class and lab with statuses present, late, absent, walk-in, left early, excused | `attendanceStatus.ts`, `useClassAttendance.ts` | attendance status tests 28 |
| FR-04 | Import a class roster from CSV | `rosterImport.ts`, `RosterImporter.tsx` | roster import tests 8 |
| FR-05 | Let professors correct attendance with a reason, add holidays and make-up meetings, export records | `ClassRecords.tsx`, `ClassCalendar.tsx`, audit Lambda override ops | Lambda AuditFlow tests |
| FR-06 | Let professors start and end exam mode for their lab during their class, blocking clipboard use | `electron/enforcement/examMode.ts`, `ExamModeControl.tsx` | exam mode tests 14, clipboard history 6 |
| FR-07 | Register each PC, let administrators assign its lab and label, and show it online or offline | `stationDesignation.ts`, `AdminStationsPanel.tsx`, `runa_policy_handler.py:1075-1200` | station designation tests 9 |
| FR-08 | Maintain a shared blocklist that only administrators can change | `electron/main.ts:3599-3622`, policy Lambda | Lambda PolicyTests |
| FR-09 | Detect visits to blocked domains in Chrome, Edge, Brave and Firefox during student sessions and close that browser | `studentRuntimeEnforcement.ts`, `chrome_history.py` | browser history tests 7 |
| FR-10 | Check a URL against the blocklist and the URL threat model on request | `security:check-url`, `/analyze-url` | V7 (model); no UI test |
| FR-11 | Scan removable drives during student sessions and request IT review when a threat signal is found or an exam is running | `usb_mount_scan.py`, `proposeUsbQuarantine` | none (gap). **Wording depends on C-1** |
| FR-12 | Classify every proposed action as LOW, MEDIUM or HIGH by a fixed rule table, running LOW actions and queuing the rest | `riskClassifier.ts`, `electron/main.ts:805-834`, `:3459` | V8 |
| FR-13 | Let only administrators approve or reject queued actions, refusing self-approval of non-admin requests | `runa_approvals_handler.py`, `electron/main.ts:3510` | Lambda ApprovalTests |
| FR-14 | Execute approved containment on the target PC: lock, end session, wipe the Runa vault, eject USB | `executeAction`, `pollDispatchedActions` | dispatch target tests 10 |
| FR-15 | Provide a student assistant that answers with knowledge-base context and can create, write, read, move and delete files only inside the student's own Runa folder | `ProductivityAssistant.tsx`, `vaultTools.ts`, `runaFiles.ts` | per-person file area tests 3 |
| FR-16 | Refuse out-of-scope requests (graded work, system file changes) and escalate email or LMS submission requests | `ProductivityAssistant.tsx:99-140` | none (gap) |
| FR-17 | Score a student's live session with the behavioural model and show professors a risk band, not raw activity | `electron/main.ts:3383`, `useLivePresence.ts`, `ClassAttendanceCard.tsx` | session features tests 5 |
| FR-18 | Keep a hash-chained local audit log and let administrators verify its integrity | `auditChain.ts`, `electron/main.ts:3674` | audit hash chain tests 14 |
| FR-19 | Export audit history, attendance records and a pseudonymous field-data CSV | `AuditTrailsPanel.tsx`, `ClassRecords.tsx`, `FieldDataExport.tsx` | field data 10, field export e2e 1 |
| FR-20 | Let a person download their own data; let administrators erase a person (pseudonymize) and run retention | privacy ops in audit Lambda | Lambda tests |
| FR-21 | Issue, list and revoke visitor and open-lab codes | policy Lambda access-code ops, `VisitorCodeCard.tsx` | Lambda tests |
| FR-22 | Sign students out after 30 idle minutes and staff after 60 on lab PCs, and when the class ends | `electron/auth/sessionPolicy.ts` | session policy tests 9 |
| FR-23 | Queue attendance and audit records while offline and upload them later | `flushPendingAttendance`, `flushPendingAudit` | offline audit upload tests 5 |
| FR-24 | Show a full-screen sign-in gate on selected PCs, failing open after the cloud is unreachable | `applyGate`, station settings, `gateState` in `electron/auth/sessionPolicy.ts` | session policy tests (gate and fail-open cases) |

**Design-only items (do not list as working FRs unless implemented):** ClamAV scanning of downloads and removable media; file quarantine; RF classification of file events; directory-based bulk enrollment; malware summary report.

### A2. Non-functional requirements: partly ready

| Quality | What can be stated now (with source) | What is PENDING DATA |
|---|---|---|
| Performance | Design limits from code: Lambda timeouts 12 s (AI 18 s), sidecar URL check timeout 15-30 s, enforcement poll 15 s, dispatch poll 20 s, station sync 120 s (handoff; `electron/main.ts:1198-1200`, `:1646`) | Measured sign-in time, assistant response time, time from USB insertion to audit row, time from approval to lock (field protocol "Latency") |
| Security | Signed HMAC session tokens; roles never taken from headers; RLS on 16 tables; sign-in throttles 40 per IP, 8 per identity, 5 per admin email per 10 min (handoff); Groq key held only in Lambda | Results of security scenarios F1-F3, G3, G3b |
| Reliability | Offline queues; sidecar auto-restart; audit integrity check | Field uptime and offline recovery (G5c, G5e) |
| Usability | - | SUS score |
| Privacy | Consent record, export, erase, retention minimum 30 days | Whether data minimization will be changed (C-8) |
| Portability/deployment | Windows portable exe, no per-PC configuration | Install success across the pilot PCs |

### A3. Data Flow Diagrams: ready to draw, none exist yet

No DFD or ERD exists in the repo. The Mermaid charts in `sprint/decision-tree.md` are old sprint risk trees and should not be reused.

- **Context diagram (Level 0 in some texts):** external entities Student, Professor, Administrator (ICTC), Lab PC operating system (USB, browsers, clipboard), Groq LLM service. Single process "RUNA".
- **Level 0 / Level 1 processes (suggested):** 1.0 Authenticate and manage session; 2.0 Record attendance; 3.0 Govern web access; 4.0 Scan removable media; 5.0 Assist student (RAG + vault tools); 6.0 Classify risk and route approvals; 7.0 Execute approved actions; 8.0 Audit and report; 9.0 Score session risk.
- **Data stores:** D1 accounts/consents, D2 classes/rosters/overrides/exceptions, D3 attendance sessions, D4 approval requests, D5 audit log (cloud) + local chained log, D6 blocked domains, D7 knowledge chunks, D8 stations/exam mode/access codes, D9 local electron-store cache.
- **Level 1 candidates:** 5.0 (assistant) and 6.0/7.0 (governance pipeline), because those carry the thesis argument.

### A4. Entity Relationship Diagram: ready to generate

Derive from `aws/supabase/ALL_MIGRATIONS.sql` (migrations 001-011): 16 tables (accounts, consents, classes, class_roster, class_exceptions, attendance_overrides, lab_attendance_sessions, exam_mode, stations, access_codes, approval_requests, audit_log, blocked_domains, policy_adoption, runa_knowledge_chunks, auth_failures). Several relationships are by value (email, comlab ID, hostname) rather than foreign keys; show them as logical relationships and say so.

### A5. Software requirements: ready, with corrections

Use the real stack: Windows 10/11; Node.js 22; Electron 44.7.2; React 18.3; TypeScript 5.6; Vite 6.3; Python 3.12 with Flask 3.1 and scikit-learn 1.5.2; PyInstaller 6.18; electron-store; AWS Lambda (python3.12) with Function URLs; Supabase Postgres; Groq API (`llama-3.3-70b-versatile`); EventBridge keep-alive; VS Code; test tools: Node test scripts, Python unittest, PGlite (in-process Postgres). List ClamAV only if C-1 option A is done.

### A6. Hardware requirements: partly ready

Development and minimum specs are stated in the manuscript (pp. 34-35). The packaged exe is 191.8 MB and the sidecar exe 20.2 MB (measured). Missing: measured memory and CPU of Runa plus sidecar on a lab PC during a session (**PENDING DATA**; Task Manager readings during the field test are enough).

### A7. System architecture: ready

Use the implemented architecture in the baseline report (section 3). Remove "central administrator server" (C-3).

---

## B. Presentation of Data

### B1. Functional test results

- **Available now:** automated results from 2026-10-27 on commit `d22ce00`: 32 suites, 237 JavaScript tests and 196 Python tests, all passing (baseline V1), plus type check, build and checksum (V2-V6). These can be presented as "unit and integration testing" with the date and commit.
- **PENDING DATA:** pass/fail for each field scenario in `docs/FIELD_TEST_PROTOCOL.md` (48 scenarios A1-I2), using its scenario log sheet.
- **Missing tests to add before writing:** risk classifier, RAG retrieval, USB scan and eject, assistant refusal routing (baseline issue I-11).

### B2. System integration tests

- **Available now:** contract tests between desktop and Lambdas (cloud auth contract 9), SQL migrations on real Postgres (18), field export end-to-end (1).
- **PENDING DATA:** live multi-PC behaviour: dispatch to the right PC (E1), station assignment (E2), offline queue recovery (G5c), sidecar restart (G5e), two students on one PC (G5f).
- **Blocker:** Lambda concurrency quota (I-12) for 10-20 PCs.

### B3. Security control and approval workflow tests

- **Available now:** Lambda authorization tests (AuthBlockTests, ApprovalTests, MultiKeyTests, AiTaskAuthTests), integrity guards 7, secrets-on-PC 6.
- **PENDING DATA:** F1 (wrong codes), F2 (student isolation), F3 (no DevTools), G3/G3b/G3c (roles, throttling, code rotation), D1, E1, H5, D2 (integrity check after a test day).
- **Fix before testing:** I-5 (local role check on approve), otherwise a security test on the student PC can show a local action executed without an admin.

### B4. Random Forest evaluation

Offline results that exist and can be tabulated now, with their caveats:

| Model | Dataset | Hold-out | Operating threshold 0.7 | Other committed artifacts |
|---|---|---|---|---|
| URL threat (deployed compact model) | PhiUSIIL, 219,043 unique hosts, domain-separated split | 48,631 hosts | precision 0.9704, recall 0.6217, F1 0.7579; ROC-AUC 0.8956 | `ml/url/reports/` (confusion matrix, calibration curve, feature importance, CV, threshold analysis, solo-feature AUC) |
| Behavioural anomaly | Synthetic reference dataset, 4,000 sessions | 800 sessions | precision 0.9592, recall 0.4896, F1 0.6483; ROC-AUC 0.9271 | `ml/behavioral/reports/` (same set plus per-archetype recall) |

Figures are copied from the committed `ml/*/README.md` and `reports/*.json`. They were not recomputed in this audit; the models were only loaded and exercised (V7).

- **Must be done before writing:** re-run the URL baseline comparison with the deployment hyperparameters (the team's README forbids claiming RF superiority until then).
- **PENDING DATA:** field confusion matrix, precision, recall, F1, specificity with 95% intervals from `ml/behavioral/evaluate_field.py` on labelled field exports; per-behaviour detection table.
- **Presentation rule:** show synthetic-dataset and field results in separate tables. Use the phrase "synthetic reference dataset".

### B5. SUS evaluation: PENDING DATA

Needs: the 10-item SUS form (Brooke, 1996) in Appendix A, respondent consent (Appendix B), permission letter (Appendix C), ICTC sessions after each iteration, raw sheets (Appendix G). Scoring per Chapter 3 (pp. 39-40).

### B6. ISO/IEC 25010 evaluation: PENDING DATA, and not yet a planned method

Chapter 3 does not describe an ISO/IEC 25010 instrument. If the team wants Table-3-style results ("Evaluation Results in Terms of Functionality" in the template), it must first add the instrument, Likert scale, interpretation ranges, validation and statistical treatment to Chapter 3 and get adviser approval.

### B7. Respondent profile: PENDING DATA

Population per Chapter 3: ICTC personnel, about 5-20, total enumeration. Needs the actual count and profile variables (role, years in ICTC, and so on).

---

## C. Analysis and Interpretation

Can be outlined now, not written. Per-objective plan:

| Objective | Evidence that will support it | Status |
|---|---|---|
| SO1 | FR/NFR lists + elicitation record | Writable once A1/A2 exist |
| SO2 | Architecture, DFDs, approval workflow tests | Writable after B3 |
| SO3 | Functional and field tests per module | PENDING DATA; malware part blocked by C-1 |
| SO4 | Retrieval accuracy check, assistant task tests | PENDING DATA (no retrieval evaluation exists) |
| SO5 | Security and approval tests, audit integrity check, privacy operations | Partly available; field part PENDING DATA |
| SO6 | Offline and field ML metrics | Offline available; field PENDING DATA |
| SO7 | SUS and quality questionnaire | PENDING DATA |

Chapter 2 comparisons that the evidence can support later: ClamAV's ~59.94% detection rate (Splunk) as the reason for layered detection (only if ClamAV is integrated); bounded autonomy and HITL (Waber et al.; Memarian and Doleck) against the approval workflow results; RAG grounding (Lewis et al.; Nemeth et al.) against the retrieval check; attendance acceptance (Dumlao and Villanueva) against SUS.

**Limitations to state (already evidenced):** self-asserted student identity; history-based web enforcement and the private-browsing gap; synthetic training data for the behavioural model; host-only URL features and single-corpus evaluation; local-only audit chain; Lambda concurrency limit; identical-hostname cloning; exam mode clipboard polling at 100 ms (from `docs/FIELD_TEST_PROTOCOL.md` section 5).

## D. Summary of Findings / E. Conclusion

Not writable until B is complete. Each finding must answer one specific problem (SP1-SP5).

## F. Recommendations

Can be outlined now from evidenced limitations:
- **Practical:** formally adopt the proposed-baseline PCU policies (`AdminPolicyPanel`, `policy_adoption`); enable Google sign-in once university approval exists; set Windows policies for private browsing and clipboard history; raise the Lambda concurrency quota.
- **Academic:** validate the behavioural model on real labelled sessions; restore URL path features with a matched corpus; multi-class threat labels; preventive (DNS/proxy) web filtering; cloud-side audit chaining; vector retrieval with academic sources.

---

## Diagrams and figures checklist

| Figure | Exists? | Source to build from |
|---|---|---|
| System architecture | No (text diagram in baseline only) | Baseline section 3 |
| Context DFD | No | A3 above |
| Level 0 DFD | No | A3 above |
| Level 1 DFD (assistant; governance pipeline) | No | `ProductivityAssistant.tsx`, `electron/main.ts:3459-3597` |
| ERD | No | `aws/supabase/ALL_MIGRATIONS.sql` |
| Approval/HITL sequence diagram (optional) | No | `electron/main.ts:3459-3597`, `dispatchTarget.ts` |
| Confusion matrices, calibration curves, feature importance (offline) | **Yes** | `ml/url/reports/*.png`, `ml/behavioral/reports/*.png` |
| Field confusion matrix | No: PENDING DATA | `evaluate_field.py` output |
| SUS result chart | No: PENDING DATA | survey data |
| Screenshots of each module | Not in repo | Capture from the packaged exe |

## Pending experiments and evaluations

| # | Experiment | Instrument / command | Prerequisite | Output for Chapter 4 |
|---|---|---|---|---|
| E-1 | Field scenarios A1-I2 | `docs/FIELD_TEST_PROTOCOL.md` scenario log | ICTC permission, lab PCs, Lambda quota, frozen build | Functional, integration, security tables |
| E-2 | Behavioural field evaluation | `python ml/behavioral/evaluate_field.py exports/*.csv --json field_results.json` | Labelled exports from E-1 | Field confusion matrix and metrics |
| E-3 | Attendance reconciliation | Records CSV vs paper sheet | E-1 with a real class | Agreement rate |
| E-4 | URL baseline re-run | `ml/url/` baseline comparison with deployment hyperparameters | none | Model-selection table |
| E-5 | ClamAV detection test | EICAR file and a clean drive, scanner-unavailable case | C-1 option A implemented | Malware scan test table |
| E-6 | Retrieval check | Question set with expected chunks against `_kb_select` and the live assistant | KB content decided | Retrieval accuracy table |
| E-7 | Latency measurements | Stopwatch per protocol "Latency" | E-1 | NFR performance table |
| E-8 | Resource usage | Task Manager on a lab PC | E-1 | Hardware requirements |
| E-9 | SUS | SUS form | Permission, consent, respondents | SUS table |
| E-10 | ISO/IEC 25010 (if adopted) | Approved questionnaire | Chapter 3 revision approved | Quality characteristic tables |

## Recommended writing order

1. A7 architecture, A4 ERD, A3 DFDs (no dependency; they also help the panel understand the system).
2. A1 FR and A2 NFR (design part), A5 software requirements (after the C-1 decision).
3. Chapter 3 corrections that change methods: instruments (C-11) and ML data source (C-6). These must precede data collection.
4. B1-B3 automated test tables (available now), B4 offline ML tables (after E-4).
5. After field tests: B1-B3 field tables, B4 field metrics, A2 measured NFRs, A6 measured hardware.
6. After surveys: B5-B7.
7. C, then D, E, F last.

Also convert Chapters 1-3 from proposal tense ("will", "proposes") to completed-study tense when the final manuscript is assembled.
