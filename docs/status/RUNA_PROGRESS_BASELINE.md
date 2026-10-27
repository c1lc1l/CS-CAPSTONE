# RUNA Progress Baseline

**Audit date:** 2026-10-27
**Audit type:** read-only, evidence-based. No application source, manuscript, configuration, database or cloud resource was changed. The only files created are the four reports in `docs/status/`.
**Companion reports:** [RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md](RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md), [RUNA_CHAPTER4_READINESS.md](RUNA_CHAPTER4_READINESS.md), [RUNA_MASTER_PENDING_TASKS.md](RUNA_MASTER_PENDING_TASKS.md)

### How to read the evidence labels

| Label | Meaning in this report |
|---|---|
| **Executed in this audit** | A command or script was run on 2026-10-27 and its output is summarized here. |
| **Prior claim** | Stated in `handoff-runa.md` (2026-10-15) or sprint notes. Not re-run in this audit. Treat as secondary evidence. |
| **Code only** | The implementation exists in source. No test or run demonstrates it. |

Status vocabulary: VERIFIED WORKING, IMPLEMENTED BUT UNVERIFIED, PARTIALLY IMPLEMENTED, MOCK / STUB / DEMO ONLY, NOT IMPLEMENTED, BROKEN, UNKNOWN.

---

## 1. Repository checkpoint

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `d22ce0076ce4325c036531bcd898956fcac9c966` ("docs: lab testing guidebook...", 2026-10-15 19:53 +0800) |
| Remote | `origin` = github.com/c1lc1l/CS-CAPSTONE; local `main` is level with `origin/main` |
| Commits on main | 29 |
| Last code commit | `6b9da54` (2026-10-15 17:11): field-test readiness fixes, Electron 44, 66 files changed |
| Release artifact | `release/PCU Lab Portal 1.0.0.exe`, built 2026-10-15 03:36, 191.8 MB. SHA-256 recomputed in this audit and **matches** `release/SHA256SUMS.txt` (`32f705b4...fae27`). |
| Build vs HEAD | No tracked source file under `electron/`, `src/`, `python-service/`, `aws/`, `ml/*/features.py` or `package.json` is newer than the exe (file timestamps). The exe very likely matches HEAD. This was not proven by rebuilding. |

### Working-tree status

| Path | State | Implication |
|---|---|---|
| `Agentic RPA Thesis Rationale.md` | deleted, not committed | Older manuscript draft (Markdown export) that describes Bedrock, GuardDuty, DynamoDB, Cognito, CloudTrail, S3 and SQLite. Superseded by `Manuscript-Proper.pdf`. The handoff records that deleting it is the team's decision. Commit the deletion or restore the file; do not leave it half-deleted. |
| `Agentic RPA Thesis Rationale (1).md` | deleted, not committed | A second variant of the same older draft. Same decision applies. |
| `Manuscript-Proper.pdf` | untracked, 13.9 MB | Current manuscript (Chapters 1 to 3, proposal stage). Decide whether it belongs in git. |
| `Manuscript-Template CONTENT FORMAT.pdf` | untracked | College template. Defines the Chapter 4 structure used in the readiness report. |
| `handoff-runa.md` | untracked | Session handoff from 2026-10-15 with the AWS account ID, Lambda URLs and operational facts. The admin passphrase is already redacted. The Lambda URLs are already in committed code (`electron/main.ts:487-492`). The account ID and admin email are better kept out of a public repo. |

**Secrets.** `.env` and `runa.config.json` exist locally and are git-ignored (`git check-ignore` confirmed both, plus `archive/`, `release/`, `dist/` and `ml/**/model/`). Their contents were not opened.

### Context documents requested by the team

| File | Found? |
|---|---|
| `Manuscript-Proper.pdf` | Yes (repo root, untracked) |
| `Manuscript-Template CONTENT FORMAT.pdf` | Yes (repo root, untracked) |
| `START-HERE.md` | **Missing** from this repository |
| `RUNA-PROJECT-CONTEXT.md` | **Missing** |
| `DECISIONS-AND-CONFLICTS.md` | **Missing** |
| `CONVERSATION-HANDOFF.md` | **Missing**. The closest equivalent is `handoff-runa.md`. |
| Other specs used | `README.md`, `docs/*.md` (4 files), `sprint/*.md` (11 files, marked historical), `aws/lambda/README.md`, `ml/*/README.md`, `knowledge/*.md` |

