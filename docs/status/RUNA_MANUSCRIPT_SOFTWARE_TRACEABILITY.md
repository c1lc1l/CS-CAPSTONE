# RUNA Manuscript-to-Software Traceability

**Audit date:** 2026-10-27
**Manuscript examined:** `Manuscript-Proper.pdf` (title page through Appendix C; Chapters 1-3 only, written as a proposal). Page numbers below are the manuscript's printed page numbers.
**Software examined:** repository HEAD `d22ce00` (see [RUNA_PROGRESS_BASELINE.md](RUNA_PROGRESS_BASELINE.md) for test evidence V1-V10).

The manuscript is treated as evidence of **intended** design, not of implementation. Nothing here resolves a conflict silently. Each conflict ends with a recommendation and the evidence behind it. The team decides.

---

## 1. Objectives and specific problems

The manuscript states one general objective (p. 5), seven specific objectives (p. 5) and five specific problems (p. 4). The specific problems map to objectives as follows.

| Specific problem (p. 4) | Answered by objective(s) |
|---|---|
| SP1 Functional and non-functional requirements | SO1 |
| SP2 Architecture and features for bounded agentic behaviour | SO2, SO3, SO4 |
| SP3 Distinguishing low-risk autonomous tasks from high-risk escalated tasks | SO5 (and SO6 as input) |
| SP4 Acceptability: functionality, usability, reliability, security support, perceived usefulness | SO7 |
| SP5 Feasibility as a governance-aware model for PCU-D | SO2-SO7 together, plus field evidence |

---

## 2. Objective traceability matrix

Status uses the baseline vocabulary. "Ch4 section" refers to the template headings: A = Project Requirements and Design, B = Presentation of Data, C = Analysis and Interpretation, D-F = Summary, Conclusion, Recommendations.

### SO1. Identify functional and non-functional requirements for all PCU-D labs

| Field | Finding |
|---|---|
| Manuscript requirement | Requirements for attendance monitoring, web governance, malware detection, productivity assistance across all PCU-D labs (pp. 4-5) |
| Module / source | No requirements document exists in the repo. Implicit requirements live in `sprint/stakeholder-decisions.md`, `docs/FIELD_TEST_PROTOCOL.md` (scenarios A1-I2), and the implemented features |
| Status | **PARTIALLY IMPLEMENTED** as documentation. Requirements can be derived from the built system. There is no record of how they were gathered from ICTC (no interview notes, meeting minutes or survey in the repo) |
| Test / verification | Requirements review with the adviser; traceability to field scenarios |
| Existing evidence | Implemented feature set; the 48 field-test scenarios in the protocol; the handoff's lab facts (shared Windows account, no Deep Freeze) |
| Ch4 section | A (Functional and Non-Functional Requirements) |
| Remaining work | Write FR/NFR lists from the implemented system. Record the elicitation source (ICTC meetings, lab observations). Chapter 3 currently has no requirements-gathering step, so state honestly how requirements were obtained |

### SO2. Design an architecture for bounded agentic functions

| Field | Finding |
|---|---|
| Manuscript requirement | Goal interpretation, approved tool use, short-horizon multi-step execution, task-state tracking, risk-based escalation (p. 5) |
| Module / source | `electron/main.ts` (risk rules `:805`, propose `:3459`, approve `:3510`, dispatch `:1233`); `src/app/agentic/` (`riskClassifier.ts`, `toolRegistry.ts`, `vaultTools.ts`, `approvalQueue.ts`); `ProductivityAssistant.tsx`; `aws/lambda/*` |
| Status | **PARTIALLY IMPLEMENTED.** Tool use and risk-based escalation: implemented and tested. Goal interpretation: regex router plus LLM tool selection. Multi-step execution: one tool per turn. Task state: chat history and approval-queue state only |
| Test / verification | Unit tests (V1, V8); scenario D1, E1, H5 in the field protocol |
| Existing evidence | V1 (Lambda `ApprovalTests`, dispatch target tests 10), V8 (classifier rules) |
| Ch4 section | A (System architecture, DFD), C (SO2 finding) |
| Remaining work | Architecture diagram and DFDs from the real system. Either implement a small multi-step plan (for example "create folder, then write notes into it" as two linked actions) or describe execution as single-step tool use |

