# RUNA production hardening report: 1.0.1-rc.2

| Item | Value |
|---|---|
| Date | 2026-11-06 (+08:00) |
| Branch | `main` |
| Build | 1.0.1-rc.2, from commit `ac0211e` |
| Deployed | **Nothing.** No Lambda, migration, setting or laboratory PC was changed. AWS could not be read: the `Marika` session has expired |

**Read this first.** Every server-side fix below exists in source and passes against the real handlers on this PC. **None is live.** Until [RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md) is approved, run and verified, the deployed cloud still has every server-side weakness listed here. The exe and the Lambdas must move together.

The first hardening pass (H1–H9, 2026-11-06) and the B-1 to B-4 fixes are recorded in [RUNA_RELEASE_GATE_REPORT.md](RUNA_RELEASE_GATE_REPORT.md) and git history (`ba117fa`). This report covers what rc.2 adds.

Test results are in [RUNA_INTEGRATION_TEST_REPORT.md](RUNA_INTEGRATION_TEST_REPORT.md). Each "Result" below is development-PC evidence only.

## Phase A: release blockers

### A1. R-16: unauthorized remote debugging

| | |
|---|---|
| **Root cause** | Chromium honours `--remote-debugging-port` on any packaged build. Measured on Electron 44.7.2: the endpoint opens **after** `main.js` runs, about 100–170 ms in, so code at the top of `main.js` can stop it. Windows also accepts `/remote-debugging-port=…` and `-REMOTE-DEBUGGING-PORT=…`, and both opened the port, so a filter for the literal `--` spelling would have been bypassable |
| **Found alongside (R-4)** | The same class of hole, through other doors: a packaged build read a `.env` beside the exe, honoured `NODE_ENV=development` (which loads the window from localhost and opens DevTools), honoured `RUNA_ALLOW_UNASSIGNED`, and could run a Python named by `PCU_PYTHON_EXE` |
| **Files** | `electron/launchGuard.ts` (new), `electron/main.ts`, `package.json` (`electronFuses`), `scripts/release_manifest.mjs`, `scripts/build_release.mjs` (new) |
| **Correction** | The first statement in `main.js` refuses **every** switch on a packaged build: an allowlist, not a denylist, checked against both `process.argv` and Chromium's own parser (`app.commandLine.hasSwitch`). It exits with code 1 before the single-instance lock, the store or anything else. `.env`, `NODE_ENV`, `RUNA_ALLOW_UNASSIGNED` and the script fallback are off when packaged. Fuses: `runAsNode`, `NODE_OPTIONS` and `--inspect` off; `OnlyLoadAppFromAsar` and embedded asar integrity on |
| **Test route** | A separate build (`release/harness-<version>`) from the same commit, with `runaTestHarness` in the `package.json` inside `app.asar`. It alone accepts three switches. There is no secret, flag or environment variable that unlocks the release. The manifest gate refuses to pass the harness as a release, and the integrity fuse stops the marker being added to a release |
| **Security effect** | Launch switches can no longer attach to a signed-in session. `session:get` also no longer gives the page the token |
| **Regression** | `electron/launchGuard.test.mjs`; `scripts/validate_production.mjs` on the installed exe |
| **Result** | On the installed release: 15/15 checks passed. Every debugging spelling and every other switch exited with code 1, the port never opened, and the store was untouched. `ELECTRON_RUN_AS_NODE` ran nothing. `NODE_OPTIONS=--inspect` opened nothing. An `app.asar` repacked with the test marker refused to start. The running app listened on no port. Ordinary startup worked: sign-in screen, both models, the packaged sidecar. All three roles worked on the test build (58/58) |
| **Limits** | This closes the launch-flag route, not local code execution. The exe is **unsigned** and lab PCs share one Windows account, so someone able to run their own program could patch the binary, or read the session token from the plain JSON store (R-3). A hard stop needs code signing plus an ICTC control such as AppLocker. Only the release asar is checked by the fuse; the sidecar exe beside it is not |

### A2. Portable launch race

