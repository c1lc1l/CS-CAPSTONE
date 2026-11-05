# RUNA release manifest: 1.0.1-rc.2

**For:** whoever installs, verifies or rolls back this build. Machine-readable copy: [release-manifest-1.0.1-rc.2.json](release-manifest-1.0.1-rc.2.json).

**Release state: ENGINEERING READY — AWAITING AUTHORIZED FIELD VALIDATION.** This build must not be used with students until the [hard gates](RUNA_RELEASE_GATE_REPORT.md) are met.

| Item | Value |
|---|---|
| Version | 1.0.1-rc.2 |
| Commit | `ac0211ee5e410e7635c4daf0014fe5b12912310f` (source clean at build) |
| Built | 2026-11-05T23:19:33.556Z (UTC) |
| Artifact | `PCU Lab Portal Setup 1.0.1-rc.2.exe`, 221,236,048 bytes |
| SHA-256 | `df12f7fa86c14126712961bf265bbead026d9f0962109299fd3bc8a0d37c100f` |
| `app.asar` SHA-256 | `beb7d798bccdf390b6dcfa5049cfc12cae11194049e2811594daf8fc95856f64` |
| Sidecar fingerprint | `66d126b9a81ce8021bd789ffbc637263b5df0ebf8fe0f4fcd7d7c224d39fce6d` |
| Sidecar `service.exe` SHA-256 | `bc4f6baff2c9831106faaf96e4a29339c130695fdc4ae302dede494924a16f9a` |
| Packaging | NSIS per-user installer. No administrator rights. Installs under `%LOCALAPPDATA%\Programs\pcu-lab-portal`; data stays in `%APPDATA%\pcu-lab-portal` |
| Tools | Node v22.19.0, Electron 44.7.2, electron-builder 26.15.3 |
| Fuses | RunAsNode off; NODE_OPTIONS off; `--inspect` off; asar integrity on; asar-only on |
| Signing | **Unsigned.** Expect the SmartScreen prompt |
| Stored at | `release/rc-1.0.1-rc.2/` on the build PC. Not in git, because it holds the shared key. Share it privately |

## Deployment prerequisites

1. Migration 012 applied, and all four Lambdas deployed from this commit, per the [approval package](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md). **Do not run this build with students against the current live Lambdas:** it signs in, but they refuse its check-ins, and it marks the row as sent, so attendance is lost without any warning (R-20).
2. Each pilot PC assigned in STATIONS.
3. ICTC permission to install per user, and network reach to the Lambda URLs.
4. The hash above checked on each PC.

## Rollback

See the [approval package, section 6](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md). The exe and the Lambdas roll back together.

| Earlier build | SHA-256 | Location |
|---|---|---|
| 1.0.1-rc.1 | `fdd775b0016534da4a2dbcd65208c5f62306231ac6fec8818d5fd3685884f20a` | `C:\Runa-Releases\1.0.1-rc.1\`, `release/rc/` |
| 1.0.0 | `32f705b425ea96ff810d505474ea74cb876ba95f829a22e33bd0cb91785fae27` | `C:\Runa-Releases\1.0.0-2026-10-15\`, `release/` |
