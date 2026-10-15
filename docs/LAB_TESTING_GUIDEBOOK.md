# Runa lab testing guidebook

For the team members who run the field tests in the PCU-Dasmariñas computer labs **on their own**. Benedict (the only programmer) will not be in the lab. Everything needed to set up the lab, run the tests, fix the usual problems and hand over the data is in this guide. Keep it open (phone or printed) while you test.

- The full scenario list and how results become Chapter 4 are in [FIELD_TEST_PROTOCOL.md](FIELD_TEST_PROTOCOL.md). This guide tells you **how** to do each part; the protocol is the reference for **what counts as a pass**.
- Contact Benedict only for the problems listed in [section 11](#11-when-to-contact-benedict). For everything else, this guide has the fix, or the scenario is marked "not tested" and you carry on.

---

## 0. Handover from Benedict (done once, before he steps away)

The team cannot do these themselves.

- [x] Teammates invited as **collaborators** on `github.com/c1lc1l/CS-CAPSTONE` (the repo is private). Accept the invite e-mail if you have not yet.
- [x] Lab administrators set on the server (2026-10-15): **mrpardinas@pcu.edu.ph** (Pardiñas) and **ncrgrospe@pcu.edu.ph** (Grospe). Agree between you who is lab lead and who is backup on each test day.
- [x] Both have the **administrator passphrase** (given privately). **Each of you: sign in once on the Admin tab with your own email + the passphrase before the first test day** to confirm it works.
- [x] Supabase row-level security checked: every table `true`.
- [ ] On that first admin sign-in, open **SETUP** and confirm there is no red banner.

These two accounts are set on the server, so they cannot be removed or demoted from the ACCESS tab, and they never need re-adding. The lab lead has every admin power Benedict has inside the app. Nothing in this guide needs AWS, Supabase, GitHub code or a terminal, except the optional analysis in section 9.4.

---

## 1. What you are testing

Runa ("PCU Lab Portal") is a desktop app on each lab PC. Students sign in with a class code and Runa records attendance. It watches for policy-relevant behavior (blocked websites, USB drives, shared accounts, unattended PCs). A professor can turn on exam mode, which stops copy-paste. Containment (locking a PC, ejecting a USB drive) only happens after an administrator approves it. Every event goes into a tamper-evident audit log.

Our job: **behave exactly as each scenario says, write down what we did and when, and write down what Runa did.** When Runa misses something, that is a finding for the thesis, not a failure to hide or redo until it "works".

When talking or writing about the model's training data, always call it the **synthetic reference dataset**. Never call it "simulated", and never present it as live data.

---

## 2. Roles

| Role | Who | Does |
|---|---|---|
| **Lab lead** (administrator) | Pardiñas or Grospe (the other is backup) | Assigns PCs, creates classes and codes, approves containment, exports data, makes the call when something goes wrong |
| **Professor** | The class's real professor, or a teammate acting as one | Signs in with the **faculty code**, watches attendance, starts exam mode, issues visitor codes |
| **Testers** | Teammates and volunteer students | Sign in as students and carry out the scenarios |
| **Recorder** | One teammate per lab | Fills the record sheets (section 8), keeps the stopwatch |
| **Reviewer** | A teammate who did **not** test that day | Labels the exported data afterwards (section 9.2) |

In a small run one person can test and record, but someone must always own the sheet. The lab lead should not also be a tester in the same run.

---

## 3. Getting the app

### 3.1 Download

1. Open the repo on GitHub → **Releases** (right side) → the one marked **Latest**. Ignore the older "demo build" pre-releases.
2. Download `PCU.Lab.Portal.1.0.0.exe` (about 190 MB) and `SHA256SUMS.txt`.
3. Check the file is not damaged. In PowerShell, in the download folder:
   ```powershell
   Get-FileHash .\PCU.Lab.Portal.1.0.0.exe -Algorithm SHA256
   ```
   The hash must match the code in `SHA256SUMS.txt` (upper/lower case does not matter). If not, download again.
4. If Benedict later publishes a newer release, use that one on **every** PC. Never mix versions in one test day.

Never post the exe, the release link, or any code or passphrase outside the team. The exe carries the shared server key.

### 3.2 Put it on each lab PC

1. Copy the exe to the same place on every PC, e.g. `C:\Runa\PCU Lab Portal.exe`, in a folder the shared student account can read. A `Runa_Folder` appears next to it (students' assistant files). Leave it.
2. Double-click it. The first start can take up to a minute (it unpacks itself).
3. **"Windows protected your PC"** → **More info → Run anyway**. The app is not code-signed; this is expected.
4. If antivirus quarantines the exe, ask the lab technician to allow it. Do not turn off antivirus yourself.
5. The PC now waits to be assigned (section 5.2). Students cannot sign in until it is.

---

## 4. Signing in

| Who | Types | Works only |
|---|---|---|
| Student | **Student code** for the class + their **student number** (or @pcu.edu.ph email) | On a PC in that class's lab, while the class is in session |
| Professor | **Faculty code** for the class | For that class; different from the student code |
| Open lab / guest | **Lab code** (+ @pcu.edu.ph email for a student; blank for a guest) | In the lab it was issued for, until it expires or runs out |
| Lab lead | Own email + administrator passphrase (Admin tab) | Any PC |

- A new student sees a **privacy notice** once and must accept it. "I do not agree" signs them out (correct behavior).
- Codes are 6 characters and never contain I, L, O, 0 or 1.
- **Sign out at the end of every run.** Lab PCs are not reset on reboot; anything left signed in stays open for the next person until the idle timeout. The lab lead especially must never leave an admin session open on a lab PC.
- Five wrong passphrases for one admin email locks that email for about 10 minutes. The backup lead can sign in meanwhile.

---

## 5. One-time lab setup (lab lead)

Do this on a day before the first test, in the lab.

### 5.1 Check the server

Admin dashboard → **SETUP**: every migration applied, no red banner. If there is a red banner, stop: this is a "contact Benedict" problem.

### 5.2 Assign every PC (STATIONS)

1. Start Runa on every lab PC you will use (section 3.2).
2. On any PC, sign in as admin → **STATIONS**. Each new PC shows as **UNASSIGNED**.
3. For each one: pick its **comlab**, type its label (`PC-01`, `PC-02`… matching the sticker or desk), press **Assign**. Use the hostname shown to match the right desk; if unsure, open a terminal on that PC and type `hostname`.
4. Turn on **Start at Windows sign-in** for each PC (Runa starts by itself for the next student).
5. Optional: **Full-screen sign-in gate** makes the PC unusable until someone signs in. Use it on PCs for scenario G7, or all PCs if the lab allows.
6. Done when: no "unassigned" or "duplicate label" warning remains and every PC shows online. Changes reach a PC within about a minute.

**Two PCs with the same hostname** count as one machine and ruin scenario B4. Ask the technician to rename one, or do not use it.
**Forget** removes a PC that will not be used (retired, re-imaged, or a laptop that ran Runa once). **Release** un-assigns a PC.

### 5.3 Check each PC once (with the lab technician)

| Check | How | If it fails |
|---|---|---|
| Network | Runa's sign-in screen does **not** say "Cannot reach the Runa server" | Technician must allow `*.lambda-url.ap-southeast-1.on.aws` through the firewall |
| Clock | No red "This PC's clock is about N minutes…" banner | Technician turns on Windows time sync |
| Clipboard history off | Scenario C5 later; or technician sets `AllowClipboardHistory = 0` by policy | Record C5 as a finding |
| Private browsing off | Technician sets the browser policies in [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md) step 5 | Private windows are not seen; record it as a known limit |
| Standard user | The shared student Windows account is not an administrator | Note it on the PC sheet |

Fill one **Test PC sheet** (section 8) per PC while you do this.

### 5.4 Create the classes (CLASSES)

1. Admin → **CLASSES** → new class. Fill **Subject**, **Course code**, **Section**, **Term**, **Professor name**, **Professor email**, **Comlab**, **Meeting days**, **Start**, **End**, **Late after (min)**, and term start/end if known. **Create class**.
   - If a teammate is acting as professor, put the teammate's email.
   - For testing outside a real class, create a test class whose days and times cover your test session.
2. Open the class → **Roster** → **CSV template** to download the format (`student_email, student_no, full_name`). Fill it with the testers (and real students if the class is real) and import it.
3. **Codes**: the **student code** is shown to the class; **Show** reveals the **faculty code**, which goes **only** to the professor, privately. **New code** replaces a code immediately if it leaks.
4. Add holidays or make-up meetings in the class calendar if needed (scenario H2).

### 5.5 Open-lab and visitor codes (ACCESS → Lab codes)

For testing outside class hours (G6b) or guests (G6): ACCESS → **Lab codes** → choose the lab, the **uses** and **valid for**, **Issue code**. **Revoke** ends it early. A professor can issue visitor codes only during their own class.

### 5.6 Policies

**POLICY** shows each behavior as **proposed baseline** until a document reference is recorded. Leave it that way unless IT gives you the written policy; then record the document. Do not invent a reference.

---

## 6. Test day run sheet

### Before the class (30 minutes early)

1. Lab lead signs in as admin: **SETUP** no banner; **STATIONS** every PC assigned and online, no warnings.
2. On each PC: Runa is open at the sign-in screen, no "Cannot reach the Runa server", no red clock banner, badge says **Security service OK**.
3. Professor has the faculty code; the student code is ready to show.
4. Recorder has the sheets, a stopwatch and the list of which tester runs which scenario. **Use a different student account for each behavior scenario** so sessions do not mix.
5. Lab lead keeps the admin dashboard open on one PC (ideally not a student PC in the scenario) on **MONITORING** for that lab.

### During

1. Run each scenario exactly as written in [FIELD_TEST_PROTOCOL.md section 1](FIELD_TEST_PROTOCOL.md#1-what-each-test-checks) (how-to in section 7 below). Do not "help" Runa; do not hide from it either.
2. The recorder writes **start time, end time, what was done, what Runa showed**, during the run, not from memory.
3. Latency: start the stopwatch at the action (USB in, exam started, lock approved) and stop it when Runa shows the result.
4. Something wrong? Section 10. Not fixed in 5 minutes → mark the scenario **not tested (reason)**, take a screen photo, note the time and PC, and **move on**. Do not let one problem eat the session.

### After

1. Every tester signs out. The lab lead signs out last.
2. Lab lead does section 9 the same day (exports and integrity check).

---

## 7. How to run each scenario group

Pass criteria are in the protocol table. These are the steps that need the lab lead or professor.

**A: Attendance (A1–A7).** Testers sign in at the times the scenario needs (before / after `start + late after`, never, leave early, wrong lab). Professor watches **Live class**. A7 (power loss): switch the PC off at the wall while signed in; check 20–25 minutes later.

**B1: Blocked website.** Lab lead → **MONITORING** → URL checker: enter the domain → it queues a blocklist request → **APPROVALS** → approve. Then the tester visits the domain in Chrome. Pass: the browser closes and an event appears in the feed.

**B2: USB.** Tester signed in, inserts a USB drive. Pass: event in the **MONITORING** timeline within about 15 s.
*Threat variant (quarantine).* Uses the standard harmless **EICAR** antivirus test file (eicar.org → "Download Anti Malware Testfile"). Windows Defender usually deletes it the moment it is downloaded or the stick is inserted, before Runa sees it. **Do not disable Defender.** Try once; if Defender removes it, record "Defender removed the test file first; quarantine flow not tested in field" (a real finding about defense in depth) and continue. If it works: **APPROVALS** shows a quarantine request for that PC → approve → the drive is ejected on the student PC and the timeline shows "USB drive ejected".

**B3 / B5: Unattended / off-hours.** Just do it and record the risk band shown. B5 only if the lab allows use outside the schedule (use a lab code); otherwise "not tested".

**B4: Shared credentials.** Same student account on two PCs at the same time. Pass: both tiles show "signed in on more than one PC".

**C1–C6: Exam mode.** Professor dashboard → open the class → **Start exam mode** → set the duration → **Confirm: start**. Within about 15 s test copy-paste (Notepad → another app), Win+V (C5), tray Quit and the window X (C3). **End exam mode** early once, and let the timer run out once (C4). Afterwards check **Last exam summary** (H4). C6: professor tries in a lab where they have no class now. Pass: refused.

**D1: Professor request.** Professor → **Ask IT to review** → note → **Send to IT**. Pass: it appears in admin **APPROVALS** as a faculty request.

**E1 / H5: Lock one PC.** Needs a flagged PC (B4 flags one). Lab lead → **MONITORING** → the **SYSTEM FLAG** alert → **CONTAIN SESSION (GOVERNED)** → **APPROVALS** → approve. Pass: only that PC locks; **APPROVALS → HISTORY** changes from "Waiting for the machine" to "Done on <PC>". A PC with nobody signed in never runs a lock (known limit).

**E2 / E3: Station labels.** Lab lead changes a PC's label in **STATIONS** (E2), then tries to give a second PC the same label (E3, must be refused). Put the labels back afterwards.

**F1–F3, G1–G7: Sign-in and session.** Testers follow the protocol table. G3b: 9 wrong tries with one student number, then wait 10 minutes. G5 / G5b: leave a PC untouched (30 / 60 minutes); run them in parallel with other scenarios. G5e: end `service.exe` in Task Manager (only for this scenario). G7: unplug the network cable of a gated PC for more than 3 minutes.

**H1–H3: Corrections and calendar.** Professor → class → attendance → **Correct** (e.g. Excused, with a reason) → **Undo** to restore. Calendar for H2. H3 needs a class whose term has ended (create a test class with a past term end).

**I1 / I2: Privacy.** I1: tester → **Download my data**. I2: lab lead → **ACCESS** → **Erase their data**, **only on a test account made for this** (type the email again to confirm). It cannot be undone.

**Approvals rule.** The lab lead approves only requests that a scenario intentionally created. Anything unexpected: **Reject**, and write it on the scenario log with the time.

---

## 8. Record sheets

Make a shared Google Sheet with three tabs, columns exactly as in [FIELD_TEST_PROTOCOL.md section 4](FIELD_TEST_PROTOCOL.md#4-record-sheets):

- **Test PC sheet**: one row per PC (hostname, label, comlab, app version, badge OK, start-with-Windows, Win+V result, tester).
- **Scenario log**: one row per run (date, PC, account, scenario, start, end, what was done, expected, observed, pass / fail / not tested, notes).
- **Attendance reconciliation**: one row per class meeting (Runa counts vs the paper sign-in sheet, and every disagreement).

Rules:

- Write what you **saw**, even if it looks wrong. "Nothing happened after 60 s" is an observation.
- **Not tested + reason** is always better than a guess.
- Keep a private tab mapping tester names → accounts → scenarios. It is the only way to label the export later. Do not share it outside the team.
- Keep a **paper sign-in sheet** for every real class meeting (needed for attendance accuracy).

---

## 9. After each test day (lab lead)

### 9.1 Export

1. Admin → **AUDIT** → **VERIFY INTEGRITY**. It must report intact. Screenshot it. If it does not, contact Benedict and do not delete anything.
2. **AUDIT** → **Reports** → **Field data export** → choose the **Period** covering the test day → **Export field data**. Leave **Include student email** off.
3. Each class → **Records** → **Export CSV** (attendance).
4. Save all files in the team's shared drive folder, named by date, e.g. `2026-10-20_field.csv`, `2026-10-20_CS4A_attendance.csv`. **Never** commit them to the GitHub repo.

### 9.2 Label the field export (reviewer)

Open a **copy** of the field CSV in Excel / Google Sheets. For each row, using the scenario log and the name mapping, **without looking at the model's band or probability**, fill `ground_truth`:

| Value | When |
|---|---|
| `0` | Ordinary use |
| `usb_insertion`, `unattended_session`, `risky_url`, `credential_sharing`, `off_hours_access`, `exam_clipboard` | That behavior happened in the session |
| blank | Leave the row out (counted as unlabelled) |

Anything unusual goes in `reviewer_notes`. Do not change any other column. Save as CSV (UTF-8).

### 9.3 Attendance accuracy

Compare each attendance CSV with the paper sheet; fill the reconciliation tab (agreements / total, every disagreement listed).

### 9.4 Results for Chapter 4 (optional; Benedict can do it remotely)

Needs Python 3 (no extra packages) and a copy of the repo (GitHub → **Code → Download ZIP**). In a terminal in the repo folder:

```bash
python ml/behavioral/evaluate_field.py path/to/day1_labelled.csv path/to/day2_labelled.csv --json field_results.json > field_results.md
```

`field_results.md` has the confusion matrix, rates with counts and 95% intervals, per-behavior detection and the caveats. Keep the caveats in the chapter. How each table maps to the chapter is in [FIELD_TEST_PROTOCOL.md section 3](FIELD_TEST_PROTOCOL.md#3-turning-it-into-chapter-4). If you skip this, put the labelled CSVs in the shared drive and tell Benedict.

---

## 10. Troubleshooting

Try the fix once. If it does not work within 5 minutes, mark the scenario **not tested (reason)** and continue; check section 11 to see whether Benedict needs to know.

### Sign-in messages

| Message | Meaning | Fix |
|---|---|---|
| "Cannot reach the Runa server…" | No internet, or the network blocks the server | Check the cable / Wi-Fi; open a website in a browser. Browser works but Runa doesn't → technician allows `*.lambda-url.ap-southeast-1.on.aws`. Whole lab offline → reschedule |
| "The Runa server is busy right now…" | Many requests at once | Wait 10 s, try again. If it keeps happening across the lab, have fewer people use the assistant and stagger sign-ins |
| "This PC has not been assigned to a lab yet…" | Not assigned in STATIONS | Lab lead assigns it (5.2); wait a minute |
| "That code is not valid…" | Typo, or the code was replaced | Re-type (no I, L, O, 0, 1). Get the current code from **CLASSES → Codes** |
| "That code has expired…" / "…used the maximum number of times" | Lab/visitor code ran out | Issue a new one (5.5) |
| "That code is for a different lab." | Right code, wrong room | Use a PC in the class's lab. In A6 / F1 / G6 this is the **pass** |
| "That class is not in session on this PC right now…" | Outside class time, or the PC is in another lab | Check the class days/times in CLASSES and the PC's comlab in STATIONS. Edit the class times if they are wrong; outside class hours use a lab code |
| "That student number is not on this class's list…" | Not on the roster | Use the @pcu.edu.ph email (walk-in), or add them to the roster CSV and re-import |
| "Too many wrong attempts…" | Rate limit (8 per student number, ~40 per lab network, 5 per admin email in 10 min) | Wait 10 minutes. In G3b this is the **pass**. Don't let many people guess codes at once: the whole lab network can be locked briefly |
| "Sign-in was refused. This copy of Runa does not have the right server key." | Wrong or old exe | Replace it with the **Latest** release |
| "That email and passphrase did not match an administrator." | Typo, or the email was not made admin | Re-type; use the backup lead; check section 0 was done |
| "The Runa server is not fully set up yet." / "…not set up on the server yet." | Server configuration | **Contact Benedict** (section 11) |
| "This account has been disabled." | Account blocked or erased | Lab lead: **ACCESS → Accounts**, turn it back on (unless it was erased in I2). Use another test account meanwhile |
| "You were signed out because the PC was idle." | Idle timeout | Sign in again. In G5 this is the **pass** |
| "Your session expired." / "…no longer valid." | Class ended, or session ended remotely | Sign in again if the class is still running |

### Other problems

| Symptom | Likely cause | Fix |
|---|---|---|
| Red clock banner | Windows time is wrong | Technician turns on time sync; note it on the PC sheet; attendance times on that PC are unreliable until fixed |
| Badge **"Security service offline"** | Background service stopped | Wait 15 s (it restarts itself). Still offline → tray icon → Quit (not during an exam) and start Runa again. Still offline → don't use that PC for USB/website scenarios; note it |
| PC missing from STATIONS | Runa not started there, or old exe | Start the Latest exe; wait a minute |
| "Duplicate label" / "hardware identity changed" | Two PCs share a label, or a PC was cloned/swapped | Fix the label in STATIONS; check the sticker on the desk |
| Exam mode on, copy-paste still works after 30 s | PC not in the professor's lab, offline, or not signed in | Check the PC's comlab and online status; record the time it took |
| Win+V shows copied text during exam (C5) | Group Policy forces clipboard history on | Record **fail**: "policy overrides Runa". Technician can disable `AllowClipboardHistory` |
| Can't close Runa | Exam mode on (by design), or you used the window X | Wait for the exam to end; then tray icon → Quit |
| Lock approved, PC did not lock | Nobody signed in on it, or offline | Check both; HISTORY says "Waiting for the machine" until it runs |
| USB in, nothing in the timeline after 30 s | No student signed in, service offline, or Defender removed the file | Check sign-in and the badge; record what happened |
| Blocked site in a private window not caught | Known limit | Record it |
| Assistant slow or not answering | AI server busy, or network | Ask once more. Never use the assistant for a measured result |
| Admin dashboard shows a red SETUP badge | Server problem | **Contact Benedict**; continue with scenarios that still work |
| Error screen or freeze | A bug | Photo + time, close via tray / Task Manager, restart Runa, continue. Report it at the end of the day (section 11) |
| First start is slow | Normal (it unpacks itself) | Wait up to a minute |

### Never do these

- Do not edit or delete anything in the Supabase, AWS or GitHub settings, even if you have access.
- Do not share the faculty code with students, or any code / the passphrase outside the room.
- Do not end Runa in Task Manager except for scenario G5e.
- Do not use **Erase their data** on a real person's account.
- Do not edit the exported CSVs except `ground_truth` and `reviewer_notes`, and work on a copy.
- Do not install anything other than the **Latest** release exe.

---

## 11. When to contact Benedict

Only for these. Everything else: fix it with section 10 or mark "not tested" and continue.

| Problem | Urgency |
|---|---|
| Nobody can sign in on any PC, and the network is fine | Same day (test day is lost otherwise) |
| "The Runa server is not fully set up yet" / red SETUP banner | Same day |
| **VERIFY INTEGRITY** does not report intact | Same day; delete nothing |
| Both lab leads are locked out or forgot the passphrase | Same day |
| A bug that keeps coming back (error screen, freeze, wrong data) | End of the day, with the report below |
| A new release is needed | End of the day |

Send one message per problem:

```
What:      (expected vs what happened, one sentence)
When:      (date and exact time, e.g. 2026-10-20 09:14)
Where:     (comlab + PC label, e.g. Comlab 3 / PC-07)
Who:       (role and test account; never the code or passphrase)
Scenario:  (protocol ID, e.g. C1)
Message:   (exact text on screen, or "none")
Photo:     (phone photo of the screen)
Repeat?:   (did it happen again when you tried once more?)
What we did meanwhile: (e.g. marked C1 not tested, continued with A and B)
```

Exact time and PC label matter most: they are how the audit rows are found remotely.

---

## 12. Quick reference

| Thing | Value |
|---|---|
| Student idle sign-out | warning 25 min, out at 30 min (not during exam mode) |
| Staff idle sign-out (assigned lab PC) | warning 55 min, out at 60 min |
| Session length | student up to class end + 30 min (max 8 h); visitor 4 h; staff 10 h |
| Exam mode reaches PCs | about 15 s |
| USB event in admin timeline | about 15 s |
| PC lock after approval | about 10–20 s |
| STATIONS change reaches the PC | about 1 minute |
| Power-loss session closes | about 20–25 min |
| Wrong-try lockout | 8 per student number, ~40 per lab network, 5 per admin email in 10 min; clears after ~10 min |
| Sign-in gate opens if cloud unreachable | after 3 minutes |
| Offline events upload after reconnect | within about 2 minutes |
| Code format | 6 characters, no I, L, O, 0, 1 |
| Model "flag" threshold | probability ≥ 0.7 (0.3–0.7 is "suspicious", a watch state) |
