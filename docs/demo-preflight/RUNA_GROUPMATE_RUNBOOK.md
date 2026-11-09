# RUNA live test: groupmate runbook

This is the short version for the team: who does what, in what order, and what to do when something goes wrong. The detail behind it is in the [full runbook](RUNA_2LAB_LIVE_TEST_PROTOCOL.md).

## Where we are

**Release state: ENGINEERING READY — AWAITING AUTHORIZED FIELD VALIDATION**

- The app is built and tested on the development PC. It has **not** been tested on a lab PC or against the live cloud yet.
- **The live cloud was updated on 2026-11-06.** **Student sign-in now needs rc.2 or later. Install rc.5.** On any older build, students are refused as if the PC were not assigned, so replace older builds first. Administrators and professors can still sign in on them.
- **Do not start any student session until every box in section 2 is ticked.**

| | |
|---|---|
| Installer | `PCU.Lab.Portal.Setup.1.0.1-rc.5.exe` (GitHub turned the spaces into dots; the hash is the same) |
| SHA-256 | `fb04ad56b134a55624cf525648ddc81c8e6ff557e0c721a76bd4243d5cedda22` |
| Built from commit | `8228d98` |

## 1. Who does what

Fill this in as a team before the test day. The recorders matter: without their sheets we have no evidence for Chapter 4.

| Job | How many | Name | What they do |
|---|---|---|---|
| Administrator | **1 in total** | | Signs in first, watches both labs, approves, makes the go or stop call |
| Professor | **1 per lab** | | Shows the class code, watches check-ins, keeps the manual attendance list |
| Recorder | 1 per lab | | Fills the sheets with times and exact error messages |
| AWS owner | 1, remote is fine | | Reads the quota and CloudWatch before and after each stage |

Professors are real faculty or the people the adviser approves. Students use their own identities only with consent.

## 2. Before anyone touches a lab PC

Do these in order. Each one depends on the one before.

- [x] **AWS sign-in.** Done 2026-11-06. The Lambda quota is **400** concurrent executions. Use only the `Marika` profile, never the default one.
- [ ] **Adviser approval** of two labs instead of four, with the one-lab fallback. The original four-lab requirement stays as it is unless the adviser changes it.
- [ ] **Researcher approval** of the stop rules and how data is handled. The cloud update itself was approved on 2026-11-06.
- [x] **Cloud update.** Done 2026-11-06, except one assistant setting that waits until the lab PCs are on rc.2 or later (rc.5 counts). Tell the AWS owner when they are. The checks in section 5 of the [approval package](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md) that need a real PC run with the smoke test.
- [ ] **ICTC permission** for one lab PC first.
- [ ] **One-PC smoke test** with the [smoke test sheet](RUNA_LAB_SMOKE_TEST_SHEET.md). Every ★ check must pass.
- [ ] **Classes and stations** set up by the administrator: one class per lab, roster imported, every PC assigned and showing *online*.

## 3. Getting the installer

