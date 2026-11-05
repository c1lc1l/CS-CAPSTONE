# RUNA four-laboratory demo readiness audit

- **Audit date:** 2026-11-06, about 03:00–03:30 (+08:00). The demo is expected about 5 hours later.
- **Repository state:** branch `main`, HEAD `0f348aa` (2026-11-03). The working tree has two uncommitted deletions of the "Agentic RPA Thesis Rationale" `.md` files and three untracked files (`handoff-runa.md` and two manuscript PDFs). This audit left all of them untouched.
- **Scope:** an audit of the code paths only. No code, configuration, cloud resource, blocklist or station was changed. The only files written are this report and the runbook next to it.

## How to read the evidence tags

| Tag | Meaning |
|---|---|
| **[C]** | I read it in the current source at HEAD `0f348aa` (path:line given). |
| **[T]** | A unit or integration test ran today on the developer PC. Every cloud call was mocked. |
| **[D]** | A claim in the repository docs. Not re-verified. |
| **[L]** | Observed live on a lab PC or against the live cloud. **This audit has none.** |
| **[H]** | Hypothesis or estimate. Not tested. |

## 0. Executive decision

### **CONDITIONAL-GO for a canary-scale demo; NO-GO for a claim of 80-endpoint readiness**

**Can be shown truthfully today:**
- 1–2 canary PCs per laboratory, up to about 20 PCs in total, all on the same verified build:
  - sign-in and attendance;
  - station status;
  - the admin dashboard;
  - one HITL approval;
  - **reactive** blocked-domain enforcement on one dedicated test PC.

**Not supported by any evidence:**
- 80 PCs signing in at once;
- a lockdown or kiosk security claim.

#### Conditions. All must hold, or the item drops from the demo.

1. **The four labs must be 08, 09, 10, 11 or 12.** These are the only lab IDs the build accepts, and they are hard-coded [C] `electron/main.ts:500`, `electron/enforcement/stationDesignation.ts:10`, `src/app/data/comlabs.ts:7`, `aws/lambda/runa_policy_handler.py:18`. A lab outside that set cannot be assigned or show attendance without a code change and a rebuild. That would be **NO-GO for that lab today**.
2. **Every demo PC runs one build, checked by SHA-256.**
   - The only exe in `release/` was built **2026-10-15 03:36**. Its SHA-256 starts `32f705b425ea96ff`.
   - That exe **predates 8 later commits to `electron/`, `src/` and `aws/lambda/`**. They are the approval-safety and privacy fixes `045b162`, `49ccf5c`, `32c94f9`, `7a912be` and others.
   - The Oct 31 release candidate planned in `docs/status/RUNA_DEADLINE_SPRINT.md:84` was **never built**: `release/` has no newer exe.
   - The kiosk, gate, station, blocklist and polling code is unchanged since `6b9da54`, so the K/U/S/P findings below apply to the Oct 15 exe as well. The approval code differs.
3. **Every demo PC is assigned in STATIONS before students arrive.** Students are refused on an unassigned PC [C] `main.ts:2097-2111` (`unassigned_pc`).
4. **Each lab has a class whose schedule covers the demo time**, or a lab code has been issued. Class codes are refused outside the class time [C] `runa_policy_handler.py:733-735` (`class_not_in_session`) and outside the class's lab (`wrong_lab`, `:731`).
5. **Administrators sign in before any student ramp.** Failed sign-ins are counted per source IP, 40 failures per 10 minutes [C] `runa_policy_handler.py:25-28, 674-676`. Admin sign-in shares that IP bucket (`:770`). A burst of mistyped student codes from one NAT'd campus IP can therefore lock out everyone, admins included, for up to 10 minutes.
6. **Kiosk and the full-screen sign-in gate are unticked in STATIONS** for every demo PC, at least 3 minutes before the demo (see K).
7. **A blocked domain is claimed only after it shows up in the cloud-backed list** (see U). The approval toast alone is not evidence.

**What would turn this into NO-GO:**
- the build cannot be confirmed;
- the labs are not within 08–12;
- the cloud cannot be reached from the lab network;
- SETUP shows a red migration banner;
- the canary sign-in fails in two labs.

### Release blockers carried over that are still open [D]

