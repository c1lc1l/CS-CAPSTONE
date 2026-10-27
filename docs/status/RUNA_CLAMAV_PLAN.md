# RUNA: minimal ClamAV integration plan (decision D-1)

**Status:** proposal for adviser approval; **decision D-1 is still open**. **No ClamAV code exists.** Until acceptance tests M-1 to M-4 below pass on a real PC, RUNA must be described as having an EICAR test-signature check, not ClamAV scanning.
**Date:** 2026-10-27; minimum safe implementation and acceptance tests revised 2026-10-28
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

## 5. Minimum safe implementation (revised 2026-10-28)

Review of the first draft found two gaps that matter for safety:

- **A slow scan would delay blocked-site enforcement.** Today the USB check and the browser-history check run in the same 15-second pass (`runPass` in `electron/enforcement/studentRuntimeEnforcement.ts`), and the pass waits for the sidecar for up to 45 s. A ClamAV scan loads its signatures first, so it can take longer than that. The USB scan must run in its own cycle so the browser check is never held up.
- **Files ClamAV skips must not make a drive look clean.** ClamAV skips files above its size limits unless told to report them. Skipped files must make the result "partial", never "clean".

The minimum, nothing more:

| # | Piece | Rule |
|---|---|---|
| 1 | Find the scanner | `RUNA_CLAMAV_DIR` (in `runa.config.json`), then `C:\Program Files\ClamAV`, then `PATH`. Not found means **unavailable** |
| 2 | Signature version | `clamscan.exe --version` (15 s timeout) gives engine, signature version and date; age over 7 days is **stale** |
| 3 | Scan | `clamscan.exe` on each removable-drive root, recursive, with file-count, per-file and total-size limits, limit breaches reported (`--alert-exceeds-max`), and a hard wall-clock timeout. One scan at a time per PC. Exact flag names checked against the installed version's `clamscan --help` |
| 4 | Result | Exit 0 and no findings: **clean**. Exit 1: **infected**, with each ClamAV signature name and the path relative to the drive root. A limit-exceeded finding: **partial**. Exit 2, timeout, crash or missing binary: **unavailable**. Nothing but exit 0 with no findings is ever "clean" |
| 5 | When unavailable | The existing EICAR check still runs, labelled `eicar-check`, and the result says `scannerUnavailable: true` |
| 6 | Desktop | The USB scan runs in its own cycle with its own in-progress guard and a longer timeout; one scan per newly seen drive, not one every 15 s. Audit rows: `usb_auto_scan_complete` (clean or partial, with engine and signature version), `usb_auto_scan_threat` (as today, raising the HIGH eject request), `usb_scan_unavailable` (HIGH, once per drive) |
| 7 | Health badge | Replace the Unix-socket probe (`python-service/service.py`, `_clamd_definitions_status`) with the version readout: engine, signature version, date, age |
| 8 | Not in scope | File quarantine or deletion, download-folder scanning, a resident `clamd` service, bundling ClamAV in the exe |

Files: `python-service/enforcement/clamav.py` (new), `python-service/enforcement/usb_mount_scan.py`, `python-service/service.py`, `electron/enforcement/studentRuntimeEnforcement.ts`, `src/app/components/PythonServiceBadge.tsx`, plus `docs/DEPLOYMENT_CHECKLIST.md` (ICTC installs ClamAV and a daily SYSTEM `freshclam` task) and `docs/FIELD_TEST_PROTOCOL.md` (scenario B2 split as below).

## 6. Acceptance tests

**Automated (run on any PC; a fake `clamscan` script stands in for ClamAV):**

| ID | Test |
|---|---|
| A-1 | The version line is parsed into engine, signature version and date; a date over 7 days old is stale |
| A-2 | Exit 0 with no findings gives clean; exit 1 with a finding gives infected with the signature name; exit 2 gives unavailable |
| A-3 | A scan that runs past the timeout is killed and gives unavailable; a missing binary gives unavailable |
| A-4 | A limit-exceeded finding gives partial, not infected and not clean |
| A-5 | With ClamAV present the drive scan uses it; without it the EICAR check runs, labelled, with `scannerUnavailable: true` |
| A-6 | The desktop logs `usb_scan_unavailable` (HIGH) and never logs an unavailable or partial scan as clean |
| A-7 | A long USB scan does not delay the blocked-site check (the two cycles are independent) |
| A-8 | All existing suites still pass |

**Manual, on a lab PC with ClamAV installed (only these prove ClamAV works):**

| ID | Test | Chapter 4 evidence |
|---|---|---|
| M-1 | An EICAR test file on a USB drive is detected **by ClamAV**: the audit row names a ClamAV signature and the engine `clamav`, not the EICAR fallback; the HIGH request appears; approval ejects the drive | Malware-scan test table |
| M-2 | A clean drive with ordinary files gives `usb_auto_scan_complete`, clean, no request | Same table |
| M-3 | With ClamAV renamed, the same drive gives `usb_scan_unavailable` (HIGH) and nothing says clean | Same table; failure-handling row |
| M-4 | The health badge shows the real engine and signature version and date | Screenshot |
| M-5 | Scan time and peak memory (Task Manager) for a drive with about 10 files and one with about 1,000 | NFR and hardware tables (field measurement) |

Until M-1 to M-4 pass, Chapter 4 reports L-01 (no ClamAV) as a limitation and describes only the EICAR test-signature check.

## 7. Dependencies and risks

| Item | Owner | Needed by |
|---|---|---|
| Adviser approval of option A-minimal or B | Team | Oct 28 |
| ICTC permission to install ClamAV and a freshclam task on pilot PCs | Team / ICTC | Oct 29 |
| Lab network allows signature downloads (freshclam) | ICTC | Oct 30 |
| ClamAV installed on this development PC for testing (system change, after approval) | Team | Oct 29 |

- **Memory risk:** on 4 GB PCs a scan may slow the PC for its duration. Measure in acceptance test 5; if unacceptable, scan only during exam mode or move to option B for those PCs.
- **Detection rate:** ClamAV alone detects only part of real-world malware (the manuscript cites Splunk's 59.94%). The thesis must not claim more than "signature scanning of removable media".
- **Time:** about one day of implementation and automated tests, plus half a day on a lab PC for M-1 to M-5. If approval comes after midday Oct 29, option B is the safer path to the Oct 31 freeze.

## 8. If option B is chosen

No code changes beyond renaming the engine label to "EICAR test-signature check" in the health badge. Manuscript changes: Executive Summary, Scope, Definition 7, Algorithm 2 and the Software Requirements describe a test-signature check and move ClamAV to recommendations (M-02).

## Sources

- ClamAV installation overview (Windows installer and portable ZIP): https://docs.clamav.net/manual/Installing.html
- Configuration (`conf_examples`, removing the `Example` line): https://docs.clamav.net/manual/Usage/Configuration.html
- Running services on Windows (`clamd --install-service`): https://docs.clamav.net/manual/Usage/Services.html
- Updating signature databases (freshclam): https://docs.clamav.net/manual/Usage/SignatureManagement.html
- Memory guidance (minimum 3 GiB, preferred 4 GiB; over 1.2 GiB for signatures; reload doubles it): https://docs.clamav.net/manual/Installing/Docker.html