### SO3. Develop the core modules

| Module (p. 5) | Status | Evidence |
|---|---|---|
| Attendance-related monitoring | **VERIFIED WORKING** (tests); field accuracy PENDING DATA | `src/app/attendance/attendanceStatus.ts` (28 tests), `runa_audit_handler.py` attendance ops |
| Configurable website access control | **PARTIALLY IMPLEMENTED** | Blocklist + history probe + browser kill during student sessions only (`studentRuntimeEnforcement.ts`, `chrome_history.py`, 7 tests) |
| Malware scanning for files and removable media | **NOT IMPLEMENTED** (ClamAV); EICAR stub on USB only | `usb_mount_scan.py`; no ClamAV call anywhere |
| Administrative event monitoring | **VERIFIED WORKING** (tests) | `LabMonitoringPanel.tsx`, `AdminCommandCenter.tsx`, `AuditTrailsPanel.tsx`; lab status 9, critical events 4, audit paging 5 tests |
| Guided productivity assistance | **PARTIALLY IMPLEMENTED** | `ProductivityAssistant.tsx`; vault tools; Groq via AI Lambda |

- **Ch4 section:** A (FR), B (functional and integration test results), C.
- **Remaining work:** malware scanning decision (see conflict C-1); field tests A1-A7, B1, B2.

### SO4. Train or adapt an academic AI assistant with RAG from approved sources

| Field | Finding |
|---|---|
| Manuscript requirement | Academic-oriented assistant, augmented with RAG over approved institutional and educational sources (p. 5; Algorithm 3, pp. 32-33) |
| Module / source | `aws/lambda/runa_ai_task_handler.py:64-160`, `knowledge/*.md`, `scripts/seed_knowledge_base.py`, `ProductivityAssistant.tsx:705-719` |
| Status | **PARTIALLY IMPLEMENTED.** "Adapt" is met through a system prompt and retrieval; there is no training or fine-tuning. Retrieval works for policy questions (V9). The knowledge base has no academic sources and no adopted PCU documents |
| Test / verification | None automated for retrieval. Needed: a retrieval evaluation set (questions with expected chunks) and a grounding check on answers |
| Existing evidence | V9 local retrieval run; AI Lambda auth tests; handoff states 13 live chunks |
| Ch4 section | B (assistant evaluation), C (SO4 finding) |
| Remaining work | Add curated academic and PCU sources (with permission), add a minimum relevance score, show and log citations, then run a small retrieval-accuracy test. Reword "train" to "adapt via retrieval and prompting" |

### SO5. Governance safeguards

| Safeguard (p. 5) | Status | Evidence | Gap |
|---|---|---|---|
| Explicit permissions | **VERIFIED WORKING** | Signed session tokens; per-op role tables in every Lambda (`runa_audit_handler.py:37-61`); `requireRole` checks in `electron/main.ts:2614` | `agent:approve` and `agent:propose` IPC lack a local role check (`electron/main.ts:3459-3597`) |
| Action boundaries | **VERIFIED WORKING** | Vault path containment (`electron/runaFiles.ts`, "per-person file area" tests 3); containment actions never offered to the LLM (`ProductivityAssistant.tsx:713-714`) | - |
| Audit logging | **PARTIALLY IMPLEMENTED** | Local hash chain (14 tests); cloud audit table | Cloud log not chained; local window 500 rows; prompt/URL content logged |
| Confidence-based escalation | **PARTIALLY IMPLEMENTED** | Mechanism works (V8) | Confidence values are constants, not model scores |
| Data Privacy Act controls | **PARTIALLY IMPLEMENTED** | Privacy notice + consent record, export, erase, retention, RLS | No admin data-handling acknowledgement; data minimization not met |
| Human review for high-risk/irreversible actions | **VERIFIED WORKING** (Lambda level) | Approvals Lambda admin-only decisions (`ApprovalTests`); self-approval refused (`electron/main.ts:3522`) | Field scenarios D1, E1, H5 pending |

