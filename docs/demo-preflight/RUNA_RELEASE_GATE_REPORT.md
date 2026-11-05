# RUNA release-gate report: two-laboratory pilot

| Item | Value |
|---|---|
| Date | 2026-11-06 (+08:00); updated after the B-1 to B-4 remediation |
| Reviewed | Branch `pilot/2lab-hardening` at `0f348aa` plus uncommitted work (H1–H9, B-1 to B-4) |
| Not done | **No commit, push, deploy, RUNA build, distribution or live change** |

## Decision: **READY FOR RELEASE-CANDIDATE BUILD**

All four blockers are fixed in source and pass every check possible on a development PC, and the build pipeline can no longer package a stale sidecar. Nothing technical stands between this tree and an RC build except approval to commit it.

**This is not approval to run on lab PCs.** B-2 still needs the packaged RUNA check, and no laboratory or deployed-cloud evidence exists. Those steps need a build, so they come after it (section 8).

## 1. Evidence categories

No item here is "fully verified" until it has packaged, laboratory and cloud evidence.

| Category | Meaning | State |
|---|---|---|
| Source inspection | Code read; source-pattern tests | Done |
| Unit tests | Isolated logic, cloud mocked | Pass |
| Mocked integration | Real compiled `main.js` and IPC handlers; fake Electron shell and cloud; real sidecar for H6 and H8 | Pass; now in the repository and in `npm test` |
| Real Electron, unpackaged | Real binary, window, `electron-store` and `main.js`; cloud unreachable | Pass, B-2 only |
| Packaged test app | Real portable exe of a **throwaway app with no RUNA code** | Pass, wrapper behaviour only |
| Packaged RUNA | The real RC exe | **None. No RC exists** |
| Laboratory PC | Observed on a lab PC | **None** |
| Live cloud | Observed against AWS or Supabase | **None.** AWS session for profile `Marika` expired when last checked |

## 2. Blockers

### B-2: a second launch ended the running student's session

| | |
|---|---|
| **Root cause** | Two separate causes. **(a)** `requestSingleInstanceLock()` ran at the bottom of `main.ts`, and the loser called `app.quit()`, which fires `before-quit`, whose cleanup ran against the shared store. **(b) Found this pass, only visible in a packaged build:** the portable wrapper unpacks to one fixed `%TEMP%` folder per build and begins with `RMDir /r`. On a real packaged test app a second launch deleted files from the running copy, then failed with exit `0x80000003`, **before Electron's lock was ever reached** |
| **Affected files** | `electron/main.ts`, `electron/singleInstance.ts` (new), `package.json` |
| **Fix** | Lock taken first, before the environment, the store or any handler. The loser calls `app.exit(0)`, which ends the process at once and skips `before-quit` (confirmed on Electron 44). `before-quit` also refuses to run in a non-primary instance. `second-instance` restores, shows and focuses the window. `build.portable.unpackDirName: true` gives each launch its own folder |
| **Tests** | `electron/integration/lifecycle.test.mjs` (9): all seven required scenarios using a real separate process over the same store file. `electron/integration/realElectron.test.mjs` (4) |
| **Results** | 9/9 and 4/4 pass. **Mutation check:** restoring `app.quit()` and removing the guard makes 4 tests fail. Packaged test app, default setting: running copy lost a file for about 16 s, no lock reached, exit `0x80000003`. With `unpackDirName: true`: nothing lost, `second-instance` delivered, exit 0 in 6 s |
| **Remaining limits** | **Not yet proven on packaged RUNA** (smoke test 9). A second launch still unpacks the whole app before exiting, so it costs time and disk and takes longer on slow PCs. If the app is ended by force, its private temp folder stays behind. A launch during the moments the primary is shutting down exits silently; launching again works |
| **Deployment** | New exe required. No cloud change |

### B-3: IPC handlers exposed locally stored records