| | |
|---|---|
| **Root cause** | Not in RUNA. The electron-builder portable stub runs **before** Electron, so before any lock. It crashed with `0xC0000094` on simultaneous launches, and unpacked about 705 MB on every launch, including a second launch that was about to exit (20 s alone, 81 s for three together) |
| **Evaluation** | Unsuitable for repeated use on lab PCs. No delay could fix it, because the race is in a stage RUNA does not control |
| **Options weighed** | **Per-user NSIS (chosen):** one installer file, matching the team's "download and install the .exe" rule; no administrator rights; standard uninstall; the exe starts directly. Pre-extracted zip: equally reliable, but needs a separate shortcut step on 40 PCs. Keeping the portable: rejected |
| **Files** | `package.json`, `scripts/build_release.mjs`, `electron/runaFiles.ts`, `electron/main.ts`, `src/app/agentic/toolRegistry.ts` |
| **Correction** | `win.target: nsis`, `perMachine: false`, `allowElevation: false`. The launcher stage is gone, so every launch reaches Electron's single-instance lock directly. **Required side effect:** `Runa_Folder` moved from beside the exe to `%APPDATA%\pcu-lab-portal`, because an uninstall or upgrade would otherwise delete students' files. This also ends R-4's conflict over a writable program folder |
| **Regression** | `scripts/validate_e2e.mjs` stress phase; `scripts/validate_production.mjs`; `electron/integration/lifecycle.test.mjs` |
| **Result** | Test build: 240 launches, 8 at the same instant, 30 rounds, alternating a clean exit with a forced kill: **0 launcher crashes**, 0 unexplained exit codes, exactly one app left in every round. Installed release: 24 simultaneous launches against a running app, all exit 0, same primary process. A second launch now exits in about 0.3 s (285–328 ms), against 20 s on the portable build. Second-launch checks on session, attendance and running files all passed, and a fresh launch, repeated launches, a launch after sign-in, recovery after a forced kill, and clean exit and relaunch are all covered |
| **Statistical limit** | Zero failures in 240 launches does not prove the race is impossible. On this PC and protocol, it puts the per-launch failure rate below about 1.25% with 95% confidence (rule of three), and launches within a round are not fully independent. The stress ran on the test build, whose launch path is the same code. The real change is structural: the stage that crashed no longer exists |
| **Limits** | Installs into the shared Windows account, so a student could uninstall it from Settings. An install is new to ICTC and needs their permission. Unsigned, so SmartScreen will prompt |

### A3. Packaged sidecar integrity

| | |
|---|---|
| **Kept** | The B-1 pipeline: rebuild, contract and model checks, byte-identity after packaging. A stale sidecar is still refused |
| **Added** | `/health` reports the build fingerprint, the gate checks it, and `sidecar_ready` logs it, so the running service can be identified (closes most of R-14). A packaged app no longer falls back to a script or a Python from the environment. The manifest gate also refuses wrong fuses, a harness marker, or a version mismatch. `scripts/build_release.mjs` refuses to overwrite a built version. The manifest now records the real version: rc.1's said `1.0.0` |
| **Files** | `python-service/service.py`, `python-service/verify_sidecar.py`, `electron/main.ts`, `scripts/release_manifest.mjs`, `scripts/build_release.mjs` |
| **Regression** | `python-service/test_verify_sidecar.py`, `scripts/release_manifest.test.mjs` |
| **Result** | Sidecar gate 10/10 on a fresh build from the release commit; packaged sidecar byte-identical; manifest gate passed. The running service reported the fingerprint of the packaged build in both the production and test runs |
| **Limits** | The app logs the fingerprint but does not refuse to run on a mismatch; the build remains the guard |

## Phase B: student and staff workflows

### B1. Authentication and role enforcement

| | |
|---|---|
| **Rechecked** | `audit:list`, `attendance:list`, `agent:list-*` still hold. Every IPC handler was listed, and each listing, export and cached-fallback path was read |
| **New defects found** | (1) `attendance:checkOut` took the student from the renderer with no session check (R-5). (2) `attendance:checkIn` fell back to a renderer-supplied email with no session. (3) `classes:list` offline returned the whole cache, which may hold an administrator's listing. (4) `session:get` gave the page the raw session token. (5) Every Lambda's 500 returned raw exception text to the caller |
| **Correction** | Check-in needs a signed-in student and ignores who the page names. The check-out IPC is removed: sign-out does it. The class cache is scoped by `visibleCachedClasses`. The token stays in the main process. 500s return `server_error` and the detail goes to the log |
| **Regression** | `electron/recordAccess.test.mjs`, `electron/integration/records.test.mjs`, `aws/lambda/test_workflows.py` (`Workflow6Security`) |
| **Limits** | R-3 stands: the local store is plain JSON on a shared account. The IPC rules protect the app, not the file |

### B2. Professor laboratory isolation