- **Ch4 section:** B (security control and approval workflow tests), C.

### SO6. Train and evaluate ML classifiers for threat detection and behavioural anomaly detection (Precision, Recall, F1)

| Model | Status | Evidence | Gap |
|---|---|---|---|
| Threat detection | **VERIFIED WORKING** as a **phishing URL** classifier (offline) | `ml/url/reports/metrics.json`; deployed model at threshold 0.7: precision 0.9704, recall 0.6217, F1 0.7579 (`ml/url/README.md`, `deploy_model_comparison.json`); V7 | Not a file/USB malware classifier; baseline comparison not re-run for deployed hyperparameters |
| Behavioural anomaly | **VERIFIED WORKING** offline on a **synthetic reference dataset** | `ml/behavioral/reports/metrics.json`; at 0.7: precision 0.9592, recall 0.4896, F1 0.6483 (`ml/behavioral/README.md`) | No real labelled data; field evaluation PENDING DATA |

- **Ch4 section:** B (Random Forest evaluation), C.
- **Remaining work:** re-run the URL baseline comparison; run the field evaluation (`ml/behavioral/evaluate_field.py`) on labelled exports; correct Chapter 3's claim about where training data came from (conflict C-6).

### SO7. Evaluate functionality, usability, reliability and perceived usefulness among intended users

| Field | Finding |
|---|---|
| Manuscript requirement | Evaluation among intended users (p. 5); SP4 adds security support. Chapter 3 names SUS as the **only** instrument, administered to ICTC personnel after each iteration (pp. 37-40) |
| Module / source | None needed in code. Instruments are documents |
| Status | **NOT IMPLEMENTED.** No SUS form, no ISO/IEC 25010 or usefulness questionnaire, no respondent data in the repo |
| Test / verification | SUS (usability only). Functionality, reliability, security support and perceived usefulness have no instrument |
| Existing evidence | None |
| Ch4 section | B (respondent profile, SUS, ISO/IEC 25010 tables), C |
| Remaining work | Add a validated instrument for the other qualities (ISO/IEC 25010-based questionnaire is cited in the references but never described) and get adviser approval of the Chapter 3 change before collecting data |

### General objective

"Design and develop a bounded agentic desktop-based RPA prototype for all PCU-D computer laboratories" (p. 5).
- **Design and develop:** substantially met, with the gaps above.
- **"All PCU-D computer laboratories":** the code supports five lab IDs (`COMLAB_STATION_IDS = ["08" ... "12"]`, `electron/main.ts:496`). The population section names "selected computer laboratories in the New Academic Building" (p. 37). Evaluation will be prototype-scale (10-20 PCs, p. 35). See conflict C-10.

---

## 3. Requirement-level traceability (claims extracted from Chapters 1-3)

