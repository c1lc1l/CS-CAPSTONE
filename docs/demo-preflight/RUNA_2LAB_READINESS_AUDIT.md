# RUNA two-laboratory pilot readiness audit

| Item | Value |
|---|---|
| Date | 2026-11-06 (+08:00) |
| Source | Branch `pilot/2lab-hardening` from `main` `0f348aa`, with uncommitted hardening changes (see [RUNA_HARDENING_IMPLEMENTATION_REPORT.md](RUNA_HARDENING_IMPLEMENTATION_REPORT.md)) |
| Supersedes | The four-lab audit of earlier today for the pilot decision. That file is kept unchanged. |
| Superseded by | **[RUNA_RELEASE_GATE_REPORT.md](RUNA_RELEASE_GATE_REPORT.md) for the release decision.** Where the two differ, the gate report applies. |

**Evidence tags**

| Tag | Meaning |
|---|---|
| [C] | Read in source |
| [T] | Automated test run today, cloud mocked |
| [D] | Repository document, not re-verified |
| [L] | Observed live. **None in this audit.** |
| [A] | Assumption, stated as such |

## 0. Recommendation

### **CONDITIONAL-GO** for a staged two-laboratory pilot

- Stage 1 (canary): 1–2 student PCs per lab.
- Stage 2: about 10 student PCs in total.
- **Stage 3 (about 20 in total) is NO-GO until Stage 2 evidence exists** (section 7).
- **The one-laboratory contingency is CONDITIONAL-GO under the same conditions.**

**Conditions (all required):**
1. **Build decision recorded.** A release candidate from this branch, built with the gate-report procedure and smoke-tested on one lab PC (Stage 0). The 2026-10-15 exe is a rollback for finishing a session, not a starting point: inspected directly, it lacks the Oct 27 approval protections as well as H1–H9. Every PC uses one build (SHA-256 checked).
2. **Both labs are among 08–12** [C `electron/main.ts:528`, `aws/lambda/runa_policy_handler.py:18`].
3. **Admin-created classes only.** The administrator creates one class per lab, with the professor's email and a schedule covering the session, and imports the rosters. Professors do not create classes; the H7 fix is not deployed.
4. **Kiosk and the full-screen sign-in gate are off** on every pilot PC (STATIONS).
5. **The administrator signs in before any student or professor.**
6. **Researcher-approved stop criteria are in place** (protocol section 6).

**Live capacity is UNKNOWN.**
- The AWS session for profile `Marika` has expired, so the Lambda quota, throttles and durations could not be read.
- The denied increase means the limit is presumably still about 10 [D], but this is **not verified**.

## 1. Build and repository state

| Item | State |
|---|---|
| HEAD | `0f348aa` (2026-11-03) on `main`. Working branch `pilot/2lab-hardening` (uncommitted). |
| Packaged exe | `release/PCU Lab Portal 1.0.0.exe`, built 2026-10-15 03:36, SHA-256 `32f705b425ea96ff…`. **Predates 8 source commits** (Oct 27 approval/privacy fixes) **and today's changes.** No Oct 31 RC exists. |
| Deployed Lambdas | Per `docs/status/RUNA_DEADLINE_SPRINT.md` [D], T-18 (approvals) and T-21 (audit privacy) are **"code closed, not deployed"**. H7 (today) is also undeployed. The live readiness check could not run (expired AWS login). |
| Tests | Baseline 38/38 suites. After changes **42/42 suites, 183 Lambda tests** [T]. All cloud mocked. |

## 2. The four reported problems: verified status

### A. Kiosk and full-screen sign-in gate

