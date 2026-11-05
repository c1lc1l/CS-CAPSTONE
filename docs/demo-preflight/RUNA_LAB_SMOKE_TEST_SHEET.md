# RUNA laboratory smoke-test sheet

**One authorized Windows laboratory PC. Run by the team with ICTC permission.** This test contacts the live cloud and registers the PC, so it needs an authorized PC and test accounts only, with no real student data.

| Field | Value |
|---|---|
| Build | `PCU Lab Portal 1.0.1-rc.1.exe` |
| Expected SHA-256 | `fdd775b0016534da4a2dbcd65208c5f62306231ac6fec8818d5fd3685884f20a` |
| Source commit | `ba117fa1813b7b175fa55a977f1bda0ffe5ef8fc` |
| Date / time | |
| Lab ID (must be 08–12) | |
| PC label / hostname | |
| Windows version, RAM, disk type | |
| Operators | |

**The exe is unsigned, so expect a SmartScreen prompt: More info → Run anyway.** Do not double-click it in the same instant from several places; ordinary fast double-clicks are what check 10 tests.

**Before you start:** an administrator has created a test class in this lab covering the test time, with a test roster. Kiosk and the full-screen gate are **off** for this PC. Copy the exe to local disk (for example `C:\Runa\`), not a network share.

**Mandatory checks are marked ★.** Any failed ★ check stops the rollout. For other failures, write down the exact message and ask the coordinator.

| # | Check | How | Pass | Result | Notes / exact message |
|---|---|---|---|---|---|
| 1 ★ | Build SHA-256 | PowerShell: `Get-FileHash "C:\Runa\PCU Lab Portal 1.0.1-rc.1.exe" -Algorithm SHA256` | Matches the value above | | |
| 2 | Startup readiness | Double-click, stopwatch running. Record seconds to window, and to the badge | Window opens; badge reaches **Security service OK**, not "degraded" | | Window ___ s, badge ___ s |
| 3 | Sidecar readiness | Administrator: COMMAND → Security Service | **ONLINE**, not DEGRADED or OFFLINE | | |
| 4 | Lab assignment | Administrator: STATIONS → assign this PC to its lab and label | Saves; a second PC cannot take the same label | | |
| 5 | Station synchronization | Watch the row. Time until it changes | *pending sync* and "not confirmed", then **online** within about 2.5 min | | ___ s |
| 6 | Administrator visibility | Administrator: MONITORING → this lab | PC shown under the correct lab | | |
| 7 ★ | Student authentication | Test student: class code + student number; accept the notice | Dashboard shows the correct lab and PC | | ___ s |
| 8 ★ | Professor attendance | Professor: faculty code → the class | The check-in appears within about 15 s, in this class only | | ___ s |
| 9 ★ | **Second launch** | Minimise RUNA. Double-click the exe once. Wait for it to finish | Student **stays signed in**; RUNA comes forward; no error dialog; the professor's record stays open with no time-out; no `logout` row in AUDIT | | |
| 10 ★ | **Rapid launches** | Double-click the exe three times quickly | As check 9; still one RUNA window; the assistant or dashboard still responds | | |
| 11 | Audit access | On a student session, confirm only that student's own activity is listed. Administrator: AUDIT shows all | Student sees no one else's rows | | |
| 12 ★ | Sign-out and attendance | Student signs out | Returns to sign-in; the professor's record shows a time-out | | |
| 13 | Audit integrity | Administrator: AUDIT → **VERIFY INTEGRITY** on this PC | Intact. This means "not altered in a way this check can detect", not "tamper-proof" | | |
| 14 | Startup timing log | Open `%APPDATA%\pcu-lab-portal\startup-timings.log` | All stages present, and no names or emails. Attach it to this sheet | | |
| 15 ★ | Cloud errors, clean exit, recovery | Unplug the network. As administrator, try STATIONS → Update: note the message. Reconnect. Close RUNA from the tray while a test student is signed in. Relaunch | A readable message, not a raw code. After closing: student signed out and attendance closed. Relaunch works; nothing left signed in | | |

## Result

| | |
|---|---|
| All ★ checks passed? | Yes / No |
| Failed checks | |
| Decision | Proceed to canary / Stop |
| Signed by | |

**If a ★ check fails:** stop, photograph the screen, note the time, and copy `startup-timings.log`. Do not retry on more PCs. Use the rollback steps in `RUNA_RELEASE_GATE_REPORT.md` only to finish a session in progress.

**This sheet covers one PC.** Passing it does not establish capacity or readiness for the two-laboratory evaluation; AWS capacity, adviser and ICTC authorization, and the canary stages are still required.