From `docs/status/RUNA_DEADLINE_SPRINT.md` and `RUNA_MASTER_PENDING_TASKS.md`:
- The Lambda concurrency quota is still unconfirmed (S-02).
- Lambda fixes T-18 and T-21 are **"code closed, not deployed"**, so the live approvals Lambda may differ from the repository.
- The RLS check is open.
- The live readiness check (T-03) was blocked by an expired AWS login. **It is still blocked today:** `aws sts get-caller-identity --profile Marika` returned "session has expired". No further cloud call was made.

## 1. Tests run today

| Item | Value |
|---|---|
| Command | `npm test` |
| Side effects | Runs `tsc -p tsconfig.electron.json` first, which **rewrites `dist-electron/`**. That folder is git-ignored local build output; the packed exe is not touched. Git status was unchanged after the run. |
| Environment | Windows 10 Pro 19045 (developer PC, **not a lab PC**), Node v22.19.0, Python 3.13.7 |
| Start / end | 2026-11-06T03:01:31+08:00 / 03:02:08+08:00 |
| Result | **38 of 38 suites passed** (exit 0). |
| Python suites | Lambda handlers 178 tests; sidecar token 5; browser-history probe 7; field evaluation 16 |
| Cloud | **Mocked throughout.** The Lambda tests replace `_http_json` with a recorder. The SQL suite runs the migrations in local PGlite. |
| What it proves | Pure logic only: gate thresholds, station validation, the unique-label index, dispatch targets, approval rules, and so on. |
| What it does not prove | `applyGate`'s window effects, `syncStationDesignation`, the `enforce_blocklist` execute path, any Electron UI, real Supabase/Lambda behaviour, or any lab PC. |

Earlier pass counts (October) are **not** reused here.

## 2. Issue table

### Issue K: kiosk seems bypassable; team proposes disabling it

**Teammate report:** kiosk mode can be bypassed. The team proposes turning it off temporarily.

**Code findings.** Three different mechanisms are involved.

1. **Electron kiosk window.**
   - `kiosk: settings.kioskMode` at window creation (`main.ts:1876`).
   - The value is pushed from the cloud per PC: `applyRemoteStationSettings` (`main.ts:784-796`; `kioskMode: station.kiosk === true` at `:788`). It is applied on every station sync: once 1.5 s after launch, then every 120 s (`:4019-4020`, `:1229`).
   - **There is no `globalShortcut`, `before-input-event`, focus or blur handler, `alwaysOnTop` (except under the gate) or `setFullScreen` anywhere.**
2. **RUNA sign-in gate** (STATIONS → "Full-screen sign-in gate").
   - `applyGate` (`main.ts:2206-2244`) forces `setKiosk(true)` + `setAlwaysOnTop(true,"screen-saver")` while nobody is signed in (`:2234-2235`), *whatever the kiosk setting is*.
   - It fails open after `GATE_FAIL_OPEN_MS = 3 min` without any HTTP answer from the cloud (`electron/auth/sessionPolicy.ts:75, 83-91`; `cloudLastReachedAt` at `main.ts:503, 579`).
3. **OS-level kiosk.** There is **none**: no Assigned Access, no Shell Launcher, no `DisableTaskMgr`, no `explorer.exe` handling. The only Windows-level changes are the HKCU Run key (`main.ts:1613-1623`), clipboard history during exams (`:1626-1664`), and `taskkill` of browsers.

**Root-cause status: confirmed in code that it is bypassable by design.**
- Electron kiosk is a window mode, not a lockdown. Alt+Tab, the Win key, Win+D, Ctrl+Alt+Del, Task Manager and a second monitor are not handled [C]. Alt+Tab is acknowledged in `sprint/demo-script.md:52` [D].
- **Gate escape:** the custom title bar's minimise and X buttons (`TitleBar.tsx:61-67`) call `window:minimize` / `window:close`. These run with no gate check (`main.ts:2910, 2915`); while the gate is locked, close becomes minimise (`:1933-1936`). `applyGate` returns early while the state is unchanged (`:2215`), so it **never re-shows the window**. [C; whether Windows minimises a kiosk window that is always on top at screen-saver level is **not observed**, H]
- **Fail-open is not audit-logged in the common case:** the `gate_fail_open` row is written only when `locked === gateLocked` (`:2215-2226`). The transition from locked to fail-open takes the other branch and sets `lastGateState` with no log (`:2230-2231`) [C]. So the field-test expectation in `FIELD_TEST_PROTOCOL.md:61` would fail.
- **No-op setting on the PC:** the "Kiosk mode" checkbox in on-PC Settings (`StationSettings.tsx:24-40, 65`) calls `settings:set`. That handler drops `kioskMode` (`main.ts:2892-2907`), yet the UI still toasts "Kiosk mode off for this PC." [C]
- **Which one teammates saw: unknown.** Most likely the gate, because it is the only state that is full-screen *and* always on top before anyone signs in, or the Electron kiosk window after sign-in. Either is escapable. Ask them: "Was anyone signed in when you escaped it?"