| Aspect | Finding |
|---|---|
| Three different things | (1) **Electron kiosk window**: `kiosk: settings.kioskMode`, set per PC from the cloud on each station sync (`applyRemoteStationSettings`, `main.ts:815`). (2) **RUNA sign-in gate**: `applyGate` (`main.ts:2241`) forces kiosk + always-on-top while nobody is signed in on PCs with "Full-screen sign-in gate". (3) **OS lockdown: none exists** (no Assigned Access, Shell Launcher, Task Manager or keyboard policy). |
| UI bypasses (not backend bypasses) | Alt+Tab, Win key, Win+D, Ctrl+Alt+Del, Task Manager kill, second monitor [C: no handlers]. **Fixed in the branch (H2):** title-bar minimise and X hiding the gate permanently. |
| Fail-open | After 3 min with no HTTP answer from the cloud (`electron/auth/sessionPolicy.ts:75`), the gate opens and the PC is usable unsigned. **Fixed (H2):** the `gate_fail_open` audit row was missing on the usual path. Note: a 429 counts as an answer, so throttling never opens the gate. |
| Backend authorization | **Not affected.** The gate is a UI convenience. Every cloud op still requires a signed token or the shared key's `system` role (`runa_policy_handler.py:146-181`). An unsigned person on a fail-open PC gets no student session, no attendance and no monitoring (`main.ts:1672` area: enforcement runs only for student sessions). |
| Independent disable | **Yes.** STATIONS has two separate checkboxes: "Kiosk (full-screen app)" and "Full-screen sign-in gate" (`AdminStationsPanel.tsx`). They apply at the PC's next sync (≤120 s + request time). |
| With both off | Sign-in, attendance check-in/out, monitoring, presence and admin views do not read `kioskMode` or `lockUntilSignIn` [C]. The only kiosk side effect is read-only launcher shortcuts for students. **Live verification is still needed [L]** (protocol Stage 1). |
| Local Settings checkbox | Did nothing but toasted success. **Fixed (H3):** now read-only. |
| Pilot decision | **Kiosk and gate OFF.** Never describe Electron full-screen as Windows-level security. |

**Regression tests designed** (automated where marked [T]; the rest go in the protocol for one test PC):

| Scenario | Coverage |
|---|---|
| Minimise / close while locked | [T] source checks |
| Restore after Win+D | [T] tick logic + [L] manual |
| Restart (session ends at launch) | [T] `integrity.test.mjs` |
| Network interruption → fail-open and its audit row | [T] logic + [L] manual |
| Invalid / expired session | [T] `sessionPolicy.test.mjs`, `cloudAuth.test.mjs` |

### B. Website URL blocking

| Aspect | Finding |
|---|---|
| Workflow | **ASSISTANT** "Block <domain> for the lab" (or MONITORING URL checker, only for non-benign model verdicts) → HIGH-risk approval → **APPROVALS → APPROVE** (cloud-confirmed decision) → `executeAction` writes the domain to the cloud blocklist → student PCs refresh it at most every 60 s, checked on 15 s passes → a history match closes that browser and writes `browser_policy_enforcement`. |
| Direct admin editing | **Remove only** (POLICY → chip ×, cloud-awaited). There is no direct add. |
| False-success persistence | **Confirmed in HEAD; fixed in the branch (H1).** The approval now reports `hard_failed` unless the cloud accepted the write. 10 regression cases [T]. |
| State model | **Requested** = `action_proposed` row + pending approval. **Approved** = cloud-confirmed decision (`approvalDecision.ts`). **Persisted** = H1 success message ("saved to the cloud"), visible in POLICY (fresh cloud read). **Applied** per endpoint: **no acknowledgement exists**; the only evidence is a `browser_policy_enforcement` row from that PC. A `blocklist_synced` per-PC audit row is a proposed next step (not implemented). |
| Preventive? | **No.** Reactive detection from browser history, then browser termination. Private windows are not seen. Opera, Vivaldi and others are not covered. |
| Scope | **Global.** One table, no lab column (`001_baseline.sql:35-39`). A test block reaches both labs. |
| Attribution | **Fixed (H6):** history before sign-in no longer counts, and repeat visits are caught. |
| Simpler UI (recommendation) | Add a POLICY "Propose block" field that queues the same HIGH-risk approval (no new backend, keeps HITL). Not implemented, to keep pre-pilot scope small. |

### C. Station assignment and synchronization