| | |
|---|---|
| **Root cause** | `class_list` honoured whatever filter was sent. A professor owns their roster, so `audit_for_users`, which trusted the roster, could be widened by adding a name |
| **Correction** | A professor's listing is always their own, whatever is requested. A student's is their session's lab only; the shared key alone gets none. `audit_for_users` now needs **roster and an attendance row in that professor's class**, and attendance is bound to a session the professor cannot write. `roster_replace` is audited server-side. H7 stands |
| **Files** | `aws/lambda/runa_audit_handler.py` |
| **Regression** | `aws/lambda/test_workflows.py` (`Workflow2And3Professors`, 5 tests); `scripts/validate_e2e.mjs`, both professors through the real app |
| **Limits** | **Not deployed.** R-2 remains: an overlapping schedule in the same lab gives a professor rights there. One professor per lab avoids it. A professor still sees the full history of a student who has attended their class |

### B3. Attendance integrity and the shared key

| | |
|---|---|
| **Root cause** | The key in every exe could write attendance for anyone, in any class, at any time |
| **Lifecycle after this change** | **Sign-in:** the policy Lambda checks the PC against the station table and puts `lab`, `ws`, `cid`, `prof` in the signed token. **Check-in, heartbeat, check-out:** need that token; person, class, lab and PC come from it, and a request that disagrees is refused. **Time:** clamped between sign-in and now, so a late arrival cannot be written as on time. **Offline queue:** each row keeps its session token; `attendance_replay` verifies it and holds times inside its life, up to 14 days. **Retries:** `client_op_id` with a unique index, so a lost answer cannot add a row or close the first one. **Expiry:** a dead token is refused live; the queue closes the row instead |
| **Also fixed** | `attendance_close_stale` is staff-only with a 15-minute floor: it was open to the key with a floor of 5 minutes, equal to the heartbeat. Audit rows are now idempotent too, using their row hash (R-9) |
| **Files** | `aws/lambda/runa_audit_handler.py`, `aws/lambda/runa_policy_handler.py`, `electron/main.ts`, migration 012 |
| **Regression** | `aws/lambda/test_workflows.py` (`Workflow4Students`, `Workflow5Recovery`); PGlite on real Postgres; `scripts/validate_e2e.mjs` |
| **What this does and does not prove** | The key alone can no longer write attendance. **It does not verify identity.** A session still rests on a class code plus a typed identity matched to a roster, and the hostname is reported by the PC, so a modified client holding the key and a valid class code during class could sign in as a rostered student. Keep the manual reconciliation. Do not describe attendance as authenticated |

### B4. Shared-network sign-in throttling

| | |
|---|---|
| **Root cause** | One bucket per public address, shared by both labs and the administrator: 40 ordinary typing mistakes locked out everyone behind the campus NAT |
| **Correction** | Wrong codes count per lab behind the address (40), under an overall ceiling for the address (150). A wrong name on a **real** code counts only against that identity (8) and that code (60), never the lab. The administrator's attempts are separate: 5 per PC, 30 overall. Database failures return `server_error` and are never counted. The check is one query instead of one per bucket, and failures are written in one call |
| **Files** | `aws/lambda/runa_policy_handler.py`, `electron/main.ts`, `src/app/auth/loginMessages.ts` |
| **Regression** | `aws/lambda/test_workflows.py` (`SharedNetworkThrottling`, 8 tests, isolated). The production lockout was **not** triggered |
| **Limits** | Limits are set from reasoning, not field data. The hostname that splits the administrator's bucket is client-reported, so the overall limit of 30 is the real bound. That also means someone guessing 30 times can lock the administrator out for 10 minutes: sign in first, and keep a second bootstrap address |

### B5. AI endpoint authorization

| | |
|---|---|
| **Root cause** | The Lambda took `role` from the request body and accepted the shared key alone, so anyone with the key could read administrator knowledge-base content |
| **Correction** | The role comes from the signed session; a body role is ignored. No session means `sign_in_required`. Fixed rules now precede any client-sent system prompt, so a client can add to them but not replace them. The main process injects the session for `/ai-task`, and the page cannot. Tools and file permissions are unchanged |
| **Rollout** | Until `RUNA_TOKEN_SECRET` is set on the function, every caller is a student and never an administrator, so the code can deploy first |
| **Regression** | `aws/lambda/test_lambdas.py` (`AiTaskAuthTests`), `Workflow6Security`, `scripts/validate_e2e.mjs` |
| **Limits** | Prompt rules are not a security boundary. Real limits stay in the client's approval path |

## Phase C: operational issues

