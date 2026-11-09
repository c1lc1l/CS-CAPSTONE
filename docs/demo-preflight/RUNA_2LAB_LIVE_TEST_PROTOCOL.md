# RUNA live evaluation runbook: two-laboratory protocol with one-laboratory fallback

**Status: proposed. Needs adviser approval.** The adviser's original requirement is four laboratories with about 20 PCs each. This protocol is a **proposed adjustment** and does not replace that requirement in the project documents or the manuscript. Technical basis: [RUNA_2LAB_READINESS_AUDIT.md](RUNA_2LAB_READINESS_AUDIT.md).

**Applies to build 1.0.1-rc.5**, which runs on the same cloud as rc.2. That build requires the cloud changes in [RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md). Until they are deployed and verified, no stage below may start: older Lambdas do not bind attendance, and an older exe cannot sign students in after they are deployed. The exe and the cloud move together.

**Ground rules**
- Every outcome in this document is an expectation from the code until it is observed.
- Record what actually happens.
- Thresholds marked **(proposed)** are for researcher approval. They are not validated.

## 1. Staffing

| Role | Count | Duties |
|---|---|---|
| Administrator | **1 in total** | Signs in first; owns STATIONS, CLASSES, APPROVALS and the go/stop calls; observes both labs from one admin PC (not a student PC) |
| Professor | **1 per lab** | Signs in with the faculty code; shows the **student code**; watches check-ins in their class; records the manual roster |
| Students | Per stage counts | Sign in, use the assistant once, sign out |
| Recorder (recommended, 1 per lab) | 1 per lab | Fills the sheets in section 8 with timestamps; holds the stopwatch |
| Account owner (remote is fine) | 1 | AWS read-only checks before and after each stage (quota, Throttles, ConcurrentExecutions, Duration, Errors) |

## 2. Fixed pilot configuration

| Setting | Value |
|---|---|
| Labs | Two of **08–12** (one in the contingency) |
| Build | `PCU Lab Portal Setup 1.0.1-rc.5.exe` on every PC, SHA-256 recorded per [RUNA_RELEASE_GATE_REPORT.md](RUNA_RELEASE_GATE_REPORT.md). It installs per user with no administrator rights. Earlier builds are rollback only, and only together with the earlier Lambdas |
| STATIONS per pilot PC | Assigned; **Kiosk off**; **Full-screen sign-in gate off**; "Start at Windows sign-in" optional (off recommended; launch manually) |
| Classes | **Created by the administrator**, one per lab, professor email set, schedule covering the session + 30 min, roster imported. The server now refuses a professor's class in another lab, but keeping creation with the administrator keeps the two labs simple to reconcile |
| Blocklist | No changes except the single supervised test in section 5.5 |
| Assistant | One supervised task per student, in staggered order |
| Admin dashboard | Any tab. Polls now share requests and back off when the cloud is busy; minimising still stops them, so do that if `server_busy` appears |
| Students after sign-in | Minimise RUNA unless the task needs it. A second launch brings the window back and changes nothing else |

## 3. Stages

### Stage 0: Preflight (day before or ≥2 h before)

| # | Check | Pass |
|---|---|---|
| 0.1 | Lab numbers | Both are within 08–12 |
| 0.2 | Installer hash on every candidate PC: `Get-FileHash ".\PCU Lab Portal Setup 1.0.1-rc.5.exe" -Algorithm SHA256`. Install: run it, or `/S` for a silent install. No administrator prompt should appear; if one does, stop and tell ICTC | Matches the chosen build; mismatching PCs excluded |
| 0.3 | Full smoke test on one lab PC (release-gate report, section 8, step 4) | All checks pass, including double-clicks while signed in |
| 0.4 | Machine identity: `hostname` on every candidate PC | All unique; duplicates excluded |
| 0.5 | Public IP: one PC per lab opens `https://checkip.amazonaws.com` | Record both. Sharing an address no longer lets one lab lock out the other, but the whole address still has one overall ceiling (150 wrong codes in 10 min) |
| 0.6 | Cloud: owner runs `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile Marika --region ap-southeast-1` and `aws lambda get-account-settings …` | Record the quota. If unavailable, record **UNKNOWN** and cap at Stage 2. |
| 0.7 | Admin: SETUP | No red banner; migration 12 present |
| 0.8 | Admin: CLASSES | One class per lab; correct professor email, lab and schedule; roster imported; student code noted |
| 0.9 | Admin: STATIONS | Pilot PCs assigned; kiosk/gate off; each shows **online**, not *pending sync* (wait ≥3 min after changes); no identity warning; **blocklist received** on each after a student has signed in there |
| 0.10 | Sheets printed (section 8); clocks synced to one phone | Done |

