# RUNA: minimal ClamAV integration plan (decision D-1)

**Status:** proposal for adviser approval. **No code has been written for this yet.**
**Date:** 2026-10-27
**Goal:** real signature scanning of removable media on Windows lab PCs, a visible signature version and age, and safe handling when the scanner is missing or fails. Nothing more.

## 1. What exists today

| Piece | Today | Location |
|---|---|---|
| USB check | Reads up to 64 top-level files per removable drive (4 MB maximum each) and looks for the EICAR test string. No ClamAV | `python-service/enforcement/usb_mount_scan.py` |
| When it runs | Every 15 s while a student is signed in | `electron/enforcement/studentRuntimeEnforcement.ts` |
| What a hit does | Raises a HIGH `quarantine_usb` request; on admin approval the drive is ejected on that PC | `electron/main.ts` (`proposeUsbQuarantine`, `executeAction`) |
| Health readout | Uses `clamd.ClamdUnixSocket()`, which cannot work on Windows; `clamd` is not in the pinned sidecar dependencies, so the build always reports "stub" | `python-service/service.py` (`_clamd_definitions_status`) |

## 2. Options

| | A-minimal: on-demand `clamscan.exe` (recommended) | A-daemon: resident `clamd` + `clamdscan` | B: re-scope, no ClamAV |
|---|---|---|---|
| How | Runa starts ClamAV's command-line scanner when a removable drive appears, then it exits | ClamAV runs as a Windows service; Runa asks it to scan | Manuscript describes an EICAR test-signature check; ClamAV becomes a recommendation |
| Memory | Loads signatures only during a scan. ClamAV's documentation puts signature loading at upwards of 1.2 GiB | Holds upwards of 1.2 GiB all day; the docs recommend 3 GiB minimum, 4 GiB preferred, and the daily reload briefly doubles it unless `ConcurrentDatabaseReload` is turned off | none |
| Latency | Signature loading on every insertion (seconds to tens of seconds; **must be measured on a lab PC**) | Fast after the service has loaded | none |
| Fit for 4 GB lab PCs | Better: memory is used only during a scan | Poor on 4 GB PCs | n/a |
| Title claim | Supported | Supported | Weakened |

**Recommendation: A-minimal**, if ICTC allows ClamAV on the pilot PCs. If the lab PCs turn out to have 8 GB or more and insertions are frequent, A-daemon can come later with the same Runa code path.

## 3. Deployment model (who installs what)

- **ICTC installs ClamAV for Windows** (official installer or portable ZIP from the ClamAV downloads page) on each pilot PC. Runa does not bundle it: the signature databases are hundreds of megabytes and change daily, and bundling GPL binaries in the exe adds licence obligations.
- **Signatures are updated by a scheduled `freshclam` run as SYSTEM** (Task Scheduler, daily), because the database folder under `C:\Program Files\ClamAV` is not writable by the shared standard-user account the lab PCs use. Runa only reads and scans.
- Configuration: copy `freshclam.conf.sample` from `conf_examples` to `freshclam.conf` and remove the `Example` line, per the ClamAV configuration docs.
- Runa finds the scanner from `RUNA_CLAMAV_DIR` (built into `runa.config.json`), then `C:\Program Files\ClamAV`, then `PATH`.

## 4. Behaviour

| Situation | What Runa does | Audit row |
|---|---|---|
| Drive inserted, ClamAV available | Recursive scan of the drive with limits (file count, total bytes, per-file size, wall-clock timeout) | `usb_auto_scan_complete` with engine, signature version, files scanned, threats count |
| ClamAV reports a detection | Same HIGH `quarantine_usb` request as today; eject on approval (no change to the approval flow) | `usb_auto_scan_threat` with signature names and paths relative to the drive |
| ClamAV missing, fails, or times out | **Never reported as clean.** Drive marked "not scanned"; the EICAR check still runs and is labelled as such | `usb_scan_unavailable` (HIGH), once per drive |
| Signatures older than 7 days | Health badge warns; scans still run | `clamav_signatures_stale` (MEDIUM), once per day |
| Partial scan (limit reached) | Reported as partial, never as clean | `usb_auto_scan_complete` with `partial: true` |

