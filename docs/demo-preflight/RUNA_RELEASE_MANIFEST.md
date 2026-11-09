# RUNA release manifest: 1.0.1-rc.4

**For:** whoever installs, verifies or rolls back this build. Machine-readable copy: [release-manifest-1.0.1-rc.4.json](release-manifest-1.0.1-rc.4.json).

**Release state: ENGINEERING READY — AWAITING AUTHORIZED FIELD VALIDATION.** This build must not be used with students until the [hard gates](RUNA_RELEASE_GATE_REPORT.md) are met.

| Item | Value |
|---|---|
| Version | 1.0.1-rc.4 |
| Commit | `e2eb36abc949eeb48a6b9eb14ebcf15a20693e36` (source clean at build) |
| Built | 2026-11-09 (+08:00) |
| Artifact | `PCU Lab Portal Setup 1.0.1-rc.4.exe`, 221,239,442 bytes |
| SHA-256 | `3a37cdfaa4e88c4a2c75c6da5685d8ae31a8b439c929dc85231748a706595f77` |
| `app.asar` SHA-256 | `37494e21e46ecf9037b6cbb79da5c8f8672bfad62339aeb10a6a13bddfc29835` |
| Sidecar fingerprint | `66d126b9a81ce8021bd789ffbc637263b5df0ebf8fe0f4fcd7d7c224d39fce6d`, the same source as rc.2 |
| Sidecar `service.exe` SHA-256 | `0c41f09474cc7fb4c1b29bd7c1c69e605d0912d2e21a117482c561f9480556a8` (rebuilt, so the bytes differ from rc.2) |
| Lambda sources | **Identical to rc.2**, so to what is deployed. No cloud change |
| Packaging | NSIS per-user installer. No administrator rights. Installs under `%LOCALAPPDATA%\Programs\pcu-lab-portal`; data stays in `%APPDATA%\pcu-lab-portal` |
| Tools | Node v22.19.0, Electron 44.7.2, electron-builder 26.15.3 |
| Fuses | RunAsNode off; NODE_OPTIONS off; `--inspect` off; asar integrity on; asar-only on |
| Signing | **Unsigned.** Expect the SmartScreen prompt |
| Stored at | `release/rc-1.0.1-rc.4/` on the build PC. Not in git, because it holds the shared key. Share it privately |

## What changed since rc.2

| Change | Commit |
|---|---|
| **Admin attendance export.** CLASSES → Export attendance: filter by professor, classes, date range and status; one row per student or one per meeting with totals; grouped by professor, class or day. One CSV | `d5bf8fd` |
| **CSV exports are safe to open in Excel.** Text that starts like a formula (`=`, `+`, `-`, `@`) is written with a leading `'`, so Excel shows it and does not run it. Applies to every export | `d5bf8fd` |
| **R-20 fixed.** A check-in or an offline replay that the cloud refuses with HTTP 200 and `ok: false` is no longer marked as sent | `e2eb36a` |

**1.0.1-rc.3** (`d5bf8fd`, SHA-256 `da76c631b1b76451aeb1a20cb621432e40455fb36f092a5cbf22a91bd85bbce7`) was built before the R-20 fix and **is not distributed**. Do not install it.

## Deployment prerequisites

1. The rc.2 cloud: migration 012 and the four Lambdas, **deployed 2026-11-06**. rc.4 needs nothing more. Step 5b of the [approval package](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md) waits for lab PCs on rc.2 or later, so rc.4 counts.
2. Each pilot PC assigned in STATIONS.
3. ICTC permission to install per user, and network reach to the Lambda URLs.
4. The hash above checked on each PC.

## Rollback

rc.4 and rc.2 use the same cloud, so going back to rc.2 is **the exe only**. Builds older than rc.2 also need the earlier Lambdas: see the [approval package, section 6](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md).

| Earlier build | SHA-256 | Location | Cloud |
|---|---|---|---|
| 1.0.1-rc.2 | `df12f7fa86c14126712961bf265bbead026d9f0962109299fd3bc8a0d37c100f` | `release/rc-1.0.1-rc.2/`, private prerelease `v1.0.1-rc.2` | Current, no change |
| 1.0.1-rc.1 | `fdd775b0016534da4a2dbcd65208c5f62306231ac6fec8818d5fd3685884f20a` | `C:\Runa-Releases\1.0.1-rc.1\`, `release/rc/` | Earlier Lambdas |
| 1.0.0 | `32f705b425ea96ff810d505474ea74cb876ba95f829a22e33bd0cb91785fae27` | `C:\Runa-Releases\1.0.0-2026-10-15\`, `release/` | Earlier Lambdas |
