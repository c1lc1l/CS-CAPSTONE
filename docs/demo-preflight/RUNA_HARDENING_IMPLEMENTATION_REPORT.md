# RUNA hardening implementation report (two-lab pilot preparation)

| Item | Value |
|---|---|
| Date | 2026-11-06 (+08:00) |
| Branch | `pilot/2lab-hardening`, created from `main` at `0f348aa`. **Nothing is committed or pushed.** |
| Pre-existing work | The two uncommitted deletions of the "Agentic RPA Thesis Rationale" `.md` files and the untracked PDFs and `handoff-runa.md` are carried unchanged. |
| Deployments | None. No Lambda deploy, no Supabase change, no AWS call except a failed identity check (session expired), no change to any lab PC. |
| Release artifacts | `release/` is untouched. No `build:win` or `build:sidecar` was run. The known-good exe (2026-10-15, SHA-256 `32f705b425ea96ff…`) is unchanged. |

> **Update, 2026-11-06:** this report records the first hardening pass only. Current status, including B-1 to B-4 and the later H4, H5 and H9 fixes, is in [RUNA_RELEASE_GATE_REPORT.md](RUNA_RELEASE_GATE_REPORT.md). Test counts below are from that first pass and are out of date. **H6 must ship with a rebuilt sidecar. H2 is not cleared for gate use.**

## 1. Summary

| # | Confirmed defect | Fix | Layer | Regression test | Needs a new build? | Needs a deploy? |
|---|---|---|---|---|---|---|
| H1 | An approved block reported "Blocklist enforced" before the cloud write. A failed write (timeout, `server_busy`, refusal) left only a console line, so no student PC ever enforced it. | `executeAction` now awaits `persistBlockedDomain`. On failure it returns `hard_failed` ("Blocklist NOT saved to the cloud …"), and the local cache is written only after cloud success. | Electron main | `electron/blocklistPersist.test.mjs` (10) | **Yes** (exe) | No |
| H2 | The sign-in gate could be hidden with the title-bar minimise or X and never came back. The usual `locked → fail_open` transition wrote no `gate_fail_open` audit row. | `window:minimize` is ignored while the gate is locked. `close` under the gate no longer minimises. A minimised or hidden locked gate is restored on the 5 s tick. The fail-open is logged on entry from either branch (`failOpenStarted`). | Electron main | `electron/sessionPolicy.test.mjs` (+4, 13 total) | **Yes** | No |
| H3 | On-PC Settings "Kiosk mode" and "Start with Windows" checkboxes changed nothing (main ignores those keys) but toasted success. | Made read-only, with "Set per PC by an administrator in STATIONS". | Renderer | Typecheck only (no React test harness). Main's refusal is unchanged. | **Yes** | No |
| H4 | Assigning a PC stamped `last_seen_at`, so a switched-off PC showed "online" for up to 5 min. Release had no confirmation. Toasts promised "about a minute" for a 120 s sync. | New `stationConnectivity()` (`online`/`offline`/`pending_sync`) keeps connectivity apart from assignment. STATIONS shows **pending sync** until the PC checks in after the assignment. The MONITORING grid no longer counts an unconfirmed PC as powered on. Release asks for confirmation. Texts say about 2 minutes. | Renderer | `src/app/lib/labStatus.test.mjs` (+4, 13 total) | **Yes** | No. Works with the **deployed** Lambda |
| H5 | The security-service badge said "OK" when `/health` answered even if both threat models failed to load. | `badgeState()`: OK only with both models loaded; otherwise **degraded (models not loaded)**. | Renderer | `src/app/lib/sidecarHealth.test.mjs` (3) | **Yes** | No |
| H6 | History enforcement (a) read the last 50 visits with no time bound, so a visit made before sign-in, possibly by another person on the shared Windows profile, killed the signed-in student's browser and was audited under their name; (b) de-duplicated hits by host for the whole session, so a second visit to the same blocked site was never acted on. | The sidecar accepts `sinceMs` and filters visits by time, with per-browser epoch conversion. The controller starts the bound at sign-in and moves it past each hit (`nextHistorySince`). | Sidecar + Electron | `python-service/test_browser_history.py` (+4, 11 total), `electron/historyBound.test.mjs` (7) | **Yes** (exe **and** sidecar) | No |
| H7 | A professor could create or move a class into any lab, which grants exam-mode control, visitor codes and a join code in another professor's lab. | `_guard_class_upsert`: a professor may create or move a class only into a lab where they already have one. Refused with `lab_not_assigned`; admins are unaffected. | **Audit Lambda** | `aws/lambda/test_lambdas.py` (+5, 183 total) | No | **Yes. Not deployed; needs approval.** |
| H8 | No startup timing data existed for slow PCs. | Local `startup-timings.log` in the app's userData folder. Stages: `main_loaded`, `app_ready`, `window_created`, `renderer_loaded`, `sidecar_ready` (with model flags), `cloud_first_answer` (HTTP status), `station_synced`. No user data. | Electron main | `electron/startupTimings.test.mjs` (5) | **Yes** | No |
| H9 | Staff toasts showed the raw `server_busy` code after 429 retries ran out. | Friendly message in the `FRIENDLY` map. **Reaches `cloudOp` handlers only; incomplete.** | Electron main | None | **Yes** | No |