| ID | Manuscript claim (page) | Implementation | Status | Evidence / location |
|---|---|---|---|---|
| R-01 | Central administrator server hosts dashboard, policy engine, audit aggregation, AWS layer (p. 6) | Serverless Lambdas + Supabase; dashboard is the desktop app with an admin session | **NOT IMPLEMENTED as described** (different architecture) | `aws/lambda/`, `electron/main.ts:487-492` |
| R-02 | Monitoring of every client regardless of an active student session: unauthorized access, idle status, hardware events (p. 6) | Station liveness every 2 min without a session. USB scans and browser enforcement only during student sessions. Optional full-screen sign-in gate | **PARTIALLY IMPLEMENTED** | `electron/main.ts:733`, `:1635-1641`; `runa_policy_handler.py:1101` |
| R-03 | Bulk account provisioning via CSV import or directory enrollment for students or staff (p. 6) | Per-class roster CSV import; staff accounts individually; no directory enrollment | **PARTIALLY IMPLEMENTED** | `RosterImporter.tsx`, `rosterImport.ts` (8 tests), `electron/main.ts:2705` |
| R-04 | Multi-layered local malware scanning of downloads and removable media using ClamAV (pp. II, 7, 12, 34) | EICAR marker check on top-level files of removable drives; no ClamAV; no download scanning | **NOT IMPLEMENTED** (ClamAV) / **MOCK / STUB** (EICAR) | `usb_mount_scan.py`; `service.py:53-58`, `:313-327` |
| R-05 | Reporting: usage analytics, security event timelines, malware detection summaries, attendance histories, web governance logs, exportable (p. 7) | Audit CSV, attendance records CSV, field data CSV, USB timeline, one occupancy chart. No malware summary or usage-analytics report | **PARTIALLY IMPLEMENTED** | `AuditTrailsPanel.tsx`, `ClassRecords.tsx`, `FieldDataExport.tsx`, `AdminCommandCenter.tsx:726` |
| R-06 | Assistant tasks: file organization/renaming in lab directories, lesson/reading summaries, code explanation, template code scaffolding, study notes, reminders (p. 7) | Vault create/write/move/read/delete; LLM chat for summaries, explanation, scaffolding, notes; in-app reminders (fire only while the window is open) | **IMPLEMENTED BUT UNVERIFIED** (no task-level evaluation) | `ProductivityAssistant.tsx`, `vaultTools.ts`, `toolRegistry.ts` |
| R-07 | Escalates ambiguous, policy-sensitive, privacy-sensitive or out-of-taxonomy requests (p. 7) | Regex patterns for refusals, integrity and email/LMS escalation; other requests go to the LLM unclassified | **PARTIALLY IMPLEMENTED** | `ProductivityAssistant.tsx:99-140` |
| R-08 | Electron + TypeScript UI, Python microservice, embedded key-value store, AWS Lambda, Supabase (p. 7) | As stated | **VERIFIED WORKING** (build/test) | V1-V5 |
| R-09 | ML models are prototype-scale and not equivalent to production antivirus (p. 8) | True; but the "malware detection capability... combining ClamAV with ML threat classification" premise is not met | Consistent as a limitation | - |
| R-10 | Audit access restricted exclusively to authenticated administrators with role-based authorization (p. 8) | Admins see all; students can list only their own rows; professors see risk bands, not rows | **IMPLEMENTED, differs** | `runa_audit_handler.py:38` (`"list": ("admin","student")`), `:284-301` |
| R-11 | All logs through a single append-only path with hash-chained integrity; any alteration or deletion detectable (pp. 8, 20) | Local per-PC chain over the last 500 rows; cloud table unchained and modified by erase/retention | **PARTIALLY IMPLEMENTED** | `electron/auditChain.ts`, `electron/main.ts:841`, `runa_audit_handler.py:1072-1137` |
| R-12 | Data minimization: log only activity type, timestamp, account ID and outcome, not personal content (p. 8) | Prompts, URLs, file paths and domains are logged | **CONTRADICTED** | `ProductivityAssistant.tsx:506`; `studentRuntimeEnforcement.ts:143`; `StudentDashboard.tsx:287` |
| R-13 | Admins acknowledge a data handling agreement on first access to the audit dashboard (p. 8) | Everyone accepts a general privacy notice at sign-in; no admin agreement | **NOT IMPLEMENTED** | `ConsentGate.tsx`, `privacyNotice.ts` |
| R-14 | Log exports subject to ICTC data privacy officer review (p. 8) | Procedural; export is admin-only in code (`electron/main.ts:3370`) | Procedural, not software | - |
| R-15 | Automation levels: assistant L3, web filtering L4, malware scanning L6, admin override L1 (p. 24) | Assistant: LOW actions auto-run (higher than L3 for vault writes). Blocklist additions need approval (L4 met). USB scan auto, eject needs approval. Override by admin | **PARTIALLY CONSISTENT** | `RISK_RULES` |
| R-16 | NIST CSF 2.0 mapping incl. "recovery through hash-chained audit records and exportable incident reports" (p. 25) | Audit export exists; no incident report format | **PARTIALLY IMPLEMENTED** | - |
| R-17 | Cloud-primary: AI reasoning, policy enforcement, approval brokering, audit logging delegated to Lambda; Groq via AI Lambda (pp. 25-26) | Correct for AI, approvals, audit and policy storage. **Policy enforcement and risk classification run locally** in Electron | **MOSTLY CONSISTENT** | `electron/main.ts:805-834`, `studentRuntimeEnforcement.ts` |
| R-18 | KB stores lab policies, academic guidelines and threat category definitions as chunks in Postgres, lexical scoring, admins update by uploading documents (p. 26) | Chunks and lexical scoring: yes. Content: governance and session behaviour only. Updating: run `scripts/seed_knowledge_base.py`, no admin upload UI | **PARTIALLY IMPLEMENTED** | `runa_ai_task_handler.py:64-160`, `scripts/seed_knowledge_base.py` |
| R-19 | Conceptual framework: sensing of USB insertions, **network socket connections, user file modifications** (p. 29) | USB yes. Network sockets and general file modifications: no | **PARTIALLY IMPLEMENTED** | - |
| R-20 | "Cloud-assisted anomaly detection" (p. 30) | Behavioural model runs locally in the sidecar | **DIFFERS** | `service.py:424` |
| R-21 | Algorithm 1: behavioural model output raises session risk before any autonomous action (pp. 30-31) | Not wired into the risk classifier | **NOT IMPLEMENTED** | `electron/main.ts:3459` |
| R-22 | Algorithm 1: blocking a URL on the active blacklist is autonomous low-risk (p. 31) | Blocking an already-listed domain is autonomous (browser kill). Adding a domain is HIGH | **CONSISTENT** with nuance | `RISK_RULES.enforce_blocklist = "high"` |
| R-23 | Algorithm 1: short-horizon task context kept in local persistent storage (p. 31) | Approval queue and audit in electron-store; chat history in renderer memory | **PARTIALLY IMPLEMENTED** | `electron/main.ts:845-960` |
| R-24 | Algorithm 2: ClamAV Phase 1, RF threat classifier on file features, quarantine, Phase 2 hash to cloud (pp. 31-32) | None of the ClamAV, file-feature RF, file quarantine or hash steps exist. The algorithm's final sentences already say ML runs on the URL path and file features are future work | **NOT IMPLEMENTED** (and internally contradicted) | see R-04 |
| R-25 | Algorithm 3: classify request against taxonomy; out-of-taxonomy escalated without retrieval; retrieval queries, passages and responses logged (pp. 32-33) | Regex taxonomy partial; most requests go to retrieval + LLM; prompt logged, passages and responses not logged | **PARTIALLY IMPLEMENTED** | `ProductivityAssistant.tsx:485-800` |
| R-26 | Algorithm 4: two RF models; threat model classifies **file and USB events** into benign/suspicious/malicious (p. 33) | Threat model classifies **URL hosts**, binary, banded into benign/suspicious/malicious at 0.3/0.7 | **DIFFERS** | `ml/url/`, `service.py:138-145` |
| R-27 | Algorithm 4: model scores calibrate the escalation confidence threshold (p. 33) | Threshold 0.7 shared by name; actions carry constant confidences | **PARTIALLY IMPLEMENTED** | see I-3 |
| R-28 | Software: Python microservice handles AWS service integration (p. 34) | Sidecar calls the AI Lambda only; Electron main calls the other Lambdas | **MOSTLY CONSISTENT** | `service.py:482` |
| R-29 | Deterministic rule-based dispatcher, every action maps to an auditable rule (p. 34) | Yes | **VERIFIED WORKING** | V8 |
| R-30 | Offline: core session, attendance and approval functions operate from local cache (p. 34) | Attendance check-in/out and audit queue offline; **sign-in needs the cloud**; approvals can be read from cache but not decided across PCs | **PARTIALLY IMPLEMENTED** | README "When the cloud is unreachable" |
| R-31 | Pilot covers about 10-20 lab computers across all labs (p. 35) | Supported; no field run yet | **PENDING DATA** | - |
| R-32 | ML trained on labelled security and session telemetry **extracted from the system's operational environment** (p. 38) | URL: public PhiUSIIL dataset. Behavioural: synthetic reference dataset. Neither came from RUNA's environment | **CONTRADICTED** | `ml/url/README.md`, `ml/behavioral/README.md` |
| R-33 | Models integrated only after meeting usability and governance requirements (p. 38) | No acceptance criteria defined; models already integrated | **NOT DEFINED** | - |
| R-34 | SUS administered to ICTC after each iteration (pp. 38-40) | No SUS administered | **PENDING DATA** | - |