### Stage 1: Canary (1–2 student PCs per lab)

1. Admin signs in on the admin PC (the 10 h token survives the session).
2. Each professor signs in with the faculty code on their own PC and opens the class (LiveClass).
3. Canary students launch RUNA. Record t0..t6 (section 7.4).
4. Students sign in. Expected: dashboard shows "COMLAB xx · PC-yy Assigned by IT".
5. The professor sees the check-in. Record the delay from the student's click to its appearance (expected ≤ ~15 s + request time).
6. The admin sees each student under the right lab in MONITORING and the PC in STATIONS.
7. Each student runs one assistant task (section 5.4) and signs out. The professor sees time-out; the admin sees the attendance row.
8. **Pass to Stage 2:** every canary completes 3–7 with no `server_busy`, no wrong lab or PC, and attendance matching the manual record.

### Stage 2: Small pilot (about 10 student PCs in total, about 5 per lab)

1. Launch the PCs **one every ~15 s** per lab; never all at once.
2. Sign students in **in groups of 3–5, ~30 s apart**, one lab at a time. Write down the exact order and times.
3. Repeat Stage 1 steps 5–7 for each group.
4. Hold 10 minutes with all signed in. Admin checks MONITORING for each lab once. Owner reads CloudWatch.
5. **Pass to Stage 3 (proposed):**
   - 0 unrecovered `server_busy`;
   - 0 `too_many_attempts` for valid users;
   - attendance matches the manual roster 100%;
   - both labs visible to the admin;
   - CloudWatch Throttles = 0 or isolated without user impact;
   - quota known.

### Stage 3: Target pilot (up to about 20 student PCs in total)

- Same procedure, adding groups of 5 alternately per lab.
- After each group: Throttles, `server_busy` count, check-in delay.
- Hold 15 minutes at the final count.
- Run the URL-blocking test (5.5) **once**, only if Stage 3 is stable.

### Stage 4: Contingency (one laboratory)

- Use when the two-lab workflow cannot be kept safely, or only one lab is available.
- 1 admin, 1 professor, students.
- Canary 1–2 PCs → 5 → up to 10 (the brief suggests starting at 5–10). Increase only while the Stage 2 pass criteria hold.
- Same measurements.
- Report as a **single-laboratory functional evaluation**.

## 4. Stop conditions (proposed, for researcher approval)

| Category | Stop and hold at the current count if… | Stop the session if… |
|---|---|---|
| Authentication | Any valid user gets `server_busy` or `server_error` twice in a row, or 2+ failures in one group | `too_many_attempts` for several valid users in one lab (wait 10 min; the other lab carries on) |
| Throttling | Throttles > 0 in 2 consecutive minutes (owner), or any user-visible `server_busy` | Sustained throttling for 5 min |
| Attendance | Any check-in missing after 60 s, or recorded in the wrong class or lab | Two or more incorrect records |
| Admin visibility | A lab's MONITORING stops updating for 2 min | Admin cannot see a lab for 5 min |
| Security | A browser is closed for a student who did not visit the domain, or closes repeatedly; a student's session ends by itself; a student sees another's data; an approval executes without a decision | Any of these → stop, preserve logs, report |
| Station state | A PC shows the wrong lab or label | Two or more |

A hold is a valid result. Report the highest stable count, not the attempted count.

## 5. Workflows

### 5.1 Administrator
1. Admin tab → email + passphrase. Sign in before students start.
2. SETUP → CLASSES → STATIONS (online / pending sync / offline, and whether each PC has received the blocklist).
3. MONITORING → Lab A tab → Lab B tab.
4. APPROVALS.
5. AUDIT → **VERIFY INTEGRITY** at the end (screenshot).

### 5.2 Professor
1. Faculty code (from the admin, privately).
2. Class → LiveClass. Show the **student code** on the projector or board.
3. Watch check-ins and statuses (present/late).
4. At the end: Records → confirm time-outs.
5. Do not create classes or change the lab during the session.

### 5.3 Student
1. Launch RUNA.
2. Student code + student number (or school email).
3. Accept the privacy notice the first time.
4. Confirm the lab and PC shown.
5. Do the task in 5.4. To get back to RUNA, use the taskbar icon; do not launch it again.
6. Sign out.