**Changed on purpose, nothing else:**
- No polling interval was changed.
- No authentication or throttling rule was weakened.
- No approval, audit-chain or authorization logic was altered.

## 2. Files changed

**Modified:**
- `electron/main.ts`
- `electron/auth/sessionPolicy.ts`
- `electron/enforcement/studentRuntimeEnforcement.ts`
- `python-service/enforcement/chrome_history.py`
- `python-service/service.py`
- `src/app/components/AdminStationsPanel.tsx`
- `src/app/components/PythonServiceBadge.tsx`
- `src/app/components/StationSettings.tsx`
- `src/app/lib/labStatus.ts`
- `aws/lambda/runa_audit_handler.py`
- `scripts/run_tests.mjs`
- tests: `electron/sessionPolicy.test.mjs`, `src/app/lib/labStatus.test.mjs`, `python-service/test_browser_history.py`, `aws/lambda/test_lambdas.py`

**New:**
- `electron/blocklistPersist.ts` + `.test.mjs`
- `electron/startupTimings.ts` + `.test.mjs`
- `electron/historyBound.test.mjs`
- `src/app/lib/sidecarHealth.ts` + `.test.mjs`

**Size:** 15 tracked files, +327 / −103, plus 7 new files.

### Key locations (working tree)

| Fix | Location |
|---|---|
| H1 | `electron/main.ts:1495` (`await persistBlockedDomain`) |
| H2 | `applyGate` `:2241`; `window:minimize` `:2954`; `close` `:1967` |
| H4 | `src/app/lib/labStatus.ts:33`; Release confirm `AdminStationsPanel.tsx:86` |
| H6 | `chrome_history.py:57,65,71`; `service.py:468`; `studentRuntimeEnforcement.ts:137` |
| H7 | `runa_audit_handler.py:1242-1257` |
| H8 | `electron/main.ts:366-392` |
| H9 | `electron/main.ts:2709` |

## 3. Commands executed and results

All runs were on the developer PC (Windows 10 Pro 19045, Node v22.19.0, Python 3.13.7). **Every cloud call in every suite is mocked.** The Lambda tests replace `_http_json`; the SQL suite uses local PGlite. No lab PC was involved.

| When (+08:00) | Command | Result | Writes |
|---|---|---|---|
| 03:01:31–03:02:08 | `npm test` (baseline, before any change) | **38/38 suites passed**; Lambda 178 tests | Rewrites `dist-electron/` (git-ignored) |
| during work | `npm run build:electron` + single suites | All new suites pass (counts in section 1) | `dist-electron/` |
| during work | `python -m unittest test_browser_history.py` | 11 tests OK | none |
| during work | `python aws/lambda/test_lambdas.py` | **183 tests OK** | none |
| during work | `npx tsc -p tsconfig.json --noEmit` | **0 errors** (renderer typecheck) | none |
| 03:35:32–03:36:03 | `npm test` (after all fixes except H9) | **42/42 suites passed** | `dist-electron/` |
| after H9 | `npm run build:electron` + blocklistPersist, sessionPolicy, startupTimings, historyBound, approvalDecision, integrity | 10, 13, 5, 7, 19, 7 passed; 0 failed | `dist-electron/` |
| 03:36:54–03:37:22 | `npm test` (final, after every code change) | **42/42 suites passed**. Lambda 183, sidecar token 5, browser history 11, field evaluation 16, plus 38 Node suites. Exit 0. | `dist-electron/` |
| 03:2x | `aws sts get-caller-identity --profile Marika` | **"Your session has expired"**. No other AWS call made. | none |

**How each test shows the defect:**
- **Source checks** (H1, H2, H6) assert the exact code patterns. The old code fails them: `void upsertBlockedDomainRemote`, the log inside the unchanged-state branch, and `lastChromeKeys`.
- **Logic tests** (H4, H5, H6, H7) feed the inputs that produced the wrong output before.