---

## 4. Answers to the specific architecture questions

| # | Question | Finding | Evidence |
|---|---|---|---|
| Q1 | Which LLM provider? | **Groq** (OpenAI-compatible API), default model `llama-3.3-70b-versatile`, overridable by the `GROQ_MODEL` Lambda variable. No Bedrock, Anthropic Claude or Amazon Nova. Fallback: a labelled offline message when Groq fails; a "busy" message on HTTP 429; and the desktop's regex stub replies for refusals and local tools | `runa_ai_task_handler.py:8-15`, `:395-424`; `ProductivityAssistant.tsx:99` |
| Q2 | Lambda, Supabase, DynamoDB, central server? | Lambda (4 functions) and Supabase: integrated and test-covered; live deployment is a prior claim. DynamoDB: **not used**. Central administrator server: **does not exist** | `aws/lambda/`, `aws/supabase/`; search found no DynamoDB code |
| Q3 | Is RAG functional? | **Yes, as lexical retrieval** over 13 chunks of team-written policy text. It runs server-side on every assistant call (`useKnowledgeBase: true`). It lacks academic sources, a relevance floor and citation display/logging | V9; `ProductivityAssistant.tsx:718` |
| Q4 | Is the trained RF integrated, or only in Colab? | **Integrated.** Both RF models are trained by scripts in `ml/`, bundled into the sidecar and served by `/analyze-url` and `/score-session`. The Colab file at the repo root is a separate, non-integrated experiment on the same public dataset | V7; `service.py:126-135` |
| Q5 | Is phishing URL classification presented as malware or behavioural detection? | **Yes, in the manuscript.** Algorithm 4 (p. 33) and the Executive Summary describe a "threat detection" model for file and USB events. The real model classifies URL hosts as phishing or legitimate. Algorithm 2's last sentences (p. 32) partly correct this. The behavioural model is separate and correctly described as session-based | `ml/url/README.md` |
| Q6 | Are risk rules separate from ML probabilities? | **Yes.** Tiers come from a fixed table. ML probabilities are shown to humans and stored, never mapped to tiers. The only bridge is the `confidence` field, which is currently a constant | V8; `LabMonitoringPanel.tsx:521` |
| Q7 | Does ClamAV handle unavailability and Windows? | ClamAV is not integrated, so the question of safe handling does not arise yet. The service does start safely without ClamAV and labels itself "stub". The existing probe uses a Unix socket and would fail on Windows | `service.py:53-58`, `:318` |
| Q8 | Are security events recorded in tamper-evident logs? | **Locally, yes, with limits:** each PC hash-chains its own latest 500 rows; verification is an auditable admin action. **In the cloud, no:** the shared table has no chain and is modified by privacy erase and retention | `electron/auditChain.ts`, `electron/main.ts:3674` |
| Q9 | Does provisioning and monitoring without student logins work? | Provisioning: roster CSV per class (tested); no directory import. Monitoring without login: PC online/offline status only. USB and browser checks need a signed-in student. The optional sign-in gate makes a PC unusable until sign-in | `electron/main.ts:733`, `:1641`; `rosterImport.test.mjs` |
| Q10 | All-labs design vs prototype-scale evaluation? | The design text claims all PCU-D labs (pp. 3, 5, 6). The code supports labs 08-12. The population is ICTC staff of the New Academic Building. The pilot is 10-20 PCs. The manuscript states both views without reconciling them | `electron/main.ts:496`; pp. 35, 37 |