| Aspect | Finding |
|---|---|
| Identity | Hostname is the primary key (`007_stations.sql:5`). MachineGuid is only a change flag (`009`). Clones with the same hostname merge into one station; that is undetectable if the GUID was cloned too. |
| Why release is sometimes needed | A **genuine database invariant**: one *assigned* row per (lab, label) (`uq_stations_assigned_label`, `007_stations.sql:15-18`) [T PGlite]. Release is needed only when **another** PC holds the target label. Moving the same PC needs none. A two-PC label swap = release A, assign B, assign A. |
| Atomic reassign | Assigning the same PC to a new label is one upsert (atomic). A swap is not atomic; that needs a server op, recommended later. |
| False online | **The server still writes `last_seen_at` on assign** (`runa_policy_handler.py:1143-1157`). **Fixed client-side (H4)**: STATIONS shows *pending sync* until the PC checks in after the assignment, and the grid does not count it as on. Works with the deployed Lambda. |
| Release confirmation | **Fixed (H4).** |
| Statuses | Assignment (ASSIGNED/UNASSIGNED) and connectivity (online / offline / **pending sync**) are now separate. |
| Intervals (configured, not measured) | PC heartbeat `STATION_SYNC_MS` 120 s, random first offset, plus 1.5 s after launch (`main.ts:1251, 4066-4067`). Offline after 5 min. Panel refresh: STATIONS 30 s, MONITORING 15 s, COMMAND 30 s. The admin's own panel reloads immediately after a change. |
| Expected delays | Admin change → PC applies: ≤120 s + request (≤15 s timeout; 429 retries ≤~4.5 s). PC dark → shown offline: 3–5 min after its last heartbeat + panel refresh. |

### D. Slow startup

| Stage | Blocking? | Source |
|---|---|---|
| Portable exe self-extraction (~192 MB packed; unpacked tree on the build PC ~705 MB) | Blocks everything; before Electron starts | `package.json` `--win portable`; guidebook "can take up to a minute" [D] |
| `whenReady`: audit-chain upgrade, leftover-session end, IPC registration, vault folder, sidecar port probe | Synchronous, local, small (stores capped at 500 rows) | `main.ts:4046`ff |
| Sidecar spawn | **Asynchronous**; the UI does not wait | `startPythonService` |
| Sidecar import of Flask + scikit-learn and two joblib models **before** it listens | Blocks only the sidecar. `/health` cannot answer before the models load, so the service cannot report healthy early. **Fixed (H5):** the badge no longer says OK if a model failed to load. | `python-service/service.py:99-135, 651` |
| Window + renderer | Shown as soon as created (no `show:false`) | `createMainWindow` |
| Station sync at +1.5 s | Students cannot sign in until the PC is "managed" | `main.ts:2132` |

- **Instrumentation added (H8):** `startup-timings.log` in userData, with stage times relative to process start.
- **Comparison:** portable vs installed (NSIS or a copied `win-unpacked` folder). An installed or unpacked build avoids extraction on every launch; that is likely the largest single saving on HDD/low-spec PCs [A]. **Not measured; do not report as a result.**
- **Lazy loading:** load the models on the first `/analyze-url` call instead of at import. That would shorten sidecar readiness, but URL checks would then be slower the first time. Not implemented.
- **Antivirus:** never disabled. If ICTC agrees, an exclusion for the install folder is an institutional decision.

## 3. AWS request and concurrency analysis

All numbers are **computed from source** [C]. Durations are **assumptions** [A]: 0.15 s for a warm single-query call, 0.4 s if cold or the database is far. The real quota, durations and throttles are **UNKNOWN**.

### 3.1 Request handling

| Behaviour | Detail | Source |
|---|---|---|
| Timeout | 15 s per attempt | `main.ts:526` |
| 429 handling | 3 retries (0.5/1/2 s + ≤0.4 s jitter), then `server_busy` | `cloudAuth.ts:36-46` |
| Errors not retried | 5xx, timeouts and network errors | |
| Read fallbacks | Reads fall back to local caches (approvals, blocklist, exam, classes, attendance) | |
| Offline queues | Attendance and audit writes go to offline queues | |
| AI assistant (sidecar → AI Lambda) | No retry; a 429 becomes a local fallback answer ("ok"), so AI throttling is **invisible** to users and to the health widget | |