**Reproduction on the authorized test PC:**
1. In STATIONS tick only "Full-screen sign-in gate" for that PC. Wait about 2.5 min.
2. Click the title-bar minimise button. Expected (from code): the gate disappears and stays hidden.
3. Separately, unplug the network for 3 min or more. Expected: the gate opens, and AUDIT shows **no** `gate_fail_open` row.
4. Untick the setting afterwards.

**Severity: DEGRADED.** It becomes **NO-GO if presented as a security lockdown.**

**Demo impact:**
- Students can be stranded only by the gate, and only briefly (3-min fail-open).
- Kiosk is not needed for login, presence, attendance, monitoring or admin access. None of those read `kioskMode`; the only kiosk side effect is read-only launcher shortcuts (`main.ts:2966, 3013, 3068`).

**Safe workaround (no code):**
- STATIONS → each demo PC → **untick "Kiosk (full-screen app)" and "Full-screen sign-in gate"**.
- The change applies at that PC's next station sync, **≤120 s plus network time**, or at once on the admin's own PC. Allow 3 min.
- **Rollback:** tick them again. The change is audited as `station_settings_changed`.
- Do **not** use the on-PC Settings checkbox; it does nothing.

**Proposed fix (not applied; needs approval). Not for today.**
- (a) In `applyGate`, re-show and focus when the window is minimised while locked. Also log `gate_fail_open` on the transition branch.
- (b) Remove or disable the no-op `StationSettings` kiosk checkbox.
- (c) Real lockdown needs Windows Assigned Access or Shell Launcher, owned by ICTC.

**Tests/evidence still needed:**
- [L] The minimise escape on a lab PC.
- [L] The time from unticking in STATIONS to the window leaving kiosk.
- A unit test for the fail-open logging.

### Issue U: team cannot determine how to block a URL

**Teammate report:** the team cannot find how to block a URL.

**Code findings:**
- **There is no "add domain" field.** POLICY can only list and remove (`AdminPolicyPanel.tsx:190-214`). Two ways to add:
  - **(a) MONITORING → "URL policy enforcement" → CHECK** (`LabMonitoringPanel.tsx:771-876`). It queues `enforce_blocklist` **only if the model rates the host non-benign** (`:508`). A harmless test domain usually comes back "Allowed. No action taken." (`:542-543`).
  - **(b) ASSISTANT:** type `Block <domain> for the lab` (`ProductivityAssistant.tsx:269-281`). This is a fixed pattern, not an AI model, and it queues a HIGH-risk approval.
- **HIGH risk** (`main.ts:828`, `src/app/agentic/riskClassifier.ts:45`) → APPROVALS → APPROVE.
  - Only a signed-in admin can approve. **An admin may approve their own request** (`electron/approvalAuth.ts:54-63`).
- **The approved action runs on the admin PC:**
  - `executeAction` adds the domain to the local cache, then calls `void upsertBlockedDomainRemote(domain)` **without awaiting it**, and returns `ok:true` "Blocklist enforced for domain: X" (`main.ts:1463-1485`).
  - A cloud failure (timeout, 429 after 3 retries, or a Supabase error) only reaches `console.error` (`:1161-1167`), and the toast and the `action_executed` row still say success [C].
- **Getting the list to students:** the student loop runs every 15 s (`main.ts:1677`) and refreshes the list from the cloud at most every 60 s (`BLOCKLIST_MAX_AGE_MS`, `:1230`; `readBlockedDomainsShared` `:1176-1191`).
- **Enforcement is reactive** (`studentRuntimeEnforcement.ts:103-155` → sidecar `chrome_history.py:139-179`):
  - It reads the **last 50 history entries** of Chrome, Edge, Brave and Firefox.
  - On a match it writes a `browser_policy_enforcement` audit row, shows a tray balloon, and runs `taskkill /F /T` on that browser.
  - Nothing is prevented: no hosts file, proxy, DNS or browser policy.