| | |
|---|---|
| **Root cause** | Handlers had no session check, and on any cloud refusal they fell back to everything on the PC. **Worse than first reported:** a signed-in *student* calling `attendance:list` got every student's local rows, because the cloud's refusal triggered the fallback. A professor could read an unrelated class the same way, and the `agent:list-*` fallback returned a queue possibly cached by an administrator |
| **Affected files** | `electron/recordAccess.ts` (new), `electron/main.ts` |
| **Fix** | `recordReader()` takes identity only from the stored session and refuses missing, malformed or expired ones. Rules below |
| **Tests** | `electron/recordAccess.test.mjs` (6), `electron/integration/records.test.mjs` (12): all nine required cases |
| **Results** | 6/6, 12/12. The test first proves the records are still on the PC, so a refusal shows the guard working. **Mutation check:** weakening the guard makes 2 tests fail |
| **Remaining limits** | **The guard protects the app, not the file.** The local store is plain JSON on a shared Windows account (R-3). `attendance:checkOut` has no session check; it is a write, not a listing, so it was left for now (R-5). `python:call` also has no session check, but it returns no stored records |
| **Deployment** | New exe required. No cloud change |

| Handler | No/expired session | Student | Professor | Administrator |
|---|---|---|---|---|
| `audit:list` | Refused | Own rows | Empty (their view is risk bands) | All |
| `attendance:list` | Refused | **Refused** (no such workflow; cloud refuses too) | Own class only; local rows only after the cloud proves ownership; error, not cache, when the cloud fails | All, including offline fallback |
| `agent:list-all`, `-pending`, `-history` | Refused | Own | Own | All |
| `classes:list` | Refused | Allowed (check-in needs it; codes never cached) | Allowed | Allowed |
| `audit:verify-integrity`, `security:list-quarantined-usb` | Refused | Refused | Refused | Allowed |

### B-4: audit hash chain accepted records with missing hashes

| | |
|---|---|
| **Root cause** | A row with no `rowHash` reset the verifier to "anchor here", and a missing `prevHash` defaulted to genesis, so stripping hashes hid edits and deletions |
| **Affected files** | `electron/auditChain.ts`, `electron/main.ts` |
| **Fix** | Every row must have well-formed `rowHash` and `prevHash`; there is no re-anchoring. New check: trimming only happens above 500 rows, so a log **under** the limit that doesn't start at genesis has lost its oldest rows by other means. Limit confirmed unchanged at 500 in git history |
| **Migration and retention** | No migration added and no record touched. Pre-chain logs were already moved aside to `auditLogLegacy` by the existing upgrade step, which is in the Oct 15 code. Privacy erasure does not rewrite the local chain (L-19) |
| **Tests** | `electron/auditChain.test.mjs` (26), `electron/integration/audit.test.mjs` (4): all ten required cases, including a real 520-write retention run |
| **Results** | 26/26, 4/4. Real handler rejected edit, stripped hash, stripped both, interior delete plus strip, oldest rows deleted, and reorder. No false alarm at the real 500-row window |
| **Remaining limits** | **The chain is unkeyed SHA-256 with no external anchor. It cannot detect a complete rewrite with recomputed hashes, or rows cut from the end, and a full 500-row window cannot be told from one with its oldest rows trimmed by a rewrite.** Both are written as `KNOWN LIMIT` tests. Keep the narrowed thesis claim (D-3 option B). Closing this needs a keyed or externally anchored design, a separate architectural change requiring approval: for example a periodic head hash stored in the cloud |
| **Deployment** | New exe required. First verification on an existing PC uses the stricter rules; a PC with a tampered log will now report it |

### B-1: stale sidecar

| | |
|---|---|
| **Root cause** | `npm run build:win` never rebuilt the sidecar, and nothing compared it with the source |
| **Affected files** | `package.json`, `python-service/build_sidecar.py`, `python-service/verify_sidecar.py` (new), `scripts/release_manifest.mjs` (new) |
| **Fix** | `build:win` now runs: source-committed check → config check → **rebuild sidecar → verify sidecar** → build → package to `release/rc` → **verify package** → manifest. Any failure stops it. `BUILD_INFO.json` is written beside the exe with git revision, a fingerprint of sources and models, and the exe hash |
| **Proof, without file dates** | Identity: fingerprint and exe hash. Behaviour: the exe is run against a throwaway profile and must honour `sinceMs` and return `visitedAtMs`. Health: both models load. After packaging: packaged `service.exe`, `BUILD_INFO.json` and `main.js` must be byte-identical to what was verified |
| **Tests** | `python-service/test_verify_sidecar.py` (12), `scripts/release_manifest.test.mjs` (8) |
| **Results** | 12/12, 8/8. **Real Oct 15 sidecar: refused** (exit 1). **Real freshly frozen sidecar: all 9 checks pass** (exit 0). Same exe with a changed fingerprint: refused. `release:preflight` on this tree: refused, correctly, because it is uncommitted |
| **Remaining limits** | The full `build:win` has **not been run**. There is no runtime version handshake: the build is the only guard, so never copy a sidecar in by hand (R-14). Packaging is verified by bytes, not by running the packaged exe |
| **Deployment** | Build tooling only. `release/rc` keeps the rollback exe safe from overwriting |