### 3.2 Periodic traffic

| Source | Op(s) | Interval | Jitter / guard | Runs for |
|---|---|---|---|---|
| Station heartbeat | policy `station_get` | 120 s (+1.5 s at launch) | random first offset; no in-flight guard | every PC, signed in or not |
| Dispatch poll | approvals `list`(100) | 20 s | random first offset; single-flight | signed-in students |
| Exam state | policy `get_exam_mode` | 15 s | **none; not jittered** | signed-in students |
| Blocklist | policy `list_blocked_domains` | ≤ every ~75 s (60 s cache on 15 s passes) | single-flight | signed-in students |
| Student side panel | approvals `list` + audit `list` | 30 s while visible | page-hidden guard | students, window visible |
| Heartbeat | audit `insert` + `attendance_touch` | 5 min visible / 10 min hidden | – | students |
| Professor LiveClass | `roster_list` + `attendance_list` + overrides (15 s); `audit_for_users` 1–8 pages (15 s); exam 15 s | 15 s | page-hidden guard | professor |
| Admin MONITORING | about 7–9 calls in parallel | 15 s | page-hidden guard | admin |
| Admin COMMAND | 6 in parallel (30 s) + audit 15 s + health 30 s | 15–30 s | page-hidden guard | admin |
| Offline flushes | attendance / audit replay | 120 s | audit single-flight | any PC with a queue |

### 3.3 Event-triggered traffic

- **Sign-in burst:** about 10 calls per student within ~10 s. `auth_class_code` alone is about 6 sequential database reads.
- **Each audit event:** one immediate insert, no batching.
- **Approval decision:** 3 calls.
- **Assistant question:** holds a slot for 2–18 s.

### 3.4 Calls per minute

| Client | Visible | Minimised |
|---|---|---|
| Student PC | ≈12.7 | ≈8.5 |
| Idle PC | ≈0.5 | ≈0.5 |
| Professor LiveClass | ≈24–28 | ≈0.6 |
| Admin MONITORING | ≈38 (≈26 without an active class) | ≈0.6 |
| Admin STATIONS | ≈2.7 | ≈0.6 |

### 3.5 Fleet estimate

Assumes N student PCs + 2 professors on LiveClass + 1 admin on MONITORING.

| Active student PCs | Calls/min (students visible) | req/s | Avg concurrency @0.15 s / 0.4 s | Calls/min (students minimised) |
|---|---|---|---|---|
| 2 | ≈113 | 1.9 | 0.3 / 0.8 | ≈104 |
| 4 | ≈138 | 2.3 | 0.3 / 0.9 | ≈121 |
| 10 | ≈214 | 3.6 | 0.5 / 1.4 | ≈172 |
| 20 | ≈341 | 5.7 | 0.9 / 2.3 | ≈257 |
| 40 | ≈595 | 9.9 | 1.5 / 4.0 | ≈427 |

**Average concurrency is not the risk; peaks are.** Twenty PCs do **not** mean 20 simultaneous executions; at these rates the average stays at 1–4. Throttling comes from aligned bursts:
1. Several students signing in within the same few seconds (about 10 calls each).
2. The admin's MONITORING tab (about 7–9 parallel calls every 15 s) and COMMAND tab (6 parallel).
3. Assistant questions (seconds-long slot holds).
4. A lab powering on together (about 2 calls per PC).

With a quota of 10: one admin burst + 2–3 students signing in + 2 assistant questions can reach 10.

**Feasibility of mitigations:**

