# Runa lab testing guidebook

For the team members who run the field tests in the PCU-Dasmariñas computer labs. Keep this open (on your phone or printed) while you test.

- **Benedict (Casio Gen Benedict C.) is the only programmer and the only administrator.** He holds the administrator passphrase, the server settings and the code. If something in this guide says "tell Benedict", stop that test and message him; do not try to fix it in the code, on AWS or in the database.
- This guide is about **doing** the tests. The full list of scenarios and how the results become Chapter 4 is in [FIELD_TEST_PROTOCOL.md](FIELD_TEST_PROTOCOL.md). The one-time lab setup (Benedict's job) is in [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md).

---

## 1. What you are testing, in one paragraph

Runa ("PCU Lab Portal") is a desktop app installed on each lab PC. Students sign in to it with a class code, and it records attendance. It watches for policy-relevant behavior (blocked websites, USB drives, shared accounts, unattended PCs). A professor can turn on exam mode, which stops copy-paste. Any containment (locking a PC, quarantining a USB drive) only happens after a person approves it. Every event goes into a tamper-evident audit log. Our job on test day is to **behave the way each scenario says, write down exactly what we did and when, and write down what Runa did**. A scenario where Runa misses something is a finding, not a failure. Record it honestly.

---

## 2. Who does what on test day

| Role | Who | Does |
|---|---|---|
| Administrator | Benedict | Signs in as admin, assigns PCs, creates classes and codes, approves locks/quarantines, exports the data |
| Professor | The class's real professor, or a teammate acting as one if Benedict has set that class up for a teammate | Signs in with the **faculty code**, watches attendance, starts exam mode |
| Testers | Teammates (and volunteer students) | Sign in as students and carry out the scenarios |
| Recorder | One teammate per lab | Fills the record sheets (section 7), keeps the stopwatch |

One person can test and record at once in a small run, but someone must always own the sheet.

---

## 3. Getting the app

### 3.1 Download it

1. The repository is **private**. You need to be a collaborator on `github.com/c1lc1l/CS-CAPSTONE`. If the link below shows "404", send Benedict your GitHub username so he can invite you, then accept the invite e-mail.
2. Open **Releases** on the repo page (right-hand side) and pick the one marked **Latest**. Do **not** use the older "demo build" pre-releases; they belong to the old version.
3. Download `PCU.Lab.Portal.1.0.0.exe` (about 190 MB) and `SHA256SUMS.txt`.
4. Optional but recommended: confirm the file is not damaged. In PowerShell, in the download folder:
   ```powershell
   Get-FileHash .\PCU.Lab.Portal.1.0.0.exe -Algorithm SHA256
   ```
   The hash must equal the long code in `SHA256SUMS.txt` (capital/small letters do not matter). If it differs, download again.

**Never** post the exe, the release link, or any code (class, faculty, lab, passphrase) in a public group chat, on Facebook, or anywhere outside the team. The exe carries the shared server key.

### 3.2 Put it on a lab PC

1. Copy the exe to the same place on every PC, for example `C:\Runa\PCU Lab Portal.exe` (a folder the shared student account can read). A `Runa_Folder` will appear next to it. That is where students' assistant files go, so leave it there.
2. Double-click it. The first start takes up to a minute (it unpacks itself); later starts are faster.
3. If Windows shows **"Windows protected your PC"**: click **More info → Run anyway**. The app is not code-signed (a paid certificate); this is expected.
4. If antivirus quarantines the exe, tell Benedict and the lab technician. Do not turn off antivirus yourself.
5. Benedict then assigns the PC in the admin **STATIONS** tab (comlab + label like `PC-01`). **Students cannot sign in on an unassigned PC**. That is by design.

---

## 4. Signing in

| Who | Types | Works only |
|---|---|---|
| Student | **Student code** for the class + their **student number** (or @pcu.edu.ph email) | On a PC in that class's lab, while the class is in session |
| Professor | **Faculty code** for the class | Their own class; it is a different code from the student one |
| Guest / open lab | **Lab code** (+ @pcu.edu.ph email for a student; blank for a guest) | In the lab the code was issued for, until it expires or runs out of uses |
| Admin | Email + passphrase | Benedict only |

- A new student sees a **privacy notice** once. They must accept it to continue. "I do not agree" signs them out, which is correct.
- Codes are 6 characters and never contain I, L, O, 0 or 1, so if you think you see an "O" it is a letter in a different shape. Check again.
- **Always sign out at the end of every run.** Lab PCs are not reset on reboot. Whatever you leave signed in stays open for the next person until the idle timeout (30 min for students, 60 min for staff).

---

## 5. Test day run sheet

### Before the class (30 minutes early)

1. Benedict confirms on the admin dashboard: **SETUP** has no red banner; **STATIONS** shows every PC you will use as assigned and **online**, with no "unassigned" or "duplicate label" warning.
2. On each PC you will use: Runa is open, the sign-in screen does **not** say "Cannot reach the Runa server", and there is no red clock banner.
3. The professor has the faculty code; the class's student code is ready to show.
4. The recorder has the sheets (section 7), a stopwatch (phone is fine) and knows which tester does which scenario. **Use a different student account for each behavior scenario** so sessions do not mix.
5. For the USB scenario, have a USB stick ready (see section 6, note on EICAR).

### During the class

1. Carry out each scenario exactly as written in [FIELD_TEST_PROTOCOL.md section 1](FIELD_TEST_PROTOCOL.md#1-what-each-test-checks). Do not "help" Runa (do not do things to make it detect you); do not hide either.
2. The recorder writes the **start time, the end time, what was done, and what Runa showed** for every run, while it happens, not from memory later.
3. For timing (latency) results: start the stopwatch at the action (USB inserted, exam started, lock approved) and stop it when Runa shows the result.
4. If something looks broken, check section 8 first. If it is not there, take a photo of the screen, write the time, and tell Benedict.

### After the class

1. Every tester signs out.
2. Benedict exports the field data and the attendance CSV (protocol section 2). The recorder hands over the sheets the same day.
3. Benedict runs **Audit → Verify integrity**; it must say intact.

---

## 6. The scenarios testers run most

Short form. The full table with every scenario and what counts as a pass is in the protocol.

| ID | You do | Pass looks like |
|---|---|---|
| A1 / A2 | Sign in before / after the grace period | Professor sees **PRESENT** / **LATE** |
| A5 | Sign out more than 15 min before class ends | **LEFT EARLY** |
| A6 | Use the code on a PC in a different lab | Refused: "That class is not in session on this PC right now…" or "That code is for a different lab." |
| B1 | Visit a blocked site in Chrome | The browser closes; an event appears in the admin feed |
| B2 | Insert a USB drive | Event in the admin **MONITORING** timeline within about 15 s |
| B4 | Same account on **two** PCs at the same time | Both PC tiles show "signed in on more than one PC" |
| C1–C5 | Professor starts exam mode | Within about 15 s, copy-paste stops; Win+V shows nothing copied; tray Quit and the close button do nothing; after it ends, copy-paste works again |
| E1 | Benedict locks one PC | Only that PC locks; others are untouched |
| F1 | Made-up code, wrong lab, after class | Each refused with its own message |
| G3b | 9 wrong tries with one student number | "Too many wrong attempts…"; works again after about 10 min |
| G5 | Leave a signed-in PC untouched | Warning at 25 min, signed out at 30 (not during exam mode) |
| G5d | Close Runa from the tray (no exam), start it again | Opens at the sign-in screen, not the previous student's dashboard |

**USB threat test (EICAR).** The EICAR file is a harmless, industry-standard test file that every antivirus recognizes as a "virus". Benedict prepares the stick. Windows Defender on the lab PC may delete it the moment the stick is inserted, before Runa sees it. If that happens, write it down as observed (it is a real finding about the lab setup) and tell Benedict. Do not disable Defender. Only use the stick Benedict gives you, and never open the file on your own laptop.

**What the model is expected to miss.** The behavior model is a prototype trained on a **synthetic reference dataset**. It is expected to be weaker on USB use and off-hours access. Missing those is a result to record, not something to redo until it "works". When you talk or write about the training data, always call it the **synthetic reference dataset**; never call it "simulated" and never present it as live data.

---

## 7. Record sheets

Copy these into a Google Sheet or print them. One **Test PC sheet** per PC, one **Scenario log** row per run, one **Attendance reconciliation** per class meeting. The exact columns are in [FIELD_TEST_PROTOCOL.md section 4](FIELD_TEST_PROTOCOL.md#4-record-sheets).

Rules for the sheets:

- Write what you **saw**, even if it looks wrong. "Nothing happened after 60 s" is a valid observation.
- Mark each run **pass / fail / not tested**. "Not tested" (with the reason) is better than guessing.
- Keep a private list mapping tester names to the scenario they ran. The export only has pseudonymous references, and this list is the only way to label it later.
- Do not edit the exported CSV except the `ground_truth` and `reviewer_notes` columns, and fill `ground_truth` **without looking at the model's band**.

---

## 8. Troubleshooting

Find the message or symptom, try the "You can do" column once, and if it does not fix it, **tell Benedict** with the details from section 9.

### Sign-in messages

| Message on screen | What it means | You can do |
|---|---|---|
| "Cannot reach the Runa server. Check the network…" | The PC has no internet, or the school network blocks the server | Check the cable / Wi-Fi; open any website in a browser. If browsers work but Runa does not, the firewall blocks `*.lambda-url.ap-southeast-1.on.aws`. Tell Benedict and the lab technician |
| "The Runa server is busy right now…" | Too many requests at once | Wait 10 seconds and try again. If it keeps happening for a whole lab, tell Benedict |
| "This PC has not been assigned to a lab yet…" | Benedict has not assigned this PC in STATIONS | Tell Benedict the PC's label/desk; he assigns it, and it takes effect within about a minute |
| "That code is not valid…" | Typo, or the code was replaced with **New code** | Re-type carefully (no I, L, O, 0, 1). Ask the professor for the current code |
| "That code has expired…" / "…already been used the maximum number of times" | Lab/visitor code ran out | Ask whoever issued it for a new one |
| "That code is for a different lab." | Right code, wrong room | Use a PC in the class's own lab. In test A6 / F1 this message is the **pass** |
| "That class is not in session on this PC right now…" | Outside the class time, or the PC is in another lab | Check the class time and the PC's lab. Before/after class, an open-lab code is needed |
| "That student number is not on this class's list…" | Not on the imported roster | Try the @pcu.edu.ph email (they become a walk-in). If they should be on the roster, tell the professor/Benedict |
| "Too many wrong attempts. Wait about ten minutes…" | Rate limit after repeated wrong tries | Wait 10 minutes. In test G3b this is the **pass**. Note: about 40 failures from one lab network locks out the whole network briefly, so don't let many people guess at once |
| "Sign-in was refused. This copy of Runa does not have the right server key." | Wrong or old exe | Replace it with the exe from the **Latest** release |
| "The Runa server is not fully set up yet." / "…not set up on the server yet." | Server configuration problem | Tell Benedict immediately; nobody can sign in until he fixes it |
| "This account has been disabled." | Benedict disabled or erased that account | Use another test account; tell Benedict if it was not meant to be disabled |
| "You were signed out because the PC was idle." | Idle timeout (30 min student, 60 min staff) | Sign in again. In test G5 this is the **pass** |
| "Your session expired." / "…no longer valid." | The class ended, or the session was ended remotely | Sign in again if the class is still running |

### Other problems

| Symptom | Likely cause | You can do |
|---|---|---|
| Red banner: "This PC's clock is about N minutes behind/ahead…" | Windows time is wrong | Ask the lab technician to turn on Windows time sync; attendance times on that PC are unreliable until fixed. Note it on the PC sheet |
| Badge says **"Security service offline"** | The background protection service (`service.exe`) stopped | Wait 15 seconds; it restarts by itself. If it stays offline, close Runa from the tray and start it again (not during an exam). Still offline → tell Benedict |
| The PC does not appear in STATIONS | Runa has not been started on it, or it is the old exe | Start the **Latest** exe on that PC and wait a minute |
| STATIONS warns "duplicate label" or "hardware identity changed" | Two PCs share a name, or a PC was cloned/swapped | Tell Benedict which desk; he relabels it. Two PCs with the same Windows hostname count as one machine and spoil test B4 |
| Exam mode started but copy-paste still works after 30 s | The PC is not in the professor's lab, the exam has not reached it yet, or the PC is offline | Check the PC is assigned to that lab and online; wait up to 30 s; write down the time it took |
| Win+V still shows copied text during exam (C5) | A Windows Group Policy forces clipboard history on | Record it as **fail**, note "policy overrides". Benedict / the technician turns off `AllowClipboardHistory` in the lab image |
| Can't close Runa | Exam mode is on (by design), or you are using the window X | Wait for the exam to end, then use **tray icon → Quit** |
| Lock approved but the PC did not lock | Nobody was signed in on that PC (locks to empty PCs never run), or it is offline | Check someone is signed in and the PC is online. **Approvals → History** says "Waiting for the machine" until it runs |
| USB inserted, nothing in the admin timeline after 30 s | No student signed in on that PC, the security service is offline, or Defender removed the file first | Check sign-in and the badge; note what happened |
| A blocked site in a private / incognito window was not caught | Known limit: private windows leave no history | Record it. It only works once Windows policy disables private browsing |
| Assistant is slow or says it cannot answer | AI server busy, or the network | Wait and ask again once. Do not rely on the assistant for any measured result |
| The app freezes or shows an error screen | A bug | Photo of the screen + the time, close from the tray / Task Manager, restart Runa, tell Benedict |
| The first start takes a long time | Normal for this kind of exe (it unpacks itself) | Wait up to a minute |

### Never do these

- Do not edit, delete or "clean up" anything in the Supabase or AWS consoles, even if you have access.
- Do not share the faculty code with students, or any code outside the room.
- Do not end Runa in Task Manager except when running scenario G5e on purpose.
- Do not install a different exe than the **Latest** release.

---

## 9. Reporting a problem to Benedict

Send one message per problem with:

```
What:      (one sentence: what you expected vs what happened)
When:      (date and exact time, e.g. 2026-10-20 09:14)
Where:     (comlab + PC label, e.g. Comlab 3 / PC-07)
Who:       (role and which test account; not the code)
Scenario:  (ID from the protocol, e.g. C1)
Message:   (exact text on screen, or "none")
Photo:     (attach a phone photo of the screen)
Repeat?:   (did it happen again when you tried once more?)
```

The exact time and PC label matter most: Benedict finds the matching rows in the audit log by those two.

---

## 10. Quick reference

| Thing | Value |
|---|---|
| Student idle sign-out | warning 25 min, out at 30 min |
| Staff idle sign-out (assigned lab PC) | warning 55 min, out at 60 min |
| Session length | student up to class end + 30 min (max 8 h); visitor 4 h; staff 10 h |
| Exam mode reaches PCs | within about 15 s |
| USB event in admin timeline | within about 15 s |
| PC lock after approval | within about 10–20 s |
| Station label change reaches the PC | within about 1 minute |
| Wrong-try lockout | 8 per student number, about 40 per lab network, 5 per admin email, in 10 minutes; clears after about 10 minutes |
| Sign-in gate opens if the cloud is unreachable | after 3 minutes |
| Code format | 6 characters, no I, L, O, 0, 1 |