## 4. Deployment implications

1. **H1–H6, H8, H9 need a new exe**, and H6 **requires** `npm run build:sidecar` first: `npm run build:win` does not rebuild the sidecar, and the mismatch is harmful (release-gate report, B-1). Use the procedure in that report. They need a new SHA-256 on every PC. Nothing was built.
2. **H7 needs a redeploy of `runa_audit_handler`.** Until then the live Lambda allows the cross-lab class creation. Operational mitigation for the pilot:
   - the administrator creates both classes;
   - professors are told not to create classes;
   - the admin checks CLASSES for unexpected classes before each stage.
3. **Existing undeployed Lambda changes** T-18 (approvals) and T-21 (audit privacy) are still undeployed. Deploying `runa_audit_handler` for H7 would also ship T-21. Review both together.
4. **The packaged exe and the repository already differ** (the exe predates 8 commits). A build from this branch would be the first exe that contains the Oct 27 approval-safety fixes. Treat it as a **release candidate**: one smoke test on one lab PC before any pilot stage, per the protocol (Stage 0).
5. **If the pilot happens before an RC can be built and smoke-tested,** the 2026-10-15 exe is the only alternative, but it lacks the Oct 27 approval protections as well as H1–H9. Use it only under the limits in the release-gate report (section 5, rollback), and record which build every result came from.

## 5. Confirmed but not fixed (approval or larger change needed)

| # | Finding | Why not fixed now | Mitigation for the pilot |
|---|---|---|---|
| N1 | **Sign-in failure throttle is per public IP.** 40 per 10 min (`runa_policy_handler.py:26`). Admin sign-in shares it (`:770`). Failures from one lab can block the other lab and the admin if both sit behind one NAT. | Authentication change plus Lambda deploy. Must not weaken brute-force protection without review. | Admin signs in first (10 h token). Codes on the board. Rosters pre-imported. Staged sign-in. Pause on `too_many_attempts`. Proposal in the readiness audit section 6. |
| N2 | **`attendance_check_in/out/touch` accept the shared-key (`system`) role for any student email**, and the `classId` is not checked against the session. Anyone who extracts the key from the exe could forge attendance. | Needs a server-side redesign of the offline replay path. | Disclose as a limitation. Cross-check pilot attendance against the manual roster. |
| N3 | **`class_list` is not scoped for professors:** class metadata of every lab is visible (codes are blanked). `roster_replace` lets a professor add any student to widen `audit_for_users`. | Lambda changes; low pilot impact. | Admin imports rosters. Disclose. |
| N4 | **The AI Lambda takes the role from the request body** (`runa_ai_task_handler.py:249`). Anyone with the key can request admin knowledge-base chunks. | Lambda change. | Disclose. The knowledge base holds no personal data. |
| N5 | **Audit inserts have no idempotency key.** A committed insert whose reply timed out is replayed as a duplicate. | Schema plus client change. | Treat duplicate audit rows as a known artifact in analysis. |
| N6 | **Admin dashboard bursts.** MONITORING fires about 7–9 calls together every 15 s; COMMAND fires 6 in parallel every 30 s. `ApprovalsQueue` polls every 10 s with no in-flight guard. | Changing polling before a pilot is unvalidated. | The admin parks on STATIONS or minimises between observations (hidden pages stop polling). |
| N7 | **Exam-mode poll is not jittered and has no in-flight guard** (`electron/enforcement/examMode.ts:229-232`). | Same. | Staggered sign-in de-synchronises it naturally. |
| N8 | **`station_set` still writes `last_seen_at` on the server.** | The display is fixed client-side (H4). A Lambda change would add more undeployed drift. | H4. |
| N9 | **`classes:upsert` does not map errors,** so a refused professor sees the raw `lab_not_assigned`. | Cosmetic. | Brief the professors. |
| N10 | **No OS-level lockdown.** Electron kiosk is a window mode only. | Out of scope; ICTC. | Kiosk and gate stay **off** for the pilot. |

## 6. Risks requiring approval

1. Committing this branch, and building and distributing a release candidate from it.
2. Deploying `runa_audit_handler` (H7, which also ships T-21) and, separately, `runa_approvals_handler` (T-18).
3. Any change to sign-in throttling (N1).
4. Any live blocklist entry, even a test domain: the list is global to all labs.
5. Re-authenticating AWS profile `Marika` to read the quota and CloudWatch (read-only, owner-operated).