---

## 5. Documented vs intended vs implemented

| Area | Older draft (deleted `Agentic RPA Thesis Rationale.md`) | Current manuscript (`Manuscript-Proper.pdf`) | Implemented (HEAD `d22ce00`) |
|---|---|---|---|
| AI provider | Amazon Bedrock | Groq via AI Lambda | Groq via AI Lambda |
| RAG store | S3 + Bedrock Knowledge Bases (vector) | Postgres chunks, lexical scoring | Postgres chunks, lexical scoring |
| Policy/session store | DynamoDB | Supabase | Supabase |
| Audit immutability | CloudTrail, "cannot be altered by anyone" | Single append-only hash-chained path | Local per-PC chain (500 rows); cloud unchained |
| Local store | SQLite | Embedded key-value store | electron-store (JSON key-value) |
| Auth | Cognito | not specified in detail | Class/faculty/visitor codes + admin passphrase, HMAC tokens; Google dormant |
| Admin host | central server | central administrator server **and** serverless Lambda | serverless only |
| Malware scanning | ClamAV + RF file classifier | ClamAV + RF file classifier (Algorithm 2 hedges) | EICAR marker on USB; no ClamAV |
| Threat ML | file/USB event RF | file/USB event RF (Algorithm 4) | phishing URL host RF |
| Behavioural ML | trained on system telemetry | trained on operational telemetry (Ch3) | synthetic reference dataset |
| Escalation input | behavioural model + confidence | behavioural model + confidence | rule table + constant confidence |
| Evaluation | SUS | SUS (ISO/IEC 25010 in references only) | none collected |
| Roles | student, admin | student, admin (ICTC) | student, professor, admin |
| Exam mode, class codes, privacy requests | absent | absent | implemented |