Files that exist only in a separate ChatGPT Project are not visible here. Anything they say that is not in this repo is not reflected in these reports.

---

## 2. Development milestones (from git history)

| Date | Commit(s) | Milestone |
|---|---|---|
| 2026-05 (early) | `63c0966` to `0431197` | Initial Electron + React lab portal; Electron boots with React UI |
| 2026-05 | `5e12b62`, `29df2c3`, `b204c5e` | Pivot to a "bounded agentic spine": IPC, session, HITL queue; renderer wired to the Python sidecar |
| 2026-05 | `c25db71`, `e6c21d4`, `6b3885b` | AI runtime moved to Groq; Supabase shared state; cloud Lambda handlers |
| 2026-05 to 09 | `855d741`, `dcf20d8`, `1fc2043`, `2c47455` | Lab attendance, RAG knowledge base, offline resilience, real HITL execution, LLM tool-calling for vault files |
| 2026-09-17/18 | `a01d9a2`, `6002d0b`, `83032da`, `5aa5da8`, `21a1b96`, `78c0cb0`, `b0ee3f0`, `571b302` | Behavioural anomaly model, audit hash chaining, URL threat classifier, both models served from the sidecar, PC-targeted approved actions |
| 2026-10-11 | `f43d968` | Google sign-in (later made dormant), signed session tokens, professor workflows |
| 2026-10-14 | `a950031` | Class-code sign-in, settings built into the exe, live deployment tooling |
| 2026-10-15 | `6b9da54`, `d22ce00` | Field-test readiness fixes, Electron 44, lab testing guidebook |

No commits since 2026-10-15. Per the handoff, the four Lambdas and Supabase migrations 001-011 were deployed and live-verified on 2026-10-15 (prior claim). **Field tests have not started.** The handoff says so, and no field export exists anywhere in the repo.

---

## 3. Architecture as implemented

```
 Lab PC (Windows)                                  AWS ap-southeast-1               Supabase (Postgres)
 +--------------------------------------+          +---------------------------+    +----------------------+
 | Electron 44 main process (main.ts)   |  HTTPS   | runa_policy_handler       |    | 16 tables, RLS on,   |
 |  - sign-in, session watchdog         |--------->|  sign-in, stations, exam, |--->| anon/auth revoked    |
 |  - risk rules, approvals, dispatch   | shared   |  blocklist, accounts      |    | (migrations 001-011) |
 |  - enforcement loops, audit chain    | key +    | runa_audit_handler        |--->|                      |
 |  - electron-store (local cache)      | session  |  audit, attendance,       |    |                      |
 | React 18 renderer (Vite)             | token    |  classes, privacy ops     |    |                      |
 |  - student / professor / admin UIs   |          | runa_approvals_handler    |--->|                      |
 | Python sidecar (Flask, PyInstaller)  |          | runa-ai-task -------------+--> Groq API (llama-3.3-70b)
 |  - USB list + EICAR quick scan       |--------->|  + lexical RAG over       |--->| runa_knowledge_chunks|
 |  - browser-history probe             | /ai-task |    knowledge chunks       |    +----------------------+
 |  - URL RF model, behavioural RF model|          +---------------------------+
 +--------------------------------------+          EventBridge daily keep-alive -> policy Lambda
```

There is **no central administrator server**. The "admin dashboard" is the same desktop app opened with an administrator session. Shared state lives in Supabase behind four Lambda Function URLs.

### Component inventory