Containment stays drive ejection after approval. Moving files into a quarantine folder (`clamscan --move`) changes a student's drive irreversibly, so it is not proposed for the sprint.

## 5. Code changes (estimated small)

| File | Change |
|---|---|
| `python-service/enforcement/clamav.py` (new) | Locate `clamscan.exe`; read engine and signature version with `clamscan --version`; run a scan with limits and timeout; parse `<path>: <signature> FOUND` lines and exit codes (0 clean, 1 found, 2 error) |
| `python-service/enforcement/usb_mount_scan.py` | Use ClamAV when available; otherwise mark `scannerUnavailable` and keep the EICAR check with its own engine label |
| `python-service/service.py` | Replace the Unix-socket health probe with the `clamscan --version` readout (engine, signature version, date, age in days) |
| `electron/enforcement/studentRuntimeEnforcement.ts` | Log `usb_scan_unavailable` and partial scans as above |
| `src/app/components/PythonServiceBadge.tsx` | Show engine, signature version and age (fields already exist in the badge) |
| Tests (new) | Python tests with a fake `clamscan` script: clean, found, error exit, timeout, missing binary, output parsing, stale signatures. JS test: an unavailable scanner is never logged as clean |
| `docs/DEPLOYMENT_CHECKLIST.md`, `docs/FIELD_TEST_PROTOCOL.md` | ICTC install and freshclam task; scenario B2 split into "EICAR detected", "clean drive", "scanner unavailable" |

## 6. Acceptance tests (before the Oct 31 freeze)

1. An EICAR test file on a USB drive is detected **by ClamAV** (the audit row names the ClamAV signature, not the EICAR fallback) and raises the HIGH request; approval ejects the drive.
2. A clean drive with ordinary files produces `usb_auto_scan_complete`, no request.
3. With ClamAV renamed or uninstalled, the drive produces `usb_scan_unavailable` (HIGH), and nothing says "clean".
4. The health badge shows the real engine and signature version.
5. On one lab PC, record scan time and peak memory for a small drive (about 10 files) and a larger one (about 1,000 files). These numbers go into the Chapter 4 NFR and hardware tables as field measurements.
6. All existing suites still pass.

## 7. Dependencies and risks

| Item | Owner | Needed by |
|---|---|---|
| Adviser approval of option A-minimal or B | Team | Oct 28 |
| ICTC permission to install ClamAV and a freshclam task on pilot PCs | Team / ICTC | Oct 29 |
| Lab network allows signature downloads (freshclam) | ICTC | Oct 30 |
| ClamAV installed on this development PC for testing (system change, after approval) | Team | Oct 29 |

- **Memory risk:** on 4 GB PCs a scan may slow the PC for its duration. Measure in acceptance test 5; if unacceptable, scan only during exam mode or move to option B for those PCs.
- **Detection rate:** ClamAV alone detects only part of real-world malware (the manuscript cites Splunk's 59.94%). The thesis must not claim more than "signature scanning of removable media".
- **Time:** about one day of implementation and tests. If approval comes after Oct 29, option B is the safer path to the Oct 31 freeze.

## 8. If option B is chosen

No code changes beyond renaming the engine label to "EICAR test-signature check" in the health badge. Manuscript changes: Executive Summary, Scope, Definition 7, Algorithm 2 and the Software Requirements describe a test-signature check and move ClamAV to recommendations (M-02).

## Sources

- ClamAV installation overview (Windows installer and portable ZIP): https://docs.clamav.net/manual/Installing.html
- Configuration (`conf_examples`, removing the `Example` line): https://docs.clamav.net/manual/Usage/Configuration.html
- Running services on Windows (`clamd --install-service`): https://docs.clamav.net/manual/Usage/Services.html
- Updating signature databases (freshclam): https://docs.clamav.net/manual/Usage/SignatureManagement.html
- Memory guidance (minimum 3 GiB, preferred 4 GiB; over 1.2 GiB for signatures; reload doubles it): https://docs.clamav.net/manual/Installing/Docker.html
