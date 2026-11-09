# RUNA laboratory smoke-test sheet

**One authorized Windows laboratory PC. Run by the team with ICTC permission.** This test contacts the live cloud and registers the PC, so it needs an authorized PC and test accounts only, with no real student data.

| Field | Value |
|---|---|
| Build | `PCU Lab Portal Setup 1.0.1-rc.5.exe` |
| Expected SHA-256 | `fb04ad56b134a55624cf525648ddc81c8e6ff557e0c721a76bd4243d5cedda22` |
| Source commit | `8228d98df811e21199476723e2c2a1341f4320e0` |
| Date / time | |
| Lab ID (must be 08–12) | |
| PC label / hostname | |
| Windows version, RAM, disk type | |
| Operators | |

**The installer is unsigned, so expect a SmartScreen prompt: More info → Run anyway. It must not ask for administrator rights; if it does, stop.** It installs under `%LOCALAPPDATA%\Programs` and adds a desktop shortcut.

**Before you start:** the cloud changes in the approval package are deployed and verified; an administrator has created a test class in this lab covering the test time, with a test roster. Kiosk and the full-screen gate are **off** for this PC.

**Mandatory checks are marked ★.** Any failed ★ check stops the rollout. For other failures, write down the exact message and ask the coordinator.

| # | Check | How | Pass | Result | Notes / exact message |
|---|---|---|---|---|---|
| 1 ★ | Installer SHA-256, then install | PowerShell: `Get-FileHash ".\PCU Lab Portal Setup 1.0.1-rc.5.exe" -Algorithm SHA256`. Run the installer | Hash matches the value above; installs with no administrator prompt | | ___ s |
| 2 | Startup readiness | Open RUNA from the desktop shortcut, stopwatch running. Record seconds to window, and to the badge | Window opens; badge reaches **Security service OK**, not "degraded" | | Window ___ s, badge ___ s |
| 3 | Sidecar readiness | Administrator: COMMAND → Security Service | **ONLINE**, not DEGRADED or OFFLINE | | |
| 4 | Lab assignment | Administrator: STATIONS → assign this PC to its lab and label | Saves; a second PC cannot take the same label | | |
| 5 | Station synchronization | Watch the row. Time until it changes | *pending sync* and "not confirmed", then **online** within about 2.5 min | | ___ s |
| 6 | Administrator visibility | Administrator: MONITORING → this lab | PC shown under the correct lab | | |
| 7 ★ | Student authentication | Test student: class code + student number; accept the notice | Dashboard shows the correct lab and PC | | ___ s |
| 8 ★ | Professor attendance | Professor: faculty code → the class | The check-in appears within about 15 s, in this class only | | ___ s |
| 9 ★ | **Second launch** | Minimise RUNA. Double-click the desktop shortcut once | Student **stays signed in**; RUNA comes forward within seconds; no error dialog; the professor's record stays open with no time-out; no `logout` row in AUDIT | | |
| 10 ★ | **Rapid launches** | Double-click the shortcut several times as fast as you can, during startup and after sign-in | As check 9; still one RUNA window; the assistant or dashboard still responds | | |
| 11 | Audit access | On a student session, confirm only that student's own activity is listed. Administrator: AUDIT shows all | Student sees no one else's rows | | |
| 12 ★ | Sign-out and attendance | Student signs out | Returns to sign-in; the professor's record shows a time-out | | |
| 13 | Audit integrity | Administrator: AUDIT → **VERIFY INTEGRITY** on this PC | Intact. This means "not altered in a way this check can detect", not "tamper-proof" | | |
| 14 | Startup timing log | Open `%APPDATA%\pcu-lab-portal\startup-timings.log` | All stages present, and no names or emails. Attach it to this sheet | | |
| 15 ★ | Cloud errors, clean exit, recovery | Unplug the network. As administrator, try STATIONS → Update: note the message. Reconnect. Close RUNA from the tray while a test student is signed in. Relaunch | A readable message, not a raw code. After closing: student signed out and attendance closed. Relaunch works; nothing left signed in | | |

| 16 ★ | Debugging refused | In PowerShell: `& "$env:LOCALAPPDATA\Programs\pcu-lab-portal\PCU Lab Portal.exe" --remote-debugging-port=9222`, then open `http://127.0.0.1:9222/json` in a browser | The launch does nothing, the page does not load, and any running RUNA is unaffected | | |
| 17 | Policy received | With a student signed in on this PC, wait 3 min. Administrator: STATIONS | **blocklist received** for this PC | | ___ s |
| 18 | Uninstall and reinstall | Sign out. Settings → Apps → uninstall. Install again | No administrator prompt; the student's Runa_Folder and the local attendance copy are still there afterwards | | |
| 19 | Attendance export | After check 12, administrator: CLASSES → **Export attendance**. Leave every class ticked, From = today, **Each student**, group by Class → Export CSV. Then **Each meeting (totals)**, group by Day → Export CSV. Open both files in Excel | Both download. The detail file has the test student as present or late with the time-in and time-out from checks 7–12, and the rest of the test roster as absent. The totals file has one row for today's meeting with matching counts. Widen the date column if it shows `####` | | Rows ___ / ___ |
| 20 | Read-only PDF and verification | Same filters: **Export PDF (read-only)**. Open it. Then **Verify a PDF** and pick that file. Make a copy, open the copy in any PDF editor, change one character, save, and verify the copy | The PDF shows the same rows as check 19, grouped with headings, and an export ID on every page. The original says **Verified … has not been changed**. The edited copy says **Not verified** | | Export ID ___ |

## Result

| | |
|---|---|
| All ★ checks passed? | Yes / No |
| Failed checks | |
| Decision | Proceed to canary / Stop |
| Signed by | |

**If a ★ check fails:** stop, photograph the screen, note the time, and copy `startup-timings.log`. Do not retry on more PCs. Use the rollback steps in `RUNA_RELEASE_GATE_REPORT.md` only to finish a session in progress.

**This sheet covers one PC.** Passing it does not establish capacity or readiness for the two-laboratory evaluation; AWS capacity, adviser and ICTC authorization, and the canary stages are still required.