| Layer | Technology (version from `package.json` / `requirements-sidecar.txt`) | Main paths |
|---|---|---|
| Desktop shell | Electron 44.7.2, TypeScript 5.6, electron-store 8 (embedded key-value store) | `electron/main.ts` (4,026 lines), `electron/preload.ts`, `electron/auth/`, `electron/enforcement/` |
| UI | React 18.3.1, Vite 6.3.5, Tailwind 4.1, MUI 7, Radix UI, Recharts 2.15 | `src/app/components/` |
| Sidecar | Python (3.12 target), Flask 3.1, scikit-learn 1.5.2, pandas, joblib, pyusb, PyInstaller 6.18 | `python-service/service.py`, `python-service/enforcement/` |
| Cloud functions | AWS Lambda (python3.12, Function URLs), 4 functions | `aws/lambda/*.py` |
| Database | Supabase Postgres, 16 tables, RLS enabled, migrations 001-011 | `aws/supabase/migrations/`, `aws/supabase/ALL_MIGRATIONS.sql` |
| LLM | Groq chat completions, default model `llama-3.3-70b-versatile` | `aws/lambda/runa_ai_task_handler.py:8-15` |
| ML | scikit-learn Random Forests (URL phishing; behavioural anomaly) | `ml/url/`, `ml/behavioral/` |
| Knowledge base | 2 Markdown files, 13 chunks (13 in the live DB per the handoff; 13 also reproduced locally in this audit) | `knowledge/`, `scripts/seed_knowledge_base.py` |

**Not used anywhere in code:** Amazon Bedrock, Amazon Nova, Anthropic Claude, DynamoDB, Cognito, CloudTrail, GuardDuty, S3, CloudWatch dashboards, SQLite. A search over `electron/`, `src/`, `aws/` and `python-service/service.py` found none.

**Database tables:** approval_requests, audit_log, blocked_domains, runa_knowledge_chunks, lab_attendance_sessions, classes, class_roster, exam_mode, stations, policy_adoption, accounts, consents, access_codes, attendance_overrides, class_exceptions, auth_failures.

**Roles implemented:** student, professor (faculty), administrator, plus internal `system` and `agent` actors. The professor role, class codes, visitor codes, exam mode and privacy-request handling are implemented but not described in the manuscript.

---

## 4. Verification executed in this audit

All commands are non-destructive. Builds were written to the scratchpad, except `npm test`, whose first step recompiles `dist-electron/` (a git-ignored build output).

| # | Check | Command | Result | Output summary |
|---|---|---|---|---|
| V1 | Full test suite | `npm test` | **PASS** | "All 32 suites passed in 23.2s". 237 JavaScript tests across 27 suites, 168 Lambda handler tests, 5 sidecar token tests, 7 browser-history tests, 16 field-evaluation tests, plus the SQL bundle freshness check. Includes migrations applied to an in-process Postgres (18 tests). |
| V2 | Renderer type check | `npx tsc --noEmit -p tsconfig.json` | **PASS** | 0 errors (covers `src/**`). |
| V3 | Main-process compile | `tsc -p tsconfig.electron.json` (first step of V1) | **PASS** | Compiled without errors. |
| V4 | Production renderer bundle | `npx vite build --outDir <scratchpad>` | **PASS** | Built in 13.9 s. Warning: one 1.15 MB JS chunk (334 KB gzip). |
| V5 | Build configuration | `node scripts/check_build_config.mjs` | **PASS** | `runa.config.json` present with non-example values. Node module-type warning only. |
| V6 | Release checksum | `sha256sum "release/PCU Lab Portal 1.0.0.exe"` | **PASS** | Matches `SHA256SUMS.txt`. |
| V7 | ML models load and score | sidecar venv Python, scratch script | **PASS** | scikit-learn 1.5.2. URL model: google.com 0.155, pcu.edu.ph 0.053, a made-up phishing-style host 0.999. Behavioural model loads; the synthetic dataset has 4,000 sessions (3,522 normal, 478 anomalous). |
| V8 | Risk classifier rules | Node `--experimental-strip-types` on a scratch copy of `riskClassifier.ts` | **PASS** | 7 of 7 cases: confidence below 0.7 raises LOW to MEDIUM and MEDIUM to HIGH; unknown action types default to HIGH; 19 rules. The rule tables in `electron/main.ts:805` and `src/app/agentic/riskClassifier.ts:21` are identical. |
| V9 | RAG retrieval scoring | Python, imports `runa_ai_task_handler._kb_select` on local `knowledge/` | **PASS with defect** | Policy questions retrieve the right section ("USB during an exam" retrieves "USB and removable media"). Off-topic questions ("capital of France", "explain recursion") still receive 3 unrelated chunks, because scoring counts common words and has no minimum score. |
| V10 | Train/serve feature skew | Python, behavioural model on synthetic normal sessions | **Measured** | Setting `distinct_domains` to 0, which is what the live app produces, moved the mean anomaly probability from 0.041 to 0.044 and the flag rate at 0.7 from 0.06% to 0%. Small effect on this dataset. |
| - | Live app launch, live Lambda calls, live Groq call, USB insertion | not run | **NOT RUN** | Out of scope: these touch production services or need hardware. Exact commands are in the master task list. |