| Mitigation | Status | Decision |
|---|---|---|
| Initial jitter | Exists for station and dispatch; missing for exam | Recommend for the next build; not changed pre-pilot |
| Single-flight | Exists for dispatch, enforcement, audit flush, approval decisions; missing for exam, renderer polls, attendance flush | Recommend |
| Backoff with jitter | Exists for 429 only | Adequate |
| Background traffic reduction | Admin parks on STATIONS or minimises; students minimise RUNA | **Operational, for the pilot** |
| Caching non-sensitive reads | Exists (blocklist 60 s, auth config 5 min); `audit:list` always fetches ≥250 rows | Recommend later |
| Batching noncritical audit events | Not present | Later; must keep the hash chain intact |
| Cloud-failure reporting | **Improved (H1, H9).** AI throttling remains invisible | Disclose |

None of these mitigations weakens authentication, authorization, audit integrity or approvals.

## 4. Role workflow readiness (from code; [L] pending)

### Administrator (one, both labs)

- **Can:**
  - sign in (email + passphrase, 10 h token);
  - use MONITORING per-lab tabs; see STATIONS with heartbeat; see every approval and the unfiltered audit trail;
  - use CLASSES, ACCESS, and COMMAND (all labs).
- **Caveats:**
  - MONITORING's latest-warning and USB timeline take the newest 200 audit rows **across labs**, then filter in the client. A busy lab can push the other lab's latest warning out of view.
  - The admin dashboard is itself the largest burst source.

### Professor (one per lab)

- **Sign-in:** the faculty code works at any time and any PC; it is not lab-bound.
- **Server-side scope by email:**
  - roster, attendance, overrides, calendar, codes and exam report are limited to **their own classes** [C; Lambda tests listed in the role trace];
  - check-ins appear within about 15 s (LiveClass poll).
- **Two professors at once:** no shared state between two labs. Exam mode is one row **per lab**. Codes are per issuer.
- **Confirmed gaps:**
  - (1) **Cross-lab class creation.** Fixed in the branch (H7) but **not deployed**; mitigated operationally (admin-created classes only).
  - (2) `class_list` shows other classes' metadata (codes blanked).
  - (3) `roster_replace` can add arbitrary students to widen audit visibility.
  - Disclose (2) and (3).

### Student

- **Sign-in:** class code + student number or school email.
- **Identity is self-asserted.** The only check is a roster match. An unlisted school email is admitted as a **walk-in**.
- **Lab and time binding:** `wrong_lab`; `class_not_in_session` (opens 15 min early). Refused on an unassigned PC.
- **Attendance:**
  - check-in right after sign-in;
  - check-out on sign-out, expiry, 30-min idle, quit (best-effort) or admin force;
  - offline queue with replay;
  - stale rows closed after 20 min without a heartbeat.
- **Academic assistance:** the assistant needs the sidecar, the AI Lambda and the Groq key. Without the sidecar, only canned answers.
- **Not independent identity verification. Do not claim it.**

## 5. Shared-network authentication risk

**Mechanism** (`runa_policy_handler.py:25-28, 654-676, 706, 770`):
- Failures are counted per **public source IP** (40 per 10 min), per identity (8) and per admin email (5).
- Recorded failures: badly formed or unknown codes, `not_on_roster`, wrong admin credentials.
- **Not recorded:** `wrong_lab`, `class_not_in_session`.
- The check runs **before** the credential check. Once an IP reaches 40, **every** sign-in from it is refused (students, faculty and admin) until the failures age out (10 min). A success clears nothing.

**Whether the two labs and the admin share one public IP is UNKNOWN.** Measure it in Stage 0: one PC per lab opens `https://checkip.amazonaws.com` in a browser (read-only).

**Test design:**
- **Safe (pilot day):**
  1. Make 9 failed attempts with one dedicated test identity from Lab A. That trips the identity bucket (8) but stays far below the IP bucket.
  2. Confirm a valid sign-in in Lab B still succeeds.
  3. Expected: the test identity is refused with `too_many_attempts`; others are unaffected.
- **Full cross-lab test (off-hours, researcher approval):**
  1. From Lab A, make 40 failures with varied test identities.
  2. Within 10 min, attempt a valid student sign-in in Lab B and an admin sign-in.
  3. If the labs share an IP, both are refused (confirms the risk); otherwise both succeed.
  4. Recovery: wait 10 min. **Do not clear `auth_failures`** without approval.