- **Coverage limits:**
  - It runs **only during a student session** (`main.ts:1672`): not for admin or professor sessions, and not with nobody signed in.
  - **Private/incognito windows are not covered** (`chrome_history.py:147-148`).
  - Opera, Vivaldi and other browsers are not covered.
  - **Repeat visits to the same host in one session are not killed again**, because of the de-duplication set (`studentRuntimeEnforcement.ts:88, 129-132`).
  - **Visit time is not filtered** (`chrome_history.py:50-63`). Old visits, including another person's on the shared Windows profile, trigger a kill for whoever is signed in.
- **Unblock:** POLICY → chip "×" (`AdminPolicyPanel.tsx:199-207`). No approval is needed. This one **is** awaited against the cloud (`main.ts:3656-3677`).
- **The blocklist is one global table with no lab scope** (`aws/supabase/migrations/001_baseline.sql:35-39`, `domain` is the primary key; `list_blocked_domains` takes no lab). The assistant says "for the lab", but **a test block is enforced on every signed-in student PC in every lab**. Use a reserved, unused domain (`example.org`) and remove it within minutes.

**Root-cause status: confirmed.** The UX has no direct add path, and the success shown on approval is optimistic. That the feature works end to end on a live PC is **unverified** [L none].

**Reproduction:** see runbook section 5.3 (dedicated test PC, test domain, ASSISTANT path).

**Severity:**
- **NO-GO if the approval toast is taken as proof**: that misleads about policy success.
- **DEGRADED** when the mandatory list check below is done and the feature is labelled "reactive blocked-domain enforcement".

**Demo impact:**
- Latency from approval to browser kill: 60 s (cache) + 15 s (loop) + however long the browser takes to write history [H] ⇒ **plan for a 2-minute window**.
- Show it once per student session per host.

**Safe workaround:**
- After APPROVE, open **POLICY** (or MONITORING → its blocklist chips) and confirm the domain appears. Those views fetch fresh from the cloud (`main.ts:3654`, `LabMonitoringPanel.tsx:545`).
- If it is not listed within 30 s, the cloud write failed. **Do not claim the block.** Retry by proposing again.
- Use a dedicated test PC whose browser history has no prior visit to the test domain.

**Proposed fix (not applied; needs approval).** In `executeAction`, wrap the call: `try { await upsertBlockedDomainRemote(domain) } catch (e) { return { ok:false, status:"hard_failed", message:"Blocklist not saved to the cloud: …" } }`. This needs a rebuild, so **not for today**. Separately, the history query should filter by visit time and record which session the visit belongs to.

**Tests/evidence still needed:**
- [L] An end-to-end timed run on one PC.
- A unit test that the execute path fails when the cloud write fails.
- Browser history write latency for Chrome and Edge.

### Issue S: assignment seems to need both assign and release; status lags

**Teammate report:** reassigning a station seems to require both assign and release, and status updates lag.

**Code findings:**
- **Key:** stations are keyed **by hostname only** (`aws/supabase/migrations/007_stations.sql:5`, `hostname text primary key`; lookups `runa_policy_handler.py:1052-1055`, case-sensitive). MachineGuid is only a change flag (`009_identity_and_flows.sql:94-96`; `_touch_station` `py:1058-1072`). There is no unique constraint on the GUID.
- **The invariant:** a partial unique index, `uq_stations_assigned_label ON (comlab_id, pc_label) WHERE assigned_at IS NOT NULL` (`007_stations.sql:15-18`) [C][T: `migrations.test.mjs:101-111`].
  - The Lambda pre-checks it and returns `label_in_use` (`py:1129-1142`). The toast reads "PC-xx in COMLAB yy is already assigned to HOST." (`main.ts:2404-2407`).
- **Assign/Update:** `station_set` upserts by hostname with `assigned_at = now` **and `last_seen_at = now`** (`py:1143-1157`) [C, verified].
- **Release:** sets `assigned_at = null` and keeps the old label (`py:1194-1201`). There is **no confirmation dialog** (`AdminStationsPanel.tsx:267-277`). There is no bulk release anywhere.
- **Heartbeat:** every 120 s with a random first offset, plus 1.5 s after launch. It runs with nobody signed in (`main.ts:1229-1238, 4019-4020`; `station_get` allowed for the system role).
- **Offline threshold:** 5 min (`AdminStationsPanel.tsx:11`, `src/app/lib/labStatus.ts:15`).
- **Panel polling:** STATIONS 30 s (`:53`), MONITORING 15 s (`LabMonitoringPanel.tsx:240`), COMMAND 30 s (`AdminCommandCenter.tsx:449`).
- **The PC applies a new assignment only at its next sync** (≤120 s). The exception is the admin's own PC, which re-syncs immediately (`main.ts:2419-2420, 2466, 2827`).