## 3. H1–H9 status

| ID | Status | Change this pass |
|---|---|---|
| H1 URL save failure | Pass in mocked integration | Now a repo test |
| H2 Gate | Pass in mocked integration; **not cleared for gate use** (R-11) | Now a repo test |
| H3 Disabled settings | Pass in mocked integration | Now a repo test |
| H4 Station status | **Fixed:** Last Seen shows "not confirmed" until the PC checks in | Source-pattern and logic tests only; screen not observed. *Pending sync* still never times out, by design |
| H5 Model health | **Fixed:** COMMAND shows `DEGRADED`, same rule as the badge | Logic test; screen not observed |
| H6 Browser history | Pass in mocked integration with the real sidecar; gaps in R-13 | Now a repo test |
| H7 Class restriction | **Source only, not deployed** | `lab_not_assigned` now has a readable message |
| H8 Startup log | Pass in mocked integration | Second launch no longer adds a stray line |
| H9 Busy messages | **Fixed for station, class and roster operations**, with the Electron prefix removed in those screens | Mocked integration, 8 channels. Other screens remain (R-12) |

## 4. Test record (all rerun on the final code)

Windows 10 Pro 19045 (development PC, **not** a lab PC), Node 22.19.0, Python 3.13.7. Cloud mocked throughout. `npm test` and `build:electron` rewrite git-ignored `dist-electron/`.

| When | Command | Result |
|---|---|---|
| 04:46:10–04:47:58 | `npm test` | **50/50 suites, exit 0.** 404 Node and 227 Python cases passed, 0 failed, 0 skipped (Lambda 183, browser history 11, sidecar gate 12, sidecar token 5, field evaluation 16) |
| 04:47:58 | `npm run test:electron` | **4/4** on real Electron 44.7.2 |
| after | `npx tsc -p tsconfig.json --noEmit` | 0 errors |
| after | `npx vite build --outDir <scratch>` | Built; `dist/` untouched |
| after | `npm run verify:sidecar` (repository sidecar) | **Exit 1, as intended:** it is the Oct 15 sidecar. `build:win` rebuilds it |
| after | `python python-service/verify_sidecar.py <fresh frozen build>` | 9/9, exit 0 (scratch folder, earlier in the pass) |
| after | `npm run release:preflight` | **Exit 1, as intended:** source is uncommitted |

`release/PCU Lab Portal 1.0.0.exe` (`32f705b425ea96ff…`) and `python-service/service/` are unchanged. HEAD is still `0f348aa`. A throwaway portable test app was built in the scratch folder only; it contains no RUNA code or secrets.

The earlier harness was reviewed and moved to `electron/integration/`, with no machine paths, identifiers or embedded URLs. Its previous results are not reused above. See [README](../../electron/integration/README.md).

## 5. Outstanding risks

| ID | Risk | State | Pilot handling |
|---|---|---|---|
| R-1 | Cross-lab class creation | Fixed in source; **live until the audit Lambda is deployed** | Administrator creates all classes; check CLASSES before each stage |
| R-2 | Same-lab schedule overlap gives a professor rights over a colleague's slot | Open | One professor per lab avoids it |
| R-3 | Local store unencrypted on a shared Windows account | Open | Disclose; ICTC decides on per-user profiles |
| R-4 | `IS_DEV` trusts `NODE_ENV`, and a `.env` beside the exe loads first. Read in source; not tested packaged | Open | Keep the exe in a folder students cannot write, if possible; check in the smoke test |
| R-5 | The shared key can write attendance for any student; `attendance:checkOut` has no session check | Open | Reconcile against the manual roster |
| R-6 | Per-IP sign-in throttle shared by labs and the administrator | Open | Administrator signs in first; staged sign-in; record public IPs |
| R-7 | Professor `class_list` unscoped; `roster_replace` can widen audit visibility | Open | Administrator imports rosters; disclose |
| R-8 | AI Lambda takes the role from the request body | Open | Knowledge base holds no personal data; disclose |
| R-9 | Audit inserts have no idempotency key | Open | Treat duplicates as an artifact in analysis |
| R-10 | **Rollback exe is weaker.** The Oct 15 exe lacks the approval protections and has B-2, B-3 and the portable hazard | Known | Finish a session only (section 7) |
| R-11 | Google sign-in cannot complete behind the gate | Open | Gate off; Google dormant |
| R-12 | Raw codes and the IPC prefix remain in exam mode, calendar, codes and visitor screens | Open, cosmetic | Accept for the pilot |
| R-13 | History enforcement gaps: same host in two browsers in one pass reports one; a Firefox visit still in its WAL can be skipped; Chrome session restore after a kill may close it again | Open | Observe in the supervised test |
| R-14 | No runtime check that sidecar and app match | Open | Build pipeline only; never hand-copy a sidecar |
| R-15 | After H7 deploys, a professor's "New class" fails, and moving a class between labs is one-way | Open, cosmetic | Professors do not create classes |