### 5.4 Academic assistance task (one per student)
1. Open the assistant.
2. Ask one prepared question from the knowledge base (the same wording for everyone, for comparability).
3. Record the response time and whether the answer used knowledge-base context.

A local "offline" answer counts as a **fallback, not success**. "The Runa server is busy" is cloud throttling and is recorded separately from an AI provider failure.

### 5.5 Supervised URL-blocking test (one test PC, once)

| Step | Action | Expected | Capture |
|---|---|---|---|
| 1 | Test PC: Chrome Ctrl+H. Confirm `example.org` has not been visited in this session. | – | – |
| 2 | Admin: POLICY → Blocklist → type `example.org` → **Propose block** | Listed below the form as **Awaiting approval**; nothing is blocked yet | Screenshot |
| 3 | Admin: APPROVALS → APPROVE | "Blocklist saved to the cloud…" | Screenshot |
| 4 | Admin: POLICY | `example.org` listed (cloud read), and the proposal reads **Saved to the cloud; received by n of m assigned PCs**. If it says it is not on the blocklist, the write failed: stop the test | Screenshot |
| 5 | Wait until the test PC shows **blocklist received** in STATIONS (up to 2 min after a student signs in there). The signed-in student visits `example.org` (normal window) | Within about 15–60 s: Chrome closes; tray "RUNA policy enforcement" | Video; times |
| 6 | Admin: AUDIT | `browser_policy_enforcement` for that PC | Screenshot |
| 7 | **Rollback:** POLICY → `example.org` × | "removed from the blocklist." If it says the domain was not listed, nothing was removed: check the list. Other PCs stop within about 75 s | Screenshot |

Label it **reactive blocked-domain enforcement**. The list is global, so step 7 is mandatory.

## 6. Recovery

| Situation | Action |
|---|---|
| `server_busy` | Pause sign-ins 2 min; halve the group size; admin minimises the dashboard; stop assistant use. Background reads on each PC pause by themselves for 15–120 s |
| `too_many_attempts` | Stop sign-ins in that lab for 10 min; check the code on the board and the roster. The other lab and the administrator are not affected unless the whole address reached its ceiling. Do not clear `auth_failures` without approval |
| `server_error` at sign-in | The cloud or database failed, and the student's details were not rejected or counted. Retry once; if it repeats, hold and have the owner read CloudWatch |
| "This PC does not match the machine assigned" (`station_conflict`) | Two machines share a hostname, or the hardware changed. Do not use that PC. If the hardware really changed: STATIONS → Release → wait for it to check in → assign again |
| "not been assigned to a lab" (`unassigned_pc`) | STATIONS: assign the PC; wait for *online*. A student's sign-in is checked against STATIONS by the cloud, so this cannot be worked around at the PC |
| PC shows *pending sync* > 3 min | Check the PC is on and RUNA is running; check its network |
| Wrong lab or label | Admin retypes the correct label → Update. If the label is held by another PC: Release (confirm) that one first. |
| Gate or full-screen stuck (should not happen; both off) | STATIONS untick + wait ≤2.5 min; or sign in; or Task Manager → end PCU Lab Portal |
| Badge "degraded" or "offline" > 2 min | Close and relaunch RUNA on that PC (signs the user out; they sign in again) |
| Student appears signed in but is not in MONITORING | Sign out, sign in again, note it on the sheet, and mark that attendance row for review. Heartbeats do not reopen a session the 20-minute stale sweep closed, so a PC offline that long needs a fresh sign-in |
| Blocklist test stuck | POLICY → ×; clear the test PC's history entry; sign out and in |

### 6.1 Rollback in the middle of a pilot

1. Stop new sign-ins. Students sign out, so attendance closes.
2. Owner restores the Lambdas from the rollback copies (approval package, section 6).
3. Uninstall rc.5 from the PCs and restore the earlier build. Rolling back only one side leaves students unable to sign in.
4. Note the time and reason. Never mix builds in one stage.

## 7. Measurements

### 7.1 Participation and roles
- labs
- administrators
- professors
- students present
- PCs available
- RUNA clients launched
- students authenticated

### 7.2 Attendance
- sign-in success and failure, with exact messages
- check-out success and failure
- attendance records generated
- match against the manual roster
- **check-in → professor-view delay** (stopwatch, per student)

### 7.3 Multi-laboratory monitoring
- endpoints registered
- endpoints online after the assignment confirmed (not *pending sync*)
- offline or missing endpoints
- wrong assignments
- change → PC applied delay (STATIONS update time vs the student view)
- missing or incorrect lab association

