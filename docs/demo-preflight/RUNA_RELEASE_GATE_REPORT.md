# RUNA release-gate report: two-laboratory pilot

| Item | Value |
|---|---|
| Date | 2026-11-06 (+08:00), updated for 1.0.1-rc.2 |
| Branch | `main`. Source and documents only: the installer holds the shared key and is **not** in git. It is on the private prerelease `v1.0.1-rc.2` |
| Release | 1.0.1-rc.2 from commit `ac0211ee5e410e7635c4daf0014fe5b12912310f` |
| Artifact | `release/rc-1.0.1-rc.2/PCU Lab Portal Setup 1.0.1-rc.2.exe`, 221,236,048 bytes |
| SHA-256 | `df12f7fa86c14126712961bf265bbead026d9f0962109299fd3bc8a0d37c100f` |
| Packaging | Per-user NSIS installer. No administrator rights; installs under `%LOCALAPPDATA%\Programs`. Test build beside it in `release/harness-1.0.1-rc.2`: **never distribute it** |
| Sidecar identity | Fingerprint `66d126b9a81ce8021bd789ffbc637263b5df0ebf8fe0f4fcd7d7c224d39fce6d`; `service.exe` SHA-256 `bc4f6baff2c9831106faaf96e4a29339c130695fdc4ae302dede494924a16f9a` |
| `app.asar` SHA-256 | `beb7d798bccdf390b6dcfa5049cfc12cae11194049e2811594daf8fc95856f64` |
| Rollback | rc.1 `fdd775b0016534da4a2dbcd65208c5f62306231ac6fec8818d5fd3685884f20a` in `C:\Runa-Releases\1.0.1-rc.1\` and `release/rc/`; 1.0.0 `32f705b425ea96ff810d505474ea74cb876ba95f829a22e33bd0cb91785fae27` in `C:\Runa-Releases\1.0.0-2026-10-15\`. Both hashes re-checked. **Either one also needs the earlier Lambdas** |
| Done since the build | Cloud steps 1 to 5a deployed 2026-11-06; installer on the private prerelease |
| Not done | Step 5b, rc.2 installation on lab PCs, and the deployed behaviour checks on a real PC |

## Decision: **ENGINEERING READY — AWAITING AUTHORIZED FIELD VALIDATION**

Local implementation, packaging and reproducible tests are complete. **RUNA is not ready for supervised student live testing.** Four hard gates need people or access this work did not have, and the server-side fixes are not live until the cloud package is approved and deployed.

## 1. Hard release gates

| Gate | State | Evidence or blocker |
|---|---|---|
| No known exploitable unauthenticated student-record disclosure | **Met in source; deployed, not yet seen on a lab PC** | IPC and Lambda paths tested. rc.2 Lambdas live since 2026-11-06 |
| No known attendance corruption from repeated launch | **Met on the development PC** | 240 stress launches and the second-launch checks: session, attendance and running files all survived |
| No unauthorized remote-debugging endpoint in the production package | **Met on the development PC** | Installed release: all switches refused, port never open, repack attack failed (35/35 checks). Local code execution is outside this gate; see R-16 |
| Server-side professor and student restrictions | **Met in source; deployed, not yet seen on a lab PC** | 44/44 handler workflows; both professors through the packaged app. rc.2 Lambdas live since 2026-11-06 |
| Verified attendance persistence and check-out | **Met against local handlers; not live** | Check-in, check-out, offline replay and restart through the packaged app, no duplicates. Not seen on the live cloud |
| Correct Electron and Python sidecar packaging | **Met** | Sidecar rebuilt from the release commit, 10/10 gates, byte-identical in the package, identity confirmed at run time |
| No reproducible critical launch-race failure | **Met on the development PC** | 0 crashes in 240 + 26 launches. This is not proof it is impossible; the stage that crashed no longer exists |
| Successful packaged application tests | **Met** | Production 35/35, packaged 52/52, end to end 58/58 |
| Exact release artifact hash and rollback procedure | **Met** | Above, and section 5 |
| **Authorized one-PC laboratory smoke test** | **NOT MET** | Needs ICTC authorization and access. [Sheet](RUNA_LAB_SMOKE_TEST_SHEET.md) ready |
| **Verified deployed backend compatibility** | **NOT MET** | Deployed 2026-11-06 and the code hashes match, but rc.2 has not yet signed in and written attendance against it. [Approval package](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md) section 5 checks 2 to 8 |
| **Verified AWS quota and a safe initial endpoint count** | **Met** | Quota 400, none reserved, read 2026-11-06. Start at 1–2 student PCs per lab. [Capacity report](RUNA_AWS_CAPACITY_REPORT.md) |
| **Confirmed station and class configuration** | **NOT MET** | Depends on the labs chosen; admin task at Stage 0 |
| **Approved researcher, adviser, ICTC and data-handling arrangements** | **NOT MET** | Human approvals |

## 2. External blockers, in order

| # | Who | Action |
|---|---|---|
| 1 | Account owner | **Done 2026-11-06:** signed in, quota read. CloudWatch still to read |
| 2 | Adviser | Approve the two-lab scope with one-lab fallback in place of four labs, and the narrowed claims in the [requirements matrix](RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md) |
| 3 | Researcher | Cloud deployment **approved 2026-11-06**. Still to approve: the stop thresholds and data handling |
| 4 | Account owner | **Done 2026-11-06**, except step 5b, which waits for rc.2 on the lab PCs |
| 5 | ICTC | Permission for one lab PC: per-user install, the unsigned exe prompt, network reach to the Lambda URLs |
| 6 | Team | Smoke test, then Stage 0 and the canary, per the [runbook](RUNA_2LAB_LIVE_TEST_PROTOCOL.md) |

## 3. Outstanding risks

| ID | State in rc.2 |
|---|---|
| R-1 Cross-lab class creation | Fixed in source; live on deployment |
| R-2 Same-lab schedule overlap | Open. One professor per lab avoids it |
| R-3 Local store unencrypted on a shared account | Open. Rows keep a session token until settled, as the audit queue already did |
| R-4 `IS_DEV`, `.env`, writable folder | **Closed** on the packaged build |
| R-5 Shared key writes attendance; check-out unchecked | Fixed in source; live on deployment. Identity remains unverified |
| R-6 Per-IP throttle shared by labs and administrator | Fixed in source; live on deployment |
| R-7 Unscoped `class_list`; roster widening | Fixed in source; live on deployment |
| R-8 AI role from the body | Fixed in source; live on deployment, then setting `RUNA_TOKEN_SECRET` |
| R-9 Audit duplicates | Fixed in source; needs migration 012 |
| R-10 Rollback builds are weaker, and need the old Lambdas | Known |
| R-11 Google sign-in behind the gate | Open; gate off, Google dormant |
| R-12 Raw codes on some screens | Open, cosmetic |
| R-13 History enforcement gaps | Open; observe |
| R-14 Runtime sidecar identity | Reduced: `/health` and the startup log name the build; no refusal on mismatch |
| R-15 Professor "New class" outside their lab | Readable message; by design |
| R-16 Remote debugging | **Closed** for launch switches. Local code execution is out of reach of any app-level control |
| R-17 Launcher crash | **Removed**: the launcher stage no longer exists |
| R-18 Production advisories | **Closed**: 0 in production dependencies. 10 remain in build tooling, not shipped |
| R-19 Unsigned exe | Open; institutional deployment constraint, not a defect. Expect SmartScreen |
| **R-20 New: an `ok: false` answer with HTTP 200 counts as delivered** | **Open, found after the build.** `attendance:checkIn` and the replay queue treat it as success. Against the rc.2 Lambdas the attendance refusals are 403s, which are handled, so this is reached only by running rc.2 on the **old** Lambdas (attendance silently lost) or a Lambda missing its token secret. The deployment order prevents it. Fix: check `ok` in both places, about 3 lines, in the next build. Not changed here, because that would need a new build and new validation |

## 4. Warnings from the build

| Warning | Classification |
|---|---|
| Exe unsigned (the log's "signing" lines do nothing without a certificate) | **Institutional deployment constraint.** SmartScreen will prompt. Also why R-16 cannot be fully closed at app level |
| 10 dev-dependency advisories | **Documented limitation.** Not in the package |
| PyInstaller "hidden import not found" (`sklearn.tests.*` and similar), "No backend available" | **Not a blocker.** Excluded deliberately; both models load in the frozen build; USB backend is resolved at run time |
| Default Electron icon; duplicate dependency references; chunks over 500 kB | **Cosmetic** |

## 5. Rollback

**The exe and the cloud move together.** Full procedure: [approval package, section 6](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md).

- Before deployment: uninstall rc.2 from any test PC. Nothing else is needed.
- After deployment: restore the Lambdas from their rollback copies **and** put the earlier build back. Rolling back one side leaves students unable to sign in.
- Earlier builds restore a working app, not a safer one. Use them to finish a session, not to start an evaluation.

Reports: [hardening](RUNA_HARDENING_IMPLEMENTATION_REPORT.md), [integration tests](RUNA_INTEGRATION_TEST_REPORT.md), [capacity](RUNA_AWS_CAPACITY_REPORT.md), [runbook](RUNA_2LAB_LIVE_TEST_PROTOCOL.md), [traceability](RUNA_LIVE_TEST_REQUIREMENTS_MATRIX.md). The rc.1 record is in git at `baeba3d`.