## 6. Chapter IV traceability

See [RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md](RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md), using Tables 4.1 and 4.2.

| Coverage | FRs |
|---|---|
| Tested | FR-01, 03, 04, 18, 20, 22 |
| Partial | FR-02, 05, 06, 10, 13, 14, 17, 21, 23, 24 |
| Not tested | FR-08, 11, 12, 15, 16, 19 |
| Unsupported | FR-07, 09 |

**Open item:** the repository manuscript stops at Chapter III, so each row still needs checking against the draft wording, especially FR-06, FR-23 and FR-24. No research method or sampling was changed.

## 7. Rollback

1. Stop RUNA on the PC, signing out first.
2. Copy the 2026-10-15 exe from `C:\Runa-Releases\1.0.0-2026-10-15` or GitHub release `v1.0.0`, and check SHA-256 `32f705b425ea96ff810d505474ea74cb876ba95f829a22e33bd0cb91785fae27`.
3. Remove the RC exe. No cloud change is needed.
4. Note the time and reason; never mix builds in one stage.

**Rollback restores a working app, not a safer one (R-10).** While on it: no HITL approvals on student PCs, no blocklist changes, and **no second launch**, because B-2 and the portable hazard both apply. Use it to finish a session, not to start an evaluation.

## 8. Remaining steps, in order

### Step 1: Researcher approval
Confirm the commit and RC build, the stop thresholds in the protocol, and the single supervised blocklist test (the list is global to all labs).

### Step 2: Build Electron and the Python sidecar (needs approval to commit)

Commit **source paths only**. The thesis `.md` deletions, PDFs and `handoff-runa.md` must stay out, so never use `git add -A`:

```powershell
git add aws/lambda docs/DEPLOYMENT_CHECKLIST.md docs/demo-preflight electron package.json python-service/build_sidecar.py python-service/enforcement python-service/service.py python-service/test_browser_history.py python-service/test_verify_sidecar.py python-service/verify_sidecar.py scripts src
git status --short          # check before committing
git commit                  # message as approved

New-Item -ItemType Directory -Force C:\Runa-Releases\1.0.0-2026-10-15
Copy-Item "release\PCU Lab Portal 1.0.0.exe", release\SHA256SUMS.txt C:\Runa-Releases\1.0.0-2026-10-15\

npm ci
npm test
npm run test:electron
npm run build:win           # stops at any failed gate; output in release\rc
```

`build:win` needs network for `pip`, and possibly to download the Electron 44 binary. **It has not been run for RUNA, so expect to confirm the `electron-builder` flags on the first run.** `runa.config.json` must hold the live key; only the smoke test proves that.

### Step 3: Generate the SHA-256 manifest
`build:win` does this last. `release\rc` then holds `release-manifest.json` and `SHA256SUMS.txt`, with the git commit, sidecar build identity, hashes of the exe, `app.asar` and `service.exe`, tool versions, and LF-normalised Lambda source hashes. It holds no secrets, but **the exe carries the shared key: never share it publicly**.

### Step 4: Packaged smoke test (one authorized lab PC; contacts the live cloud and registers that PC)