### 7.4 Performance (per sampled PC)

| Stage | How observed |
|---|---|
| t0 | Double-click (stopwatch clock time) |
| t1 | Window visible |
| t2 | Sign-in screen usable |
| t3 | Badge "Security service OK" |
| t4 | No "Cannot reach the Runa server" |
| t5 | STATIONS shows the PC online |
| t6 | Dashboard after sign-in |

- `startup-timings.log` now also has `signin_interactive`, the moment the sign-in screen first asks the server what it offers, and the sidecar's build id on `sidecar_ready`.
- **RC builds** also write `startup-timings.log` (stages relative to process start; no personal data; times in UTC) in RUNA's user-data folder. Expected: `%APPDATA%\pcu-lab-portal` (the packaged manifest has no product name); confirm in the smoke test. Copy the log after the session. Extraction time = first log line's clock time − t0.
- **Cold:** first launch after a Windows restart. **Warm:** relaunch after 30 s.
- Three runs per sampled PC if time allows.
- For each sampled PC note Windows version, RAM, CPU, disk (Task Manager), wired or Wi-Fi.
- Authentication time: click → dashboard.
- Dashboard refresh delay: event → visible.
- CPU and RAM of "PCU Lab Portal" + "service" processes (Task Manager) on two low-spec PCs, at idle and during the assistant task.
- **Reporting:** median and 95th percentile only where n ≥ 20 observations per measure; otherwise list individual values with n.

### 7.5 Cloud reliability (owner reads CloudWatch per stage window; app counts from the sheets)

| Metric | Source | Attribution |
|---|---|---|
| ConcurrentExecutions (max), Throttles, Errors, Duration (p50/p95) | CloudWatch per function | Lambda |
| `server_busy` messages | Sheets | Lambda throttling after retries (reads retry once, writes three times) |
| `cloud_unreachable` / timeouts | Sheets | Network or Lambda timeout |
| `server_error` messages | Sheets, then CloudWatch logs | A handler failed; the detail is in the log only |
| Assistant answers "server is busy" | Sheets | Lambda capacity |
| Assistant fallback answers | Sheets | AI Lambda or Groq |
| Recovered after retry | Sheets | Application |

### 7.6 Usability

Use only the research instruments approved in Chapter III (the SUS planned in sprint task T-09, if approved). Observation notes per role:
- tasks completed;
- errors;
- help requests;
- comments.

**Do not compute or report a SUS score that was not collected.**

### 7.7 Privacy procedures

- Real student data is used only with the consent notice shown in the app and the researcher's approved data-handling arrangement.
- Recording sheets use initials, not full names or student numbers. Keep them with the researcher, not at the PC.
- Attendance is **entered identity plus roster matching**. It records that someone with the class code signed in as that student on that assigned PC. It does not verify who the person is, so always reconcile against the manual roster (8.4) and never report RUNA attendance as verified identity.
- Lab PCs share one Windows account, and RUNA's local store is plain JSON. Do not sign in as administrator on a student PC.
- After the pilot: export what the analysis needs, then follow the approved retention period. PCs keep local rows until RUNA is uninstalled and its data folder (`%APPDATA%\pcu-lab-portal`) is removed; uninstalling alone keeps that folder so no student's files are lost by accident.

## 8. Recording templates

### 8.1 Session header

| Date | Stage | Labs | Build SHA-256 (first 12) | Quota (or UNKNOWN) | Public IP Lab A / B | Admin | Professors | Recorders |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

### 8.2 Per PC

| Lab | PC label | Hostname | Hash ok | Launch t0 | t1 | t3 | t5 | Sign-in time / result | Lab/PC shown correct | Check-in seen by professor (s) | Assistant (s / fallback?) | Sign-out ok | Errors (exact) | Recorder |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | | |

### 8.3 Sign-in sequence log

| Time | Lab | Group # | Student code used | Identity type (no., email) | Result / message | Retry? |
|---|---|---|---|---|---|---|
| | | | | | | |

### 8.4 Attendance reconciliation (per class)

| Student (initials) | Manually present | RUNA status | Time in | Time out | Match? |
|---|---|---|---|---|---|
| | | | | | |

### 8.5 Stage summary

| Stage | Target PCs | Highest stable PCs | `server_busy` | Throttles (CloudWatch) | Failed sign-ins | Attendance mismatches | Stop triggered? | Notes |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |
