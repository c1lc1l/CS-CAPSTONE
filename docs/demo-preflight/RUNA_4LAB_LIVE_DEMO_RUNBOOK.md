# RUNA four-laboratory live demo runbook

> **Superseded for the pilot** by [RUNA_2LAB_LIVE_TEST_PROTOCOL.md](RUNA_2LAB_LIVE_TEST_PROTOCOL.md) and [RUNA_RELEASE_GATE_REPORT.md](RUNA_RELEASE_GATE_REPORT.md). This runbook describes the Oct 15 exe. On a build from `pilot/2lab-hardening` the title-bar minimise no longer hides the gate, and the approve toast reads "Blocklist saved to the cloud…".

This runbook pairs with [RUNA_4LAB_DEMO_READINESS_AUDIT.md](RUNA_4LAB_DEMO_READINESS_AUDIT.md), and every claim in it is backed by a code reference there.

- **Prepared:** 2026-11-06, about 03:30 (+08:00).
- **Basis:** HEAD `0f348aa`.
- **Nothing here has been observed on a lab PC yet.** Every "expected" outcome comes from the code. Record what you actually observe.

**Ground rules**
- Show what RUNA does, and say its limits out loud.
- Never call it a lockdown.
- Never call blocking "preventive".
- Never claim all 80 PCs if fewer were verified.
- No secrets on screen: no passphrase, no faculty code, no API key, no Lambda URL. Student codes are fine on the board.

## 1. Roles

| Role | Person | Duties |
|---|---|---|
| **Coordinator** | ______ | Owns the go/stop calls. The only person who touches STATIONS, POLICY or APPROVALS during the demo. Holds the admin session on the presenter PC. |
| **Lab lead 08–12 (×4)** | ______ ×4 | Owns one lab: build hash check, launch, canaries, ramp, per-PC sheet. Signs in as admin only on the lab's monitor PC, never on a student PC. |
| **Cloud/log operator** | ______ | Owns the AWS console (profile `Marika` owner) and CloudWatch Throttles. Watches for `server_busy` and `too_many_attempts`. Keeps the timestamps. |

With fewer people, the coordinator also takes the cloud/log role, and labs 3–4 run canary only.

## 2. Preflight checklist (by T-2h)

**A. Confirm the labs.**
- [ ] The four demo labs are each one of **08, 09, 10, 11, 12**.
- [ ] Any other lab is out of today's demo (code change needed).
- Written list: ______.

**B. Build parity.**
- [ ] Reference SHA-256 = the line in `release/SHA256SUMS.txt`, beginning `32f705b425ea96ff`. That exe was built **2026-10-15**, before the Oct 27 approval/privacy fixes.
- [ ] If the team has a newer build on the lab PCs, use *its* hash as the reference instead, and record which commit it came from.
- [ ] Run this on **every** PC (PowerShell, read-only). It must match the reference:
  ```powershell
  Get-FileHash "C:\Runa\PCU Lab Portal.exe" -Algorithm SHA256
  ```
- [ ] A mismatch takes that PC out of the demo.
- [ ] Run the exe from local disk, not a network share.

**C. Hostnames.**
- [ ] On each PC run `hostname` and write it on the sheet.
- [ ] Two PCs with the same hostname: exclude one. They merge into a single station.

**D. Cloud (cloud/log operator; read-only).**
- [ ] `aws login --profile Marika`, then:
  ```powershell
  aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile Marika --region ap-southeast-1 --query "Quota.Value"
  aws lambda get-account-settings --profile Marika --region ap-southeast-1 --query "AccountLimit.ConcurrentExecutions"
  ```
  Never use the default AWS profile. It belongs to a different company account.
- [ ] Record the value: ______. Then choose the ramp:

  | Quota | Ramp |
  |---|---|
  | Below 100 | Canary plus staged ramp, one lab at a time. Stop at the first `server_busy`. |
  | 1000 | Staged ramp still, two labs in parallel at most. |
  | Unknown | Treat it as 10. |

- [ ] Open CloudWatch → Lambda → metric **Throttles** (all functions, 1-minute period). Leave it on screen.
- [ ] Optional: `node scripts/check_live_readiness.mjs` (read-only per its docs) after login.

**E. Admin dashboard (coordinator, presenter PC):**
- [ ] Sign in: Admin tab → email + passphrase. **Do this before any student sign-in**, because failed student sign-ins share an IP throttle with admins.
- [ ] **SETUP:** no red banner.
- [ ] **CLASSES:** for each demo lab, a class whose Comlab is that lab and whose days/times **cover the demo window** (plus margin). The roster is imported (Roster → CSV).
- [ ] Note each student code. Faculty codes go privately to the professor.
- [ ] Fallback for walk-ins: ACCESS → **Lab codes** → lab, uses, valid for → **Issue code**.

**F. STATIONS (coordinator), for every demo PC:**
- [ ] Assigned to the right lab and label.
- [ ] **Untick "Kiosk (full-screen app)" and "Full-screen sign-in gate".**
- [ ] Optionally untick "Start at Windows sign-in" if you will launch manually.
- [ ] Wait **3 minutes** before relying on any PC: the sync interval is 120 s.

**G. Test PC for URL enforcement.**
- [ ] Pick one PC in one lab.
- [ ] Open Chrome on it and confirm `example.org` is **not** in its recent history (Ctrl+H). If it is, clear that entry.
- [ ] Private browsing is not covered; use a normal window.

**H. Phones** on each lead for photos. Clocks synced (the time on the PC sheet is phone time).

## 3. Five-hour countdown (T = demo start)

| Time | Action | Who | Stop criterion |
|---|---|---|---|
| T-5h → T-4h | Read the audit summary. Confirm the lab numbers (2A). AWS login and quota (2D). Decide the ramp. | Coordinator, cloud/log | A lab is outside 08–12 → drop that lab |
| T-4h → T-3h | Admin sign-in; SETUP; create/adjust the four demo classes and rosters (2E). Hash check of the reference exe. | Coordinator | Red SETUP banner → canary-only demo |
| T-3h → T-2h | In each lab: copy the exe locally, hash, `hostname` on the target PCs (2B, 2C). Launch **two canaries** per lab. | Lab leads | Hash mismatch → exclude PC |
| T-2h → T-1h30 | STATIONS: assign the canaries; untick kiosk/gate (2F). Wait 3 min. **Canary test** (section 4) in each lab. | Coordinator + leads | Canary fails in 2+ labs → canary-only, no ramp |
| T-1h30 → T-45m | Rehearse the 15-minute sequence (section 6) once on canaries. Rehearse the URL flow on the test PC, then **remove the domain**. | All | URL flow fails → use the REJECT variant only |
| T-45m → T-20m | Assign the remaining PCs in batches per lab. Pre-launch the app on them, **staggered about 15 s apart**, and leave it at the sign-in screen. | Leads, coordinator | Many PCs not online after 5 min → keep them out |
| T-20m → T-5m | Per lab, confirm in MONITORING that the PCs show online. Fill the PC sheet. Final quota and Throttles glance. | Leads, cloud/log | Throttles > 0 sustained → do not ramp |
| T-0 | Run the demo (section 6). The ramp (section 4) happens only if the coordinator says so. | Coordinator | Section 4 stop rules |

## 4. Canary, then staged ramp

### Canary per lab (2 PCs)

1. On the PC, the app is at the sign-in screen. There is **no** "Cannot reach the Runa server" and no red clock banner. The badge reads Security service OK (it can take up to about 15 s after start).
2. Student sign-in: Student code + student number. The privacy notice appears on first use → accept.
3. **Expected:**
   - the dashboard shows "COMLAB xx · PC-yy Assigned by IT";
   - on the presenter PC, MONITORING (that lab) shows the student within 15 s;
   - CLASSES → class → **Records** shows the check-in.
4. Sign out. **Expected:** the session ends; the Records row shows time out.
5. Record the launch time, sign-in time and result on the PC sheet.

**Pass:** both canaries succeed in that lab. **Fail:** write down the exact on-screen message, then use the table below.

| Message | Meaning | Action |
|---|---|---|
| `unassigned_pc` / "has not been assigned" | The PC has not synced its assignment | Check STATIONS, wait 2.5 min |
| `class_not_in_session` / `wrong_lab` | Class time or lab mismatch | Fix the class in CLASSES |
| `not_on_roster` | Student number not in the roster | Fix the roster. This counts toward the IP throttle |
| `too_many_attempts` | IP or identity throttle | **Pause all sign-ins 10 min** |
| `server_busy` | Lambda concurrency | Pause 2 min, halve the batch size |

### Ramp, only after canaries pass in that lab

- One lab at a time.
- Students sign in in **groups of 5, about 30 s apart**.
- Codes are written large on the board.
- Students minimise RUNA after sign-in; a visible dashboard polls more.
- After each group, check MONITORING and the Throttles metric.

**Go to the next group** only when all 5 succeeded on the first try and Throttles is 0.

**Stop and hold** at the current scale if any of these happen:
- any `server_busy`;
- any `too_many_attempts`;
- 2 or more failures in one group;
- Throttles > 0 for 2 consecutive minutes;
- the presenter dashboard stops updating.

A hold is a valid demo outcome. Present the canaries plus whatever is stable. **Do not** say that all endpoints work.

**Next lab:** start the ramp in the next lab only after the current lab has been stable for 3 minutes.

## 5. Supported click paths

### 5.1 Authentication and attendance

| Step | Action | Expected | Capture |
|---|---|---|---|
| 1 | Student PC: Student code + student number → sign in | Privacy notice (first time) → Accept → student dashboard | Photo of the dashboard header (lab/PC label) |
| 2 | Presenter: CLASSES → the class → **Records** | Today's row: Present or Late per "Late after" | Screenshot |
| 3 | Professor (teammate) on their PC: faculty code | Professor dashboard for that class | – |
| 4 | Student signs out | Records shows time out | Screenshot |

**Say out loud:** student identity is a class code plus a self-asserted student number. It is not a password.

### 5.2 Station status

| Step | Action | Expected | Capture |
|---|---|---|---|
| 1 | Presenter: **STATIONS** | Demo PCs listed with lab/label; online = heartbeat within 5 min | Screenshot |
| 2 | **MONITORING** → lab | Grid of assigned PCs; signed-in students | Screenshot |
| 3 | Optional invariant demo (E3): on one canary row, type a label already used by another assigned PC in that lab → **Update** | Refused: "PC-xx in COMLAB yy is already assigned to HOST." | Screenshot of the toast |

**Say out loud:**
- The heartbeat runs every 2 minutes. "Offline" appears 3–5 minutes after a PC actually goes dark.
- A PC learns a new assignment at its next heartbeat.
- **Do not reassign or Release during the demo.** Release has no confirmation dialog.

### 5.3 URL domain governance: reactive blocked-domain enforcement

**Label it truthfully:** "When a student's browser history shows a blocked domain, RUNA closes that browser and audits it, within about a minute or two. It does not prevent the page from loading, and private windows are not covered."

**Scope warning.** The blocklist is **global**: one approved domain applies to every signed-in student PC in all four labs. Use only **`example.org`**, and only with the coordinator's go.

| Step | Who/where | Action | Expected | Window | Capture |
|---|---|---|---|---|---|
| 1 | Presenter (admin) | **ASSISTANT** → type `Block example.org for the lab` → send | "Blocking example.org … is a HIGH-risk action. I have queued it for review…" + Approval ID | – | Screenshot |
| 2 | Presenter | **APPROVALS** → PENDING → the request → **APPROVE** | Toast "Blocklist enforced for domain: example.org". **This toast is not proof.** | – | Screenshot |
| 3 | Presenter | **POLICY** → Blocklist (or MONITORING → URL policy chips) | `example.org` is listed (read fresh from the cloud) | ≤30 s | Screenshot. **If not listed: STOP, say "the policy write did not reach the cloud", skip to cleanup** |
| 4 | Test PC (student signed in) | Wait 75 s after step 3. Open Chrome (normal window) → `example.org` | Within about 15–60 s of the visit, Chrome closes. A tray balloon reads "RUNA policy enforcement … Browser terminated." | Allow **2 min** | Phone video of the test PC |
| 5 | Presenter | **AUDIT** (or MONITORING feed) | `browser_policy_enforcement` row for that PC (host only) | ≤30 s | Screenshot |
| 6 | **Cleanup** | **POLICY** → `example.org` chip → **×** | "example.org removed from the blocklist." | Other PCs stop within ≤75 s | Screenshot |
| 7 | Cleanup on the test PC | Ctrl+H → delete `example.org` history entries → sign the student out | Prevents a false kill for the next person (history is not time-filtered) | – | – |

**Known limits to state:**
- A second visit in the same session is not killed again.
- Edge, Brave and Firefox history are read too; Opera is not.
- It runs only while a student is signed in.

**Fallback if step 3 or 4 fails:** demo the HITL governance only (5.5) and show the code path in the slides. Do not claim enforcement.

### 5.4 Station assignment test (one approved canary PC, pre-demo only)

1. Photograph the STATIONS row of PC **X**: hostname, lab, label, settings. That is the original mapping.
2. Pick a **free** label in the same lab (for example PC-99). Type it in X's row → **Update**. Note the time.
   - The server state shows at once in the coordinator's panel.
3. On PC X, within ≤2.5 min, the student dashboard or sign-in shows the new label. Write down the actual seconds.
4. Type the original label back → **Update**. Confirm PC X shows it again within ≤2.5 min.
5. Confirm no other row changed: compare the STATIONS list with the photo.

### 5.5 Safe HITL approval example (default; changes nothing)

1. Presenter: **ASSISTANT** → `Block example.org for the lab`. The request is queued as HIGH risk.
2. **APPROVALS** → open it. Show the risk tier, the requester and the payload.
3. Click **REJECT**. Toast: "Request rejected." Nothing executes. Show **HISTORY**.

**Alternative:** a professor teammate uses **Ask IT to review** → **Send to IT** (ProfessorDashboard). It appears in APPROVALS as a faculty request → **REJECT** or **REQUEST INFO**.

**Say out loud:**
- The decision is confirmed with the cloud before anything runs.
- Containment (lock PC) applies only to a PC where a student is signed in.

### 5.6 Admin dashboard tour

COMMAND → MONITORING → STATIONS → POLICY (proposed baseline; do not invent a document reference) → CLASSES → AUDIT → **VERIFY INTEGRITY** (expect intact; screenshot).

## 6. 10–15 minute demonstration sequence

| Min | Segment | Fallback |
|---|---|---|
| 0–1 | Context: four labs, which PCs are live now (say the verified count, not 80) | – |
| 1–4 | 5.1: student sign-in on a canary → Records → professor view | Use a second canary |
| 4–6 | 5.2: STATIONS + MONITORING; heartbeat limits stated | Screenshot from the rehearsal |
| 6–8 | 5.5: HITL queue → REJECT | Professor "Ask IT to review" |
| 8–12 | 5.3: reactive URL enforcement on the test PC (only if rehearsed OK) | Skip; describe with screenshots from the rehearsal, labelled as such |
| 12–14 | AUDIT → VERIFY INTEGRITY; field data export (no student email) | – |
| 14–15 | Limits: no OS lockdown, reactive blocking, private browsing, quota, staged rollout | – |

## 7. Startup timing protocol (issue P; no code changes)

Use a phone stopwatch and the sheet. RUNA has no per-stage startup log today.

**Sample:**
- For each hardware class present: one PC teammates call fast, one they call slow.
- A **cold** launch (first after a Windows restart) and a **warm** launch (close RUNA, wait 30 s, relaunch).
- Three runs each, if time allows.
- **Never** during the demo ramp.

**Record:** lab, PC, Windows version, RAM, CPU, disk (SSD/HDD per Task Manager → Performance), network (wired/Wi-Fi), exe hash, exe location (local/share).

| Stage | How observed |
|---|---|
| t0 | Double-click (or Windows sign-in, for autostart) |
| t1 | RUNA window visible |
| t2 | Sign-in screen interactive (typing works) |
| t3 | Badge says Security service OK (sidecar up; ≤15 s polling lag) |
| t4 | No "Cannot reach the Runa server" (cloud reachable) |
| t5 | STATIONS on the presenter shows this PC online (station registered) |
| t6 | Student signed in → dashboard visible |

**Also note:**
- Task Manager → Disk at 100%?
- Defender "Antimalware Service Executable" busy?

**Interpreting the results:**
- **t1 large** points to self-extraction, disk or antivirus.
- **t3 − t1 large** points to the sidecar's scikit-learn/model load.
- **t4 or t5 large** points to the network or cloud.

**Proposed instrumentation (approval needed; next build only):**
- In `electron/main.ts`, one `console.log('[startup]', stage, Date.now() - processStart)` line each at: `whenReady`; `createMainWindow` returned; `ready-to-show`; the first sidecar `/health` OK; the first `cloudCall` answered; the first `station_get` OK.
- Write them to a local log file, with no user identifiers.

## 8. Recovery and rollback

| Situation | Action |
|---|---|
| **PC stuck full-screen / gate** | Admin: STATIONS → untick Kiosk and Full-screen sign-in gate → wait ≤2.5 min. Immediate: sign a student or admin in (the gate drops), or use the title-bar minimise. Last resort: Ctrl+Shift+Esc → Task Manager → end "PCU Lab Portal" (nothing blocks it; it signs nobody in). Or Windows sign out / restart (always allowed). |
| Gate opened by itself | The cloud was unreachable for ≥3 min. Check the network. It relocks when the cloud answers. Its audit row may be missing (known defect). |
| `too_many_attempts` | Stop all sign-ins for 10 min. Admins already signed in stay signed in. Clearing `auth_failures` in Supabase is a production write: coordinator approval needed. |
| `server_busy` | Pause sign-ins 2 min; halve the group size; minimise dashboards; stop assistant use. |
| Wrong station assignment | Retype the original label (from the photo) → Update. If the label is taken by another PC, Release that PC first, then assign, then reassign the other. |
| Blocked domain stuck or false kills | POLICY → × on the domain; clear that domain from the test PC history; sign the student out and in. |
| Sidecar badge red | It restarts by itself (backoff ≤60 s). If it stays red > 2 min, close and relaunch RUNA on that PC (closing signs the user out). |
| Kiosk rollback after the demo | STATIONS → re-tick Kiosk / Full-screen sign-in gate per the lab's prior setting (photo from 2F). |

## 9. Expected vs observed log

| Time | Lab/PC | Step | Expected | Observed | Pass/Fail | Evidence (photo #) | Operator |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## 10. Per-PC tracking sheet (one row per PC)

| Lab ID | PC label | Hostname | Build SHA-256 (first 12) | Exe local? | Launch time | Window visible (s) | Sidecar OK (s) | Station seen online (time) | Kiosk/gate off confirmed | Sign-in (time, result) | Attendance row seen | Policy test (Y/N, result) | Errors (exact text) | Operator |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 08 | PC-01 | | | | | | | | | | | | | |
| | | | | | | | | | | | | | | |