**Root-cause status: confirmed.** "Release before reassign" is a **genuine invariant**, but only when the **target label is held by a different machine**.
- Moving the *same* machine to a new label needs no release.
- Swapping labels between two PCs needs: release A, assign B, then assign A.

The lag comes from configured intervals, not a defect, with three defects alongside:
- (1) `station_set` marks a powered-off PC "online" for up to 5 min (false-online).
- (2) On release, no `station:changed` event fires, so an open student dashboard keeps "Assigned by IT" until it remounts (`main.ts:763`).
- (3) An assignment race between two admins surfaces a raw `supabase_http_409` toast (`py:246-247, 1286-1287`). No data is corrupted.

**Lag worst cases, configured, not measured:**

| Change | Worst case |
|---|---|
| Admin change → the PC applies it | ≤120 s + request time (15 s timeout; 429 retries add up to ~4 s) |
| PC goes dark → shows offline | 180–300 s + 15–30 s polling ≈ **up to about 5.5 min** |

**Reproduction:** see runbook section 5.4.

**Severity: DEGRADED.** It becomes **NO-GO if cloned PCs share a hostname**: two physical PCs merge into one row, and that cannot be detected when the GUID is also cloned.

**Demo impact:**
- Status can lag the truth by up to about 5 min.
- A freshly assigned PC shows "online" even if it is off.
- Unassigned PCs refuse students.

**Safe workaround:**
- Assign everything before the demo.
- Never reassign during the demo.
- To demo the invariant, use the E3 test (assign a duplicate label to one canary → refused), then restore.
- Before trusting "online", wait 2.5 min after any assignment.
- Run `hostname` on every PC and reject duplicates.

**Proposed fix (not applied):**
- Drop `last_seen_at` from the `station_set` payload.
- Add a confirmation to Release.
- Map 409 to `label_in_use`.
- Emit `station:changed` on release.

**Tests/evidence still needed:**
- [L] Measured assign-to-PC delay on a canary.
- The hostname uniqueness list for all demo PCs.
- Whether the lab image was sysprepped (MachineGuid unique).

### Issue P: RUNA starts more slowly on some PCs

**Teammate report:** RUNA starts more slowly on some PCs.

**Code findings: the startup chain.**
1. **The exe is an electron-builder `portable` target** (`package.json` `build:win` `--win portable`; `release/builder-effective-config.yaml` `target: portable`).
   - The 192 MB exe unpacks itself to a temp folder **on every launch**. The guidebook says "first start can take up to a minute (it unpacks itself)" (`docs/LAB_TESTING_GUIDEBOOK.md:66`) [D].
   - The unpacked tree on the build PC is about 705 MB (`release/win-unpacked`), including the 211 MB sidecar folder [C: `du`].
2. **`app.whenReady`** (`main.ts:4000-4033`) runs these synchronously before the window: `upgradeAuditChain`, `endLeftoverSession`, `registerIpcHandlers`, `ensureVaultExists`. Then it awaits `pickSidecarPort` (a local TCP probe), then spawns the sidecar (not awaited), then creates the window.
   - **The window is created without `show:false`**, so it appears as soon as the renderer loads.
   - Local stores are capped at 500 rows (`main.ts:488, 646`), so they are unlikely to be the cause.
3. **The sidecar** is a PyInstaller directory build, 211 MB (`python-service/service/`). It imports Flask, scikit-learn and joblib, and **loads two joblib models at module import** (`python-service/service.py:99-135`) before Flask listens (`:651`).
   - The UI does not wait for it. The badge polls `/health` every 15 s (`PythonServiceBadge.tsx:41`), so "service not ready" can show for up to 15 s after the sidecar is actually ready.
4. **Cloud at start:**
   - Station sync at +1.5 s (`main.ts:4019`), with a 15 s timeout per attempt (`:498`) and 429 retries of 0.5/1/2 s + jitter (`cloudAuth.ts:41-46`).
   - The sign-in screen needs `auth:config` (cached 5 min, `main.ts:2032`).
   - A student cannot sign in until the PC has synced and is "managed" (`main.ts:2097-2111`).
5. **Autostart:** via the HKCU Run key, only if "Start at Windows sign-in" is ticked (`main.ts:1613-1623, 4015`). It competes with Windows logon work.

**Root-cause status:**
- **Likely, unmeasured:**
  - (1) portable self-extraction plus antivirus scanning of freshly extracted files;
  - (2) the sidecar's scikit-learn import and model load;
  - (3) launching from a network share or HDD, or many PCs at once;
  - (4) a slow first cloud answer delaying "managed", and so sign-in.
- **Confirmed:** none. There is no per-stage timing in the logs [L none].

**Reproduction:** the sampling protocol in runbook section 7.

**Severity: DEGRADED.**

**Demo impact:**
- First launch may take about 1 minute or more.
- Simultaneous launches in a lab compete for disk and CPU.

**Safe workaround:**
- Copy the exe to local disk (`C:\Runa\`), not a share.
- Launch 15–20 min before the demo, staggered about 15 s apart per PC, and **leave it running** (sign-in screen; nobody signed in). Do not close and relaunch, which unpacks again.
- Do not demo cold start.

**Proposed fix (later, approval needed):**
- Ship the `win-unpacked` directory (or an NSIS install) instead of the portable exe.
- Add timestamped `[startup]` log lines (see runbook section 7).

**Tests/evidence still needed:** stage timings on one fast and one slow PC per hardware class (runbook section 7).

### Scale: 4 labs / ~80 endpoints

**Teammate report:** none. This area was added by the audit brief.

**Findings:**
- **Lambda concurrency quota for account `…6646`: UNKNOWN today.**
  - The AWS session has expired; no call was made.
  - Last recorded value: **10** (`L-B99A9384`, `docs/status/RUNA_MASTER_PENDING_TASKS.md:18`, handoff 2026-10-15) [D].
  - The AWS default for new accounts can be as low as 10; established accounts usually have 1,000. Only the owner's check settles it.
- **Supabase plan and limits: UNKNOWN.**
- **Per-PC background calls** [C]:
  - A signed-in student PC: exam poll 15 s, dispatch poll 20 s (`main.ts:1228`), blocklist ≤60 s, station 120 s ≈ **8.5 calls/min**, plus about 4/min while the dashboard is visible [D `DEPLOYMENT_CHECKLIST.md:44`].
  - An idle PC (nobody signed in): station sync only, **0.5/min**.
- **Throttling:** a 429 is retried 3 times (about 4–5 s in total), then fails with `server_busy` (`main.ts:580-587`).
- **The sign-in failure throttle is per source IP:** 40 per 10 min, shared by all students and admins behind one NAT (`py:25-28, 674-676, 770`) [C].
- **The AI assistant** holds a slot for seconds per question [D `DEPLOYMENT_CHECKLIST.md:50`].
- **Monitoring and enforcement run only for student sessions** (`main.ts:1672`). Locks dispatched to a PC with nobody signed in never run (`main.ts:1265`).

**Root-cause status:** the quota is **unknown**. The IP-shared lockout is **confirmed in code**. Load capacity is **unverified**.

**Reproduction:** none. Do not stress-test production.

**Severity:** **NO-GO for 80 near-simultaneous sign-ins** without a verified quota of 100 or more and a staged ramp. **DEGRADED** for a staged ramp.

**Demo impact:**
- 80 PCs × 8.5–12.5 calls/min ≈ **11–17 requests/s** [H].
- Average concurrency = rate × duration: at 0.1 s per call ≈ 1–2; at 0.3 s ≈ 3–5; at 0.6 s or more ≈ 7–10 or more. That **saturates a quota of 10**.
- A sign-in is several sequential Supabase reads (throttle counts, class, exceptions, roster, account), so it is the longest call [H].
- 20 students clicking at once in one lab, on top of the other labs' polls, can exhaust 10 slots. The result is retries, then "server_busy".

**Safe workaround:**
- The owner checks the quota first (runbook section 2).
- Staged admission: one lab at a time; in each lab, groups of 5 students about 30 s apart.
- Students keep the dashboard minimised.
- The assistant is used by the presenter only.
- Codes are written on the board in the confusable-free alphabet.
- Admins are signed in before the ramp.

**Proposed fix (not today):**
- A quota raise (owner, AWS console; it may take more than 5 hours).
- Per-identity throttling only for students.

**Tests/evidence still needed:**
- The verified quota value.
- [L] One lab of 20 staged without a 429 in the Lambda metrics (owner reads CloudWatch `Throttles`).

## 3. What "release" and "assign" mean, in short

- **Assign / Update** sets this machine's lab and label. It is refused if *another* assigned machine holds that lab+label.
- **Release** un-assigns this machine only. Students are then refused on it. No confirmation is asked.
- **Forget** deletes the machine's row (with confirmation). The PC re-registers as UNASSIGNED at its next sync.
- **No bulk operation exists.** Each action is one row, filtered by hostname, and audited (`station_assigned`, `station_released`, …).

## 4. Ranked risk register

| # | Risk | Likelihood | Impact | Area | Mitigation today | Owner |
|---|---|---|---|---|---|---|
| 1 | Lambda quota still 10 → 429 / `server_busy` during simultaneous sign-ins | Medium–High (unknown quota) | Students cannot sign in; demo stalls | Scale | Verify quota; staged ramp; canary-first; stop rule | Cloud/log operator |
| 2 | Campus NAT IP hits 40 failed sign-ins in 10 min → **everyone, admins included**, refused for ≤10 min | Medium with 80 students typing codes | Lock-out of all labs | Scale/auth | Admins sign in first; codes on the board; roster pre-imported; groups of 5; watch for `too_many_attempts` and pause | Coordinator |
| 3 | Mixed or unknown builds across PCs (the only exe is Oct 15, older than the approval fixes) | High unless checked | Inconsistent behaviour; findings not attributable | Release | SHA-256 check on every PC; exclude mismatches | Lab leads |
| 4 | A demo lab is not in 08–12 | Unknown | That lab cannot be assigned | Station | Confirm the lab numbers now; drop that lab or relabel the demo | Coordinator |
| 5 | No class in session / roster missing → `class_not_in_session`, `not_on_roster` (the latter also counts toward the IP throttle) | Medium | Sign-in refused | Auth | Create or adjust the demo class per lab to cover the demo window; or issue lab codes | Coordinator |
| 6 | Blocklist "success" toast while the cloud write failed | Low–Medium | Misleading policy claim | U | Mandatory POLICY-list check before the claim | Cloud/log operator |
| 7 | Gate or kiosk escaped or stranded on camera | Medium if left on | Credibility | K | Untick both in STATIONS ≥3 min before | Coordinator |
| 8 | Hostname clones merge two PCs | Unknown | Wrong presence, attendance collisions | S | `hostname` survey; exclude duplicates | Lab leads |
| 9 | Accidental Release (no confirmation) of a demo PC | Low | Students on that PC refused | S | Only the coordinator touches STATIONS during the demo | Coordinator |
| 10 | Slow cold start on some PCs | Medium | Late PCs | P | Pre-launch 20 min early, staggered; keep running | Lab leads |
| 11 | Live approvals Lambda differs from the repository (T-18/T-21 not deployed) | Known | Duplicate-decision guard absent in the cloud | HITL | Only one admin decides approvals during the demo | Coordinator |
| 12 | Stale history kills the next student's browser on the test PC | Medium after a U demo | Confusing event | U | Remove the domain right after; use one test PC only | Lab lead (test PC) |

## 5. Approval-required items (nothing below was done)

1. **Any code change.** All of these require a rebuild and new SHA-256 parity on every PC, so none is recommended within 5 h:
   - await the blocklist write;
   - gate re-show and fail-open log;
   - false-online;
   - Release confirmation;
   - add startup timestamps.
2. **AWS:** re-login for profile `Marika`; read the quota; request a raise. Owner-operated.
3. **Supabase:** the RLS query; reading or clearing `auth_failures` rows if an IP lockout happens. A clearing write is a production data change.
4. **Deploying the T-18/T-21 Lambda fixes.** Not recommended before the demo.
5. **STATIONS changes on lab PCs** (assign, untick kiosk/gate). These are live configuration changes the team performs, not this audit.
6. **Any domain added to the live blocklist,** even a test domain. The list is global, so it reaches all four labs. Use `example.org` only, observe on the dedicated test PC, and remove it immediately afterwards. The safe default is the **REJECT** variant, which changes nothing (runbook section 5.5).