| Issue | Change | Regression | Limits |
|---|---|---|---|
| **C1 Kiosk and gate** | Unchanged and off. Protected actions do not depend on window state: every rule above is in the IPC or Lambda layer | Existing suites | Electron fullscreen is not Windows lockdown |
| **C2 URL governance** | Persistence awaited (H1). `delete_blocked_domain` now reports whether a row went away, and a removal that removed nothing is an error. **New:** POLICY has **Propose block**, through the same HIGH-risk approval. Stages: awaiting approval, rejected, saved, received by n of m PCs. **New:** PCs report the blocklist version they hold, with their existing station sync, at no added requests | `test_workflows.py` (`Stations`), `labStatus.test.mjs`, `test_lambdas.py` | Screens not observed live. "Received" is not "applied". Enforcement is reactive, from browser history, not network blocking. PCs fetch the list only while a student is signed in |
| **C3 Stations** | `station_set` no longer writes `last_seen_at`, and migration 012 removes the column default that also implied a check-in. A lost race for a label returns `label_in_use`, not a 500. **Cloned hostnames:** a different `MachineGuid` on an assigned station no longer overwrites it or counts as online; the row is flagged, and that PC's students get `station_conflict`. Release and reassign accepts replacement hardware and clears the flag | `test_workflows.py` (`Stations`, 9 tests) | No assignment is deleted. MachineGuid is PC-reported, and images that clone the GUID as well are not detected: check hostnames and GUIDs at Stage 0 |
| **C4 Startup** | The large gain is structural: removing the portable stage removes the roughly 705 MB unpack before every launch, and the wait for a second launch falls from 20 s to about 0.3 s. Added `signin_interactive` and the sidecar build to the log. Installed release on this PC, single run: Electron main 0.27 s, window 0.95 s, renderer 1.50 s, first cloud answer and interactive sign-in 2.28 s, sidecar and models 14.1 s (12.4 s on the second run). Station sync was not measured, since the placeholder key is refused. **The sidecar's 12–14 s was not improved:** I did not measure where it goes, and sign-in does not wait for it. Health stays honest: it reports degraded until the models load | `startup-timings.log`, `validate_production.mjs` | One development PC. No antivirus change was made or suggested |

## Phase D: AWS load

Details in [RUNA_AWS_CAPACITY_REPORT.md](RUNA_AWS_CAPACITY_REPORT.md).

| Change | Where |
|---|---|
| Identical reads share one request; answers reused for 3 s; forgotten on any write | `electron/cloudScheduler.ts` |
| At most 3 reads at once per PC, which flattens dashboard bursts | same |
| After a 429 that outlasts its retry, reads pause 15–120 s, growing and jittered. Writes and sign-ins are never held back | same |
| Reads retry once; writes keep three retries | `electron/main.ts` |
| Renderer polls: no overlap, ±10% drift, skip while hidden (14 sites) | `src/app/lib/visibility.ts` |
| Exam poll 15→20 s, jittered, no overlap. Dispatch 20→30 s. Approvals 10→15 s. COMMAND audit 15→30 s | `examMode.ts`, `main.ts`, panels |
| Sign-in: one throttle query. Check-in: 2 database calls instead of 3 | Lambdas |
| Assistant: cloud capacity reported apart from AI failure | `python-service/service.py` |

No SQS or infrastructure change was made.

## Dependencies

`npm audit --omit=dev`: **0 vulnerabilities**, after `follow-redirects` 1.16.0→1.16.2 and `fast-uri` 3.1.8→3.1.9 (R-18 closed). Build tooling still reports 10 advisories (6 moderate, 4 high) in dev dependencies, which are not in the package. They were not changed, because the available fixes are breaking

## Open items

| ID | Item | Handling |
|---|---|---|
| R-2 | Same-lab schedule overlap | One professor per lab |
| R-3 | Local store unencrypted on a shared account | Disclose; ICTC decides on profiles |
| R-10 | Rollback builds are weaker, and need the old Lambdas too | Finish a session only |
| R-11 | Google sign-in behind the gate | Gate off; Google dormant |
| R-12 | Raw codes on some screens | Cosmetic |
| R-13 | History enforcement gaps | Observe |
| R-19 | Unsigned exe | ICTC decides |
| New | Heartbeats do not reopen a session closed by the 20-minute stale sweep | Runbook: sign in again |
| R-20 | An `ok: false` answer with HTTP 200 counts as delivered, so rc.2 on the **old** Lambdas loses attendance silently | Deploy the cloud first. Fix in the next build |
| New | Audit chain limits from B-4 unchanged | Keep the narrowed claim |