Scratch scripts and logs: `C:\Users\Benedict\AppData\Local\Temp\claude\c--Users-Benedict-Developer-personal-CS-CAPSTONE\63603c8f-d020-445b-a4f4-06e25372326b\scratchpad\`

---

## 5. Subsystem status

### 5.1 Electron app, React UI, IPC, Python sidecar: **VERIFIED WORKING (build and test level)**
- **Evidence:** V1 to V6. The sidecar starts from `electron/main.ts:1725` (`startPythonService`) with a per-launch access token; `python-service/test_local_token.py` (5 tests) passes. About 100 `ipcMain.handle` channels in `electron/main.ts:2228-3788`, exposed only through `electron/preload.ts`.
- **Prior claim:** live click-through of the packaged exe passed on 2026-10-15 (handoff).
- **Missing:** a launch of the packaged exe on a real lab PC.
- **Next action:** smoke-launch the exe on one lab PC before field tests.

### 5.2 Authentication, sessions, attendance: **VERIFIED WORKING (unit and contract level); field accuracy PENDING DATA**
- **Evidence:** sign-in by class code, faculty code, visitor code and admin email + passphrase (`aws/lambda/runa_policy_handler.py:695`, `:763`); HMAC session tokens (`:524`); session expiry and idle sign-out (`electron/auth/sessionPolicy.ts`); attendance status rules (`src/app/attendance/attendanceStatus.ts`). Tests: session policy 9, cloud auth contract 9, attendance status 28, roster import 8, Lambda `SignInTests` and `ClassCodeSignInTests`.
- **Known limits (documented by the team):** student identity is self-asserted (code + student number). Google sign-in is built but dormant.
- **Missing:** attendance accuracy against a paper sign-in sheet (field scenarios A1 to A7).

### 5.3 Server-client architecture, endpoint-to-admin communication, provisioning: **PARTIALLY IMPLEMENTED**
- **What exists:** a serverless backend (4 Lambdas + Supabase) instead of a central server. Each PC registers and reports liveness every 2 minutes even when nobody is signed in (`electron/main.ts:733` calls `runa_policy_handler.py:1101`, which updates `last_seen_at`). Approved actions are dispatched to the named PC, which polls every 20 s (`electron/main.ts:1233`). Rosters are bulk-imported per class by CSV (`src/app/attendance/rosterImport.ts`, `src/app/components/attendance/RosterImporter.tsx`).
- **Missing vs manuscript:** no central administrator server; no directory-based enrollment; staff accounts are created one at a time (`account:set`, `electron/main.ts:2705`); students are roster entries, not provisioned accounts.
- **Blocker for scale:** the AWS account allows 10 concurrent Lambda executions; the quota increase has not been requested (handoff; `docs/DEPLOYMENT_CHECKLIST.md:39-50`).

### 5.4 Website governance and enforcement: **PARTIALLY IMPLEMENTED**
- **What exists:** a shared blocklist in Supabase that only admins can change (`electron/main.ts:3603`). Adding a domain from the assistant or the URL check is a HIGH-risk action that needs approval. While a **student** is signed in, every 15 s (`electron/main.ts:1646`) the sidecar copies Chrome, Edge, Brave and Firefox history (`python-service/enforcement/chrome_history.py:139`). On a visit to a blocked domain Runa logs it and force-closes that browser (`electron/enforcement/studentRuntimeEnforcement.ts:124-153`). Tests: browser history probe, 7.
- **Limits:** enforcement happens **after the visit**, from history. It is not preventive: there is no DNS, proxy, hosts-file or browser-policy block. Private windows leave no history. Nothing is enforced when no student is signed in.
- **ML link:** the URL model runs only when a person types a URL into the "site check" box (`src/app/components/StudentDashboard.tsx:247`, `src/app/components/LabMonitoringPanel.tsx:461`). It is not applied to real browsing.

### 5.5 ClamAV scanning, signatures, quarantine, failure handling: **NOT IMPLEMENTED (ClamAV); EICAR quick-scan IMPLEMENTED BUT UNVERIFIED**
- **What exists:** while a student is signed in, the sidecar lists removable drives and reads up to 64 top-level files per drive (4 MB maximum each), looking only for the EICAR test string (`python-service/enforcement/usb_mount_scan.py:15-17`, `:49`). A hit, or any USB inserted during exam mode, raises a HIGH-risk `quarantine_usb` request. On approval the drive is ejected on that PC (`electron/main.ts:3831`, `:1456`).
- **Not implemented:** any ClamAV scan call. `clamd` is an optional import (`python-service/service.py:53-58`) that is **absent** from the pinned sidecar dependencies (`python-service/requirements-sidecar.txt`), so the packaged build always reports "engine: stub (no ClamAV)". No download-folder scanning, no file quarantine (only drive eject), no signature updates (freshclam), and no file hashes recorded (`_sha256_head` at `usb_mount_scan.py:42` is never called).
- **Latent defect:** the ClamAV health probe uses `clamd.ClamdUnixSocket()` (`python-service/service.py:318`), which cannot connect on Windows. It would report "unreachable" even with ClamAV installed.
- **Tests:** none for the USB scan or eject. The "USB timeline" suite only tests how audit rows are displayed.

### 5.6 Random Forest threat classifier: **VERIFIED WORKING (offline evaluation and inference); runtime integration PARTIAL**
- **What exists:** `ml/url/` trains a binary phishing-host classifier on PhiUSIIL (UCI id 967) with a domain-separated split, leakage screens and committed reports (`ml/url/reports/metrics.json`, `deploy_model_comparison.json`). The deployed compact model (15.6 MB) is served by `/analyze-url` (`python-service/service.py:366`). V7 confirms it loads and scores.
- **Important:** this is **phishing URL classification**. It is not malware-file or USB-event classification. The manuscript's file/USB threat model (Algorithms 2 and 4) does not exist.
- **Open item from the team's own README:** the baseline comparison, where Logistic Regression edged out an unregularised RF, must be re-run with the deployment hyperparameters before Chapter 4 (`ml/url/README.md`, "Model selection").
- **Separate artifact:** `runa_rfc_colab_pipeline_v2.py` (repo root) is a Colab version of a PhiUSIIL pipeline. The app does not use it. Chapter 4 should cite the `ml/url/` deployed-model figures, not Colab output.

### 5.7 Behavioural anomaly detection: **PARTIALLY IMPLEMENTED**
- **What exists:** an RF trained on a **synthetic reference dataset** (`ml/behavioral/simulate.py`, 4,000 sessions), with documented leakage fixes, per-archetype recall and calibration (`ml/behavioral/README.md`, `reports/`). Served by `/score-session` (`python-service/service.py:424`). Used for professor risk bands (`electron/main.ts:3383`) and the field-data export (`src/app/components/FieldDataExport.tsx`). Field evaluator with Wilson intervals: `ml/behavioral/evaluate_field.py` (16 tests pass).
- **Not implemented:** the model output does not feed the risk classifier and does not gate any autonomous action, which the manuscript's BDI algorithm claims. `confidenceForEscalation` is returned by the sidecar, but no caller uses it.
- **Data caveat:** no real labelled sessions yet. Feature skew: the live app counts only blocked or flagged domains for `distinct_domains`, while the simulator models all browsed domains (`src/app/agentic/sessionFeatures.ts:52`, `:104-110` vs `ml/behavioral/simulate.py:77`). V10 measured a small effect.

### 5.8 LLM integration, agentic reasoning, tool execution, task state: **PARTIALLY IMPLEMENTED**
- **Provider:** Groq, `llama-3.3-70b-versatile` by default, called only from the AI Lambda. The Groq key never reaches the PC. On provider failure the Lambda returns a labelled offline message (`runa_ai_task_handler.py:409-424`). Live call: prior claim only. Tests: `AiTaskAuthTests` (authorization only).
- **Goal interpretation:** a regex router decides first (`src/app/components/agentic/ProductivityAssistant.tsx:99`, `:485-700`): refusals, integrity guardrail, email/LMS escalation, reminders, folder creation. Everything else goes to the LLM.
- **Approved tool use:** the LLM may select one Runa_Folder vault tool per turn through native function calling (`:714`, `:722`). The selection goes through the same risk and HITL path (`:408-440`). Containment actions are never offered to the model.
- **Not implemented:** multi-step plans (one tool per turn), persistent task state beyond chat history and the approval queue, and model-derived confidence (hard-coded 0.85 at `:440` and `:651`).

### 5.9 RAG and academic grounding: **PARTIALLY IMPLEMENTED**
- **What exists:** server-side lexical retrieval (`runa_ai_task_handler.py:64-160`) over `runa_knowledge_chunks`, filtered by role, with the top-k chunks injected into the system prompt and `[KB:id]` citation instructions. V9 shows it retrieves the right policy section for policy questions.
- **Gaps:** the knowledge base is two team-written files (`knowledge/governance-overview.md`, `knowledge/lab-session-behavior.md`, about 876 words). It has no adopted PCU documents and no curated academic sources. There is no minimum relevance score, so unrelated chunks are injected for off-topic questions. Citations (`ragCitations`) are returned but neither shown to the user nor written to the audit log. The role used for chunk visibility is taken from the request body (`:249`). No tests cover retrieval.

### 5.10 Deterministic risk classification, confidence, HITL, override: **VERIFIED WORKING (rules and approval authorization); confidence escalation PARTIAL**
- **Evidence:** a fixed rule table where unknown types default to HIGH (V8). LOW actions run at once; MEDIUM and HIGH actions are queued (`electron/main.ts:3459-3493`). The approvals Lambda lets only an administrator token change a decision (`aws/lambda/runa_approvals_handler.py:301-366`; `ApprovalTests` pass). Self-approval is refused for non-admin requests (`electron/main.ts:3522`). Overrides: lock workstation, end session, wipe the Runa vault, eject USB (`electron/main.ts:1456-1558`). Approved types without a handler return `status: "simulated"` (`:1560`).
- **Separation from ML:** rule tiers do not depend on ML probabilities. However, the **confidence values are constants** (0.8 to 0.9) chosen by the caller, not model outputs, so confidence-based escalation never fires from a real model score.
- **Defect:** the desktop `agent:approve` handler does not check the signed-in role and trusts the approver ID sent by the renderer (`electron/main.ts:3510-3597`). The cloud refuses the decision, but the local action still executes on that PC and is logged locally with `actorRole: "admin"`. Impact is limited to the same PC.

### 5.11 Audit trail, access control, data minimization, privacy: **PARTIALLY IMPLEMENTED**
- **Verified:** per-PC local hash chain (`electron/auditChain.ts`, 14 tests); signed-token roles enforced in every Lambda; RLS on with anon access revoked (migrations test); audit-row ownership rules (`runa_audit_handler.py:309-323`); privacy notice accepted once per person; privacy export, erase (pseudonymize) and retention sweep (`:1072-1137`) with Lambda tests.
- **Gaps vs manuscript:** the **cloud** audit table has no hash chain, and erase (PATCH) and retention (DELETE) legitimately modify it. The local chain keeps only the latest 500 rows (`electron/main.ts:841`), and a row whose hash fields are removed makes the verifier re-anchor instead of failing (`electron/auditChain.ts:100-110`). Audit rows store full chat prompts (`ProductivityAssistant.tsx:506`), full URLs and file paths, contrary to the stated data-minimization rule. No administrator data-handling acknowledgement exists. Students can read their own audit rows, which is a reasonable data-subject feature but differs from "administrators only".

### 5.12 Admin monitoring, reporting, export, visualizations: **PARTIALLY IMPLEMENTED**
- **Exists:** live lab monitoring, command center, stations, approvals history, audit trail with integrity check, CSV exports (audit, attendance records, roster template, field data), JSON personal-data export, exam summary, USB timeline. Tests: field data 10, field export end-to-end 1, lab status 9, critical events 4, audit paging 5.
- **Thin:** one Recharts bar chart (`AdminCommandCenter.tsx:726`). No dedicated malware-detection summary or usage-analytics report, both of which the manuscript scope lists.

### 5.13 Database, persistence, cloud, offline: **VERIFIED WORKING (test level); live state UNKNOWN**
- **Evidence:** migrations apply to a real Postgres engine in tests (18); the bundle freshness check passes; the offline audit upload queue has 5 tests; offline attendance check-ins sync later.
- **Not verified in this audit:** live Supabase RLS state (the team's checklist still lists a manual `pg_tables` check), live Lambda health, the Supabase plan.
- **Offline limits:** sign-in, classes, rosters, station assignment and exam-mode changes need the cloud (README). The manuscript says core session functions continue offline.

### 5.14 Packaging, install, startup, Windows readiness: **IMPLEMENTED BUT UNVERIFIED (in labs)**
- **Evidence:** the portable exe exists and its checksum matches (V6); the build guard passes (V5); single-instance, tray, start-with-Windows and kiosk options exist in `electron/main.ts`.
- **Gaps:** unsigned exe (expect the SmartScreen "Run anyway" prompt), ClamAV not bundled, no installer, not yet run across 10 to 20 lab PCs. Lab prerequisites (unique hostnames, clipboard-history policy, private-browsing policy) are listed in `docs/FIELD_TEST_PROTOCOL.md` sections 0 and 5.

---

## 6. Implementation issues found

| # | Issue | Severity for the thesis | Location |
|---|---|---|---|
| I-1 | No ClamAV scanning anywhere; only an EICAR string check on removable drives | **High**: the title and Objective 3 promise malware scanning | `python-service/enforcement/usb_mount_scan.py`, `requirements-sidecar.txt` |
| I-2 | ClamAV health probe uses a Unix socket, unusable on Windows | Low now (ClamAV absent); High once ClamAV is added | `python-service/service.py:318` |
| I-3 | Confidence-based escalation uses hard-coded confidences, never model output | Medium: Objective 5 and Algorithm 4 claim score-driven escalation | `ProductivityAssistant.tsx:440,651`; `LabMonitoringPanel.tsx:384,521,1176,1256` |
| I-4 | Behavioural model not used in any escalation decision | Medium: Algorithm 1 claim | `electron/main.ts:3459` (no model input) |
| I-5 | `agent:approve` lacks a local role check and trusts the renderer's identity | Medium: a security test will expose it | `electron/main.ts:3510-3597` |
| I-6 | Audit rows include prompt text, URLs and file paths | Medium: contradicts the data-minimization statement | `ProductivityAssistant.tsx:506`; `studentRuntimeEnforcement.ts:143`; `StudentDashboard.tsx:287` |
| I-7 | Cloud audit not hash-chained; local chain is a 500-row window; hash-stripped rows re-anchor | Medium: contradicts "any alteration or deletion is detectable" | `electron/main.ts:841`; `electron/auditChain.ts:100-110`; `runa_audit_handler.py:355` |
| I-8 | RAG has no relevance floor and no academic sources; citations not shown or audited | Medium: Objective 4 | `runa_ai_task_handler.py:89-142`; `knowledge/` |
| I-9 | AI Lambda takes the role from the request body (affects knowledge-base visibility only) | Low | `runa_ai_task_handler.py:249` |
| I-10 | `distinct_domains` means different things in training and in the app | Low (measured small effect) | `sessionFeatures.ts:52`; `simulate.py:77` |
| I-11 | No unit tests for the risk classifier, the RAG retriever, the USB scan or the eject | Medium for Chapter 4 test evidence | `scripts/run_tests.mjs` |
| I-12 | Lambda concurrency limit of 10 for 10 to 20 PCs | **High** for field tests | AWS account settings |

---

## 7. Milestone status

| Milestone | Status |
|---|---|
| Proposal manuscript, Chapters 1-3 | Exists (`Manuscript-Proper.pdf`, proposal tense). Several claims no longer match the code (see the traceability report). |
| Core desktop prototype | Built, tested at unit/contract level, packaged |
| Cloud deployment | Deployed 2026-10-15 (prior claim, not re-verified) |
| ML offline evaluation | Done for both models with committed reports; one baseline re-run outstanding |
| ClamAV malware scanning | Not started |
| Field test protocol and guidebook | Written (`docs/FIELD_TEST_PROTOCOL.md`, `docs/LAB_TESTING_GUIDEBOOK.md`) |
| Field tests in PCU-D labs | **Not started.** No data. |
| SUS evaluation with ICTC | **Not started.** No instrument file in the repo. |
| ISO/IEC 25010 evaluation | **Not planned** in Chapter 3; cited only in the references |
| Chapter 4 manuscript | **Not started** |