Download `PCU.Lab.Portal.Setup.1.0.1-rc.5.exe` from the private [v1.0.1-rc.5 release](https://github.com/c1lc1l/CS-CAPSTONE/releases/tag/v1.0.1-rc.5). You must be signed in to GitHub as a collaborator on the repository. It contains our shared key, so **never post it publicly**, and never make this repository public.

Check it before installing, in PowerShell from the folder holding the file:

```powershell
Get-FileHash ".\PCU.Lab.Portal.Setup.1.0.1-rc.5.exe" -Algorithm SHA256
```

It must match the SHA-256 above exactly. If not, do not install it.

Installing:
- Double-click it. Windows will warn about an unknown publisher, because we have no signing certificate: choose **More info → Run anyway**.
- **It must not ask for an administrator password.** If it does, stop and tell the team.
- It adds a desktop shortcut. Always open RUNA from that shortcut.

Never use anything from a `harness` folder. That is a test build with debugging switched on.

## 4. On the day

Start small. **Moving to the next stage is a decision, not a schedule.**

| Stage | Student PCs | Move on only if |
|---|---|---|
| 1 Canary | 1–2 per lab | Sign-in, check-in, professor view, admin view and sign-out all work, and attendance matches the manual list exactly |
| 2 Small pilot | About 10 in total | No unrecovered `server_busy`, no valid student locked out, attendance 100% matched, both labs visible, the AWS owner sees no throttling |
| 3 Target | Up to about 20 in total | Only if the AWS owner says the quota and Stage 2 numbers support it |

The order for each stage:

1. **Administrator** signs in first, on a separate PC, never on a student PC.
2. **Professors** sign in with their faculty code, and show the student code on the board.
3. **Students** open RUNA and sign in with the class code and their student number or school email. Bring them in **small groups, about 30 seconds apart**, not all at once.
4. **Check** the lab and PC shown on the student's screen, and that the professor sees the check-in.
5. **Each student** asks the assistant one prepared question.
6. **Students** sign out. The professor should see the time-out.
7. **Recorders** write it down as it happens.

A student who opens RUNA twice is fine now: it brings the same window forward and changes nothing.

## 5. When something goes wrong

Write down the **exact message and the time** first. Then:

| What you see | What to do |
|---|---|
| "Server is busy" | Pause sign-ins for 2 minutes. Use smaller groups. Stop assistant questions for now |
| "The Runa server had a problem" | Try once more. If it repeats, hold, and tell the AWS owner |
| "Too many wrong attempts" | Stop sign-ins in **that lab** for 10 minutes. Check the code on the board. The other lab can carry on |
| "This PC has not been assigned" | Administrator assigns it in STATIONS, then waits for *online* |
| "This PC does not match the machine assigned" | Do not use that PC. Two machines may share a name. Tell the administrator |
| PC stuck on *pending sync* for over 3 minutes | Check the PC is on, RUNA is open, and the network works |
| Student signed in but missing from monitoring | Sign out, sign in again, and mark that row for review |

**Stop the session and keep everything as it is if:**
- a student sees someone else's data;
- attendance lands in the wrong class or lab more than once;
- an approval runs without anyone deciding it;
- a browser closes for a student who did nothing wrong;
- a student's session ends by itself.

A stop is a valid result. **Report the highest count that stayed stable, not the one we tried.**

## 6. Rules that protect the thesis

- **Attendance is not proof of identity.** It shows someone with the class code signed in under that name on that PC. Always keep the manual list and compare them.
- **Only claim what was tested.** A two-lab pilot says nothing about four labs or 80 PCs.
- **Say "reactive enforcement", not "blocking".** RUNA acts after a visit shows up in browser history. It does not stop the page loading.
- **Use "synthetic reference dataset"** for the training data. Never "simulated", and never present it as live data.
- **Simulation is not evidence.** The capacity figures in the [capacity report](RUNA_AWS_CAPACITY_REPORT.md) are a planning model, not AWS measurements.

## 7. Privacy

- Use initials on recording sheets, not full names or student numbers. Keep the sheets with the researcher.
- Students see the consent notice the first time. Do not skip it.
- Never leave an administrator signed in on a student PC.
- Never share the admin passphrase, the faculty codes or the installer in a group chat.

## 8. If we have to go back

**The app and the cloud change together.** Going back on only one side leaves students unable to sign in. Tell the AWS owner first, and follow the [approval package, section 6](RUNA_CLOUD_DEPLOYMENT_APPROVAL_PACKAGE.md). Note the time and the reason, and never mix versions within one stage.

## 9. One-lab fallback

Use it if only one lab or one professor is available, or if one lab fails its canary twice. It uses one administrator, one professor and a smaller group: 1–2 PCs, then 5, then up to 10. Report it as a single-laboratory evaluation.

**Do not fall back** because of a build, identity or attendance problem, since those would affect one lab just the same.

## 10. After each session

- [ ] Administrator runs **VERIFY INTEGRITY** in AUDIT and takes a screenshot.
- [ ] Professors compare records with the manual list.
- [ ] AWS owner saves the CloudWatch figures for that stage.
- [ ] Recorders hand in the sheets, with the build hash on each.
- [ ] Copy `%APPDATA%\pcu-lab-portal\startup-timings.log` from the sampled PCs.