The current manuscript already moved most cloud claims to match the code. The remaining mismatches are concentrated in malware scanning, ML scope and data source, escalation inputs, audit immutability and data minimization.

---

## 6. Material conflicts and recommended corrections

Each item states the conflict, the evidence and a recommendation. The team and adviser decide.

| ID | Conflict | Evidence | Recommendation |
|---|---|---|---|
| C-1 | Malware scanning with ClamAV is promised in the title, Executive Summary, Scope, Definitions, Algorithm 2, and Software/Hardware Requirements. It is not implemented | `usb_mount_scan.py`; `requirements-sidecar.txt` has no clamd | **Decision needed.** Option A (recommended, because the title depends on it): integrate ClamAV for Windows (`clamscan.exe` or clamd over TCP) for removable media, with timeouts, "scanner unavailable" handling, freshclam status and a reported signature version, then test it with EICAR and a clean drive. Option B: re-scope the manuscript to a signature-marker prototype and move ClamAV to recommendations. Option B weakens the title claim |
| C-2 | Algorithm 4 describes a file/USB threat RF; the real model is a phishing URL RF | `ml/url/` | Rewrite Algorithm 4 and the Executive Summary to name "phishing URL threat classification", binary, banded at 0.3/0.7. Keep Algorithm 2's own disclaimer and remove the file-feature RF phase from its steps |
| C-3 | Central administrator server vs serverless | `aws/lambda/`; p. 6 vs pp. 25-26 | Replace "central administrator server" with the serverless description already used on pp. 25-26. One architecture, stated once |
| C-4 | Behavioural model raises session risk before autonomous action | no call site | Either wire the behavioural band into `classifyAction` (raise one tier when the current student's band is "malicious") and test it, or reword Algorithm 1 so the model informs professors and administrators rather than gating actions |
| C-5 | Confidence-based escalation from model scores | constants at `ProductivityAssistant.tsx:440,651` etc. | Either pass the URL model's probability (or 1 minus the anomaly probability) as `confidence` where a model drives the proposal, or describe confidence as a fixed per-source prior. Do not claim calibration from model scores until the code does it |
| C-6 | Chapter 3 says models were trained on data "extracted from the system's operational environment" | `ml/*/README.md` | Correct to: URL model trained on PhiUSIIL (UCI id 967); behavioural model trained on a synthetic reference dataset whose generator is documented; field data used only for evaluation. Keep the team's own wording rule: "synthetic reference dataset" |
| C-7 | Audit "single append-only path, any alteration or deletion detectable" | `auditChain.ts`, retention and erase ops | Either add a cloud-side chain or append-only enforcement (for example a Postgres trigger that rejects UPDATE/DELETE except through logged erase/retention functions) or narrow the claim to "each workstation's recent local audit sequence is hash-chained; cloud records are access-controlled and changes by erase/retention are themselves audited". Also fix the verifier so a row missing its hash after a hashed row counts as a break |
| C-8 | Data minimization ("not personal content") | prompt and URL logging | Either stop logging prompt text and full URLs (log lengths, domains or hashes instead) or revise the claim and justify each content field under RA 10173 proportionality |
| C-9 | Admin data-handling agreement on first audit access | none | Implement a one-time admin acknowledgement (small: reuse the consent mechanism with a separate version key) or remove the sentence |
| C-10 | "All PCU-D labs" vs labs 08-12 vs New Academic Building population vs 10-20 PC pilot | `electron/main.ts:496`; pp. 6, 35, 37 | State the design scope (architecture supports any lab ID assigned by an admin) separately from the evaluation scope (named labs, named PC count, named respondents). Note that lab IDs are fixed in code: `COMLAB_STATION_IDS` (`electron/main.ts:496`, enforced at `:796`) and `src/app/data/comlabs`. Adding a lab today needs a code change and a rebuild |
| C-11 | SP4/SO7 list functionality, reliability, security support and usefulness, but SUS measures usability only | Ch3 pp. 38-40 | Add an ISO/IEC 25010-based questionnaire (or TAM for perceived usefulness) to Chapter 3 with its scale, validation and statistical treatment, before data collection |
| C-12 | Offline operation of "core session" functions | README offline section | Narrow to what works offline: attendance check-in/out queueing, audit queueing, cached blocklist, last exam state |
| C-13 | Implemented features absent from the manuscript: professor role, class/faculty/visitor codes, exam mode with clipboard control, station designation, privacy export/erase/retention, policy adoption tracking | `src/app/components/ProfessorDashboard.tsx`, `electron/enforcement/examMode.ts`, `AdminStationsPanel.tsx`, `AdminPolicyPanel.tsx` | Add them to Scope and to the Chapter 4 FR list, or the panel will see undocumented features |
| C-14 | Chapter 2 places Software and Hardware Requirements under "Resources"; the template puts them in Chapter 4 | template p. "Chapter 4 - Resources" | Move or repeat them in Chapter 4 A, updated to the real stack (Groq, Supabase, electron-store, no ClamAV unless C-1 option A) |
| C-15 | Definition 2 (AWS used for analytics, logging, identity, AI) and Definition 14 ("cloud-assisted monitoring") | AWS hosts only Lambda + EventBridge; AI is Groq; identity is custom tokens | Update definitions to the real services |

---

## 7. Objectives that cannot currently be demonstrated

| Objective | Why not | What unblocks it |
|---|---|---|
| SO3 (malware scanning part) | No ClamAV integration | C-1 decision, then implementation and EICAR test |
| SO6 (field performance) | No labelled field sessions | Field tests B1-B5 and the labelling procedure in `docs/FIELD_TEST_PROTOCOL.md` section 2 |
| SO7 | No instrument beyond SUS; no respondents surveyed | Instrument approval, ICTC permission, survey sessions |
| SP5 (feasibility in PCU-D) | No deployment on lab PCs yet | Field tests across the pilot PCs; Lambda quota |
| SO1 (elicitation evidence) | No record of requirements gathering | Write up ICTC consultations; if none happened, say requirements were derived from observation and stakeholder decisions |