**Mitigations that keep brute-force protection (proposals, need approval + deploy):**
1. Drop the IP bucket from **admin** sign-in. The per-admin-email bucket (5) already bounds guessing, because a wrong email can never succeed.
2. Raise `FAIL_LIMIT_IP` to reflect a NAT'd campus (for example 40 × labs in use), keeping identity 8 and admin 5.
3. Count the IP bucket only for malformed or unknown codes, not `not_on_roster` (a roster typo).
4. Pilot-day operations: the admin signs in first; codes written clearly; rosters pre-checked; pause sign-ins at the first `too_many_attempts`.

## 6. Unresolved dependencies

| Dependency | Owner | Blocks |
|---|---|---|
| AWS re-login; read quota (`L-B99A9384`), `ConcurrentExecutions`, CloudWatch `Throttles`, `Duration`, `ConcurrentExecutions` per function | Account owner | Stage 3 |
| Decide the build: Oct 15 exe vs RC from this branch (commit + build + smoke test) | Team + adviser | Stage 0 |
| Deploy approval for H7 / T-21 / T-18 | Team | Professor isolation claim |
| Shared public IP per lab | Stage 0 measurement | Throttle risk statement |
| ICTC permission; lab numbers within 08–12 | Team | Everything |
| Adviser approval of the reduced scope | Adviser | Reporting |

## 7. Answers to the final questions

1. **One administrator over two labs?** Supported in code: per-lab MONITORING, global STATIONS, APPROVALS and AUDIT. Not yet observed live. The admin's own dashboard is the largest burst source, so the admin should not leave MONITORING open continuously.
2. **Two professors independently?** Yes for reading and editing their own class records (server-side ownership checks, tested). **But** until H7 is deployed, a professor could create a class in the other lab. Mitigation: admin-created classes only.
3. **Concurrent students across both labs without confirmed infrastructure failure?** No failure is confirmed, and none is excluded; **live capacity is unknown**. The computed average load at 10–20 PCs is low (1–2.5 concurrent). Bursts are the risk. Evidence comes only from Stages 1–3.
4. **Smallest reliable tested endpoint count?** **Not yet established on lab PCs by this audit** (the Oct 15 click-through [D] is an unverified team note about an older build). Stage 1 (1–2 per lab) establishes it.
5. **Defects that must be fixed before the live test:**
   - B-1 to B-4 are fixed in source and pass on the development PC; see the gate report. B-2 still needs the packaged smoke test.
   - Must be **mitigated** whatever the build: blocklist false success (verify POLICY after approval), cross-lab class creation (admin-created classes), IP-shared throttling (operational).
   - Must **not** be enabled: kiosk and gate.
6. **Features to disable for the pilot:**
   - kiosk; full-screen gate;
   - professor class creation (by instruction);
   - live URL-blocking approvals except one supervised test with `example.org` on one test PC;
   - heavy assistant use (one supervised assistant task per student, staggered).
7. **Evidence before 20 active PCs:**
   - Stage 2 completed with 0 sustained throttles (CloudWatch read by the owner);
   - every `server_busy` recovered;
   - attendance matches the manual roster;
   - admin visibility kept for both labs;
   - the quota value known.
8. **One lab as a defensible controlled evaluation?** Yes, as a **functional** evaluation of all three roles at a small endpoint count, with the same conditions. It does not evaluate multi-lab separation.
9. **Requirements outside this pilot's evidence:** see [RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md](RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md). In short:
   - 80-endpoint capacity; four-lab operation;
   - USB malware scanning (no ClamAV);
   - OS lockdown; preventive URL blocking; private browsing;
   - identity verification;
   - long-term reliability.
10. **Limitations to disclose:**
    - self-asserted identity;
    - reactive, history-based blocking with a global list;
    - no OS lockdown; gate fail-open;
    - unknown Lambda quota, and AI throttling hidden by fallback;
    - per-IP throttle on a shared NAT;
    - undeployed server fixes;
    - exe/source drift;
    - mocked-cloud tests;
    - attendance forgeable with the extracted shared key;
    - small, non-random sample.
