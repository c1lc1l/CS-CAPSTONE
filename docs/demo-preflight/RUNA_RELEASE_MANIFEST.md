# RUNA release manifest: 1.0.1-rc.5

**For:** whoever installs, verifies or rolls back this build. Machine-readable copy: [release-manifest-1.0.1-rc.5.json](release-manifest-1.0.1-rc.5.json).

**Release state: ENGINEERING READY — AWAITING AUTHORIZED FIELD VALIDATION.** This build must not be used with students until the [hard gates](RUNA_RELEASE_GATE_REPORT.md) are met.

| Item | Value |
|---|---|
| Version | 1.0.1-rc.5 |
| Commit | `8228d98df811e21199476723e2c2a1341f4320e0` (source clean at build) |
| Built | 2026-11-09 (+08:00) |
| Artifact | `PCU Lab Portal Setup 1.0.1-rc.5.exe`, 221,240,948 bytes |
| SHA-256 | `fb04ad56b134a55624cf525648ddc81c8e6ff557e0c721a76bd4243d5cedda22` |
| `app.asar` SHA-256 | `6e373c26279637297771cfae581e0e35a4976218646fc09612d3d136c37aa06f` |
| Sidecar fingerprint | `66d126b9a81ce8021bd789ffbc637263b5df0ebf8fe0f4fcd7d7c224d39fce6d`, the same source as rc.2 |
| Sidecar `service.exe` SHA-256 | `57fab5e59b89d307c1c7343b228d4150f072dc47b4c30ade9528ea36e4b9fd95` (rebuilt, so the bytes differ from rc.2) |
| Lambda sources | **Identical to rc.2**, so to what is deployed. No cloud change |
| Packaging | NSIS per-user installer. No administrator rights. Installs under `%LOCALAPPDATA%\Programs\pcu-lab-portal`; data stays in `%APPDATA%\pcu-lab-portal` |
| Tools | Node v22.19.0, Electron 44.7.2, electron-builder 26.15.3 |
| Fuses | RunAsNode off; NODE_OPTIONS off; `--inspect` off; asar integrity on; asar-only on |
| Signing | **Unsigned.** Expect the SmartScreen prompt |
| Stored at | `release/rc-1.0.1-rc.5/` on the build PC, and the private GitHub prerelease `v1.0.1-rc.5`. Not in git, because it holds the shared key. Never share it publicly |

## What changed since rc.2

| Change | Commit |
|---|---|
| **Admin attendance export.** CLASSES → Export attendance: filter by professor, classes, date range and status; one row per student or one per meeting with totals; grouped by professor, class or day | `d5bf8fd` |
| **Two formats.** *Export CSV (editable)* opens in Excel. *Export PDF (read-only)* prints the same report with a heading per professor, class or day, and the export ID on every page | `d5bf8fd`, `8228d98` |
| **Verify a PDF.** Each PDF export writes the file's SHA-256 to the audit log under the admin who made it. *Verify a PDF* checks a copy against that row: one changed bit fails. No cloud change | `8228d98` |
| **CSV exports are safe to open in Excel.** Text that starts like a formula (`=`, `+`, `-`, `@`) is written with a leading `'`, so Excel shows it and does not run it. Applies to every export | `d5bf8fd` |
| **R-20 fixed.** A check-in or an offline replay that the cloud refuses with HTTP 200 and `ok: false` is no longer marked as sent | `e2eb36a` |

**Not distributed:** 1.0.1-rc.3 (`d5bf8fd`, `da76c631…bce7`) was built before the R-20 fix. 1.0.1-rc.4 (`e2eb36a`, `3a37cdfa…5f77`) passed its checks but was superseded by rc.5 before release. Do not install either.

## Deployment prerequisites

1. The rc.2 cloud: migration 012 and the four Lambdas, **deployed 2026-11-06**. rc.5 needs nothing more. Step 5b of the [approval package](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md) waits for lab PCs on rc.2 or later, so rc.5 counts.
2. Each pilot PC assigned in STATIONS.
3. ICTC permission to install per user, and network reach to the Lambda URLs.
4. The hash above checked on each PC.

## Rollback

rc.5 and rc.2 use the same cloud, so going back to rc.2 is **the exe only**. Builds older than rc.2 also need the earlier Lambdas: see the [approval package, section 6](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md).

| Earlier build | SHA-256 | Location | Cloud |
|---|---|---|---|
| 1.0.1-rc.2 | `df12f7fa86c14126712961bf265bbead026d9f0962109299fd3bc8a0d37c100f` | `release/rc-1.0.1-rc.2/`, private prerelease `v1.0.1-rc.2` | Current, no change |
| 1.0.1-rc.1 | `fdd775b0016534da4a2dbcd65208c5f62306231ac6fec8818d5fd3685884f20a` | `C:\Runa-Releases\1.0.1-rc.1\`, `release/rc/` | Earlier Lambdas |
| 1.0.0 | `32f705b425ea96ff810d505474ea74cb876ba95f829a22e33bd0cb91785fae27` | `C:\Runa-Releases\1.0.0-2026-10-15\`, `release/` | Earlier Lambdas |