| # | Check | Pass |
|---|---|---|
| 1 | `Get-FileHash` on the PC | Matches the manifest |
| 2 | First launch, stopwatch | Window appears; record seconds |
| 3 | Badge and COMMAND row | **OK / ONLINE**, not degraded |
| 4 | `startup-timings.log` | In `%APPDATA%\pcu-lab-portal` (expected; confirm); all stages; no personal data |
| 5 | Admin sign-in; SETUP | Works; no red banner. Proves the built-in key matches |
| 6 | STATIONS: assign this PC | *Pending sync*, Last Seen "not confirmed", then online within about 2.5 min |
| 7 | Professor sign-in | Sees only that class |
| 8 | Student sign-in | Correct lab and PC; check-in reaches the professor |
| 9 | **B-2: minimise, then double-click the exe while signed in** | Student stays signed in; window comes forward; no logout row; attendance stays open; app keeps working afterwards, including a sidecar restart |
| 10 | **B-2: double-click the exe three times quickly** | As 9; no error dialog; no extra windows |
| 11 | Assistant, one question | Real answer, not the offline fallback |
| 12 | Sign out, then launch again | Time-out recorded; launches normally |
| 13 | AUDIT → VERIFY INTEGRITY | Intact |
| 14 | Quit from the tray while signed in | Signs out; attendance closes |
| 15 | Supervised block only, if approved: old history entry for the blocked domain | Browser **not** closed |

Any failure stops the rollout. B-2 is only resolved once 9 and 10 pass.

### Step 5: Verify AWS capacity (owner, read-only)

| # | Check | Expected |
|---|---|---|
| 1 | `aws login --profile Marika`. Never the default profile | Session valid |
| 2 | `aws service-quotas get-service-quota --service-code lambda --quota-code L-B99A9384 --profile Marika --region ap-southeast-1`; `aws lambda get-account-settings …` | Record the value; last recorded 10 |
| 3 | `node scripts/check_live_readiness.mjs` | Audit and approvals will differ (T-18, T-21, H7 undeployed). The compare is byte-exact, so compare LF-normalised against the manifest's Lambda hashes and `6b9da54` to learn what is really live |
| 4 | CloudWatch per stage: `Throttles`, `ConcurrentExecutions`, `Duration`, `Errors` | Required before Stage 3 |
| 5 | Supabase RLS query; SETUP migrations; plan limits | No gaps |

**Deployments** (separate approval; not needed before Stage 1 under the administrator-created rule):

| Change | Lambda | State | Needed for the pilot? |
|---|---|---|---|
| T-18 one decision per request | approvals | Committed, not deployed | No with one administrator |
| T-21 privacy coverage | audit | Committed, not deployed | Before any privacy erase |
| H7 lab guard | audit | Uncommitted, not deployed | Before professors create classes. Ships with T-21 |

### Step 6: Obtain adviser and ICTC authorization

| Who | Decision |
|---|---|
| **Adviser** | Two-lab scope with one-lab fallback in place of four labs; the narrowed audit-integrity claim; accepting open items as disclosed limitations; the ClamAV position (FR-07, FR-08, FR-09) |
| **ICTC** | Lab access and exe installation; folder permissions (R-4); per-user profiles (R-3); private-browsing policy; network allowance; any antivirus exclusion; whether both labs share a public IP |
| **Researcher** | Stop thresholds; participant consent; instruments and any SUS use; treatment of duplicate audit rows |

### Step 7: Begin the two-laboratory canary

**GO for Stage 1 only when all are true:** RC built from a commit with a complete manifest; smoke test passed including 9 and 10; both labs within 08–12; every PC's hash and hostname checked; administrator-created classes and rosters ready; kiosk and gate off; authorizations recorded.

| Stage | Size | Condition |
|---|---|---|
| 1 Canary | 1–2 student PCs per lab | As above |
| 2 Small pilot | About 10 student PCs in total | Canaries complete sign-in, attendance, professor view, administrator view and sign-out, matching the manual record |
| 3 Target | Up to about 20 | Stage 2 stable **and** live quota and CloudWatch metrics read. Stays closed while capacity is unknown |

Staffing: one administrator in total, one professor per laboratory. Assistant use supervised and staggered.

**NO-GO or stop:** hash mismatch; any unexplained browser closure, or one that repeats; a session ending by itself; any wrong-lab or wrong-class attendance; `too_many_attempts` for valid users; sustained throttling; loss of administrator visibility of a lab; any cross-class data exposure.

**One-laboratory fallback:** use it when only one lab is available, one lab fails its canary twice, the labs share an uncontrollable throttle problem, or only one professor is available. Same Stage 1 gate; 1–2 canaries, then 5, then up to 10 while the Stage 2 criteria hold. Report it as a single-laboratory functional evaluation, with no evidence for separation between labs. **Do not fall back** for build, identity or attendance-integrity failures, which would affect one lab equally.
