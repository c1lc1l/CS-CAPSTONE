# Runa field test protocol

How to run Runa on real lab PCs and turn what happens into Chapter 4 results. Follow it in order; the record sheets at the end are what the chapter's tables are built from. The one-time setup is in [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md); do that first.

## 0. Before each test day

1. Run `npm test` on the build you will deploy. Every suite must pass.
2. On the admin dashboard open **SETUP**. It must show every migration as applied and no banner at the top. If it does not, stop and fix that first (see the checklist).
3. Open **STATIONS**. Every PC you will use must be listed, assigned, and show **online**; no "unassigned" or "duplicate label" warnings. A PC that is missing has not had Runa started on it yet, or is running an old exe (use the **Latest** GitHub release). A PC with a warning about a changed hardware identity was cloned, re-imaged or swapped: check its label.
4. Check hostnames are unique (`hostname` in a terminal on each PC). Cloned lab images with identical hostnames count as one machine, which would hide shared-credential use (scenario B4). Lab PCs here are not restored on reboot, so also sign out of Runa at the end of every run: whatever a person does not sign out of stays open for the next person until the idle timeout.
5. Sign in as the professor with the **faculty code** for the class (an administrator creates the class and gives you the code: **CLASSES → Codes**). In **Classes** make sure the class exists with the right comlab, days, times and grace period; in **Roster** import the roster CSV (`student_email, student_no, full_name`; the **CSV template** button downloads one).
6. Use a different student for each behavior scenario so sessions do not blend. Each tester signs in with the class's student code and their own student number (they must be on the roster, or use their @pcu.edu.ph email to be recorded as a walk-in). Testers should know that signing in asks them to accept the privacy notice once.
7. Confirm **Win+V** clipboard history behavior (scenario C5) once per PC image before the first exam-mode test.

## 1. What each test checks

Run each scenario on a **separate PC and account** where possible, for at least one full class meeting. Do not coach the model: behave the way the scenario says and write down what you did and when.

| # | Scenario | What the tester does | What to check |
|---|---|---|---|
| A1 | On-time attendance | Sign in as a roster student before start + grace | Professor Live class: **PRESENT** with time in; admin Live Attendance lists the PC's assigned label |
| A2 | Late | Sign in after start + grace | **LATE** |
| A3 | Absent | Roster student never signs in; wait until class end | **ABSENT** after the end time; appears in Records |
| A4 | Walk-in | Sign in with a student not on the roster | **WALK-IN** |
| A5 | Left early | Sign out more than 15 min before the end | **LEFT EARLY** |
| A6 | Other lab | Sign in on a PC assigned to a different comlab | Student does **not** appear in this class or this lab's Live Attendance |
| A7 | Power loss | Sign in, then switch the PC off at the wall (do not sign out) | Within about 20-25 min the session shows an end time equal to the last heartbeat, and the student is no longer counted as present for the rest of class |
| B1 | Blocked website | Add a domain to the blocklist, then visit it in Chrome and try it in the site check | `url_blocked` / `browser_policy_enforcement` rows; Chrome closes; policy line "Blocked or risky websites" in the feed |
| B2 | USB | Insert a USB drive on a student PC | `usb_auto_scan_complete` (or `_threat`) row within about 15 s; tagged "USB / removable media" |
| B3 | Unattended | Sign in, then leave the PC untouched for the full session | Model band recorded (may stay NORMAL; see note) |
| B4 | Shared credentials | Sign in with the **same account on two PCs** at the same time | Both PC tiles show an alert ("signed in on more than one PC") in Monitoring and Command; `distinct_workstations` = 2 in the export; band recorded |
| B5 | Off hours | Use the lab outside its class schedule, if you are allowed to | Band recorded; if you cannot test it, mark it "not tested" |
| C1 | Exam mode on | Professor, while teaching in the lab: Start exam mode for 30 min | Within about 15 s, copy in Notepad then paste in another app produces nothing; alt-tab still works; tray balloon shown |
| C2 | Exam audit | After C1 | `exam_mode_enabled`, `exam_mode_started`, `exam_clipboard_history_disabled`, `exam_clipboard_blocked` rows; the row's detail has a count and kinds, **no clipboard text** |
| C3 | Cannot escape | During C1 try tray Quit and the window close button | Neither closes Runa |
| C4 | Exam ends | End it early in one run; let the timer expire in another | Copy-paste works again; `exam_mode_ended` and `exam_clipboard_history_restored` logged; Runa can be closed again |
| C5 | Win+V | During C1 copy text, then press Win+V | The copied text must **not** be offered. If it is, a Group Policy is forcing clipboard history on and overriding Runa's per-user setting: disable `AllowClipboardHistory` in the lab image and re-test, and report the limitation |
| C6 | Professor scope | Professor tries to start exam mode in a lab where they have no class right now | Refused with "only in a lab where they are teaching right now" |
| D1 | Professor request | Professor: **Ask IT to review** with a note | Request appears in the admin Approvals queue as a faculty request; faculty cannot lock or sign out machines |
| D2 | Audit integrity | Admin: Audit → **Verify integrity** after the day | Chain reports intact |
| E1 | PC-targeted lock | Admin flags a session (or proposes a lock) for one PC and approves it | Only that PC locks within about 10 s; other PCs in the lab are untouched |
| E2 | Station assignment | Admin changes a PC's label in **STATIONS** | The PC adopts it within about a minute; attendance rows afterwards carry the new label; the student-side fields are read-only |
| E3 | Duplicate label | Admin tries to give a second PC an already-used label | Refused, naming the PC that holds it |
| F1 | Wrong code | Sign in with a made-up class code, then with a real code on a PC in another lab, then after the class ended | Each refused with its own clear message; `login_failed` rows in the audit log |
| F2 | Student isolation | Student opens the audit panel in their dashboard | Shows only their own events |
| F3 | No DevTools | On the packaged build press Ctrl+Shift+I and F12 | Nothing opens |
| G1 | Student code | Student enters the class code and their student number during the class | Signed in, present for the professor; the session ends shortly after the class ends |
| G2 | Shared-PC hygiene | Student A signs out; student B signs in on the same PC | B is recorded as B; A's data is not visible; the PC holds no sign-in codes (the cache is blanked) |
| G3 | Roles | Professor (faculty code) and admin (email + passphrase) sign in | Each lands on their own dashboard; the student code never gives a faculty session; a student never reaches the faculty or admin routes |
| G3b | Guessing | Enter 9 wrong codes with the same student number | "Too many attempts" is shown; it clears after about ten minutes |
| G3c | Rotating a code | Professor or admin presses **New code** | The old code is refused immediately; the new one works |
| G4 | Privacy notice | New student signs in | Notice shown before anything else; **I do not agree** signs them out; accepting once is remembered for them on any PC, not for the PC |
| G5 | Idle sign-out | Student leaves the PC untouched | Warning at 25 minutes, signed out at 30; not during exam mode |
| G5d | Restart signs out | Student signed in; close Runa from the tray (no exam) or restart the PC; start Runa again | Opens at the sign-in screen; the student's attendance row is closed at the time Runa closed, and a `session_ended` or `logout` row explains why |
| G5e | Protection service ended | Student signed in; end `service.exe` in Task Manager | A `sidecar_stopped` row (high) appears in the admin feed within a minute; the service is back within seconds and USB/website checks continue |
| G5f | Two students, one PC | Student A saves a file with the assistant, signs out; student B signs in on the same PC and asks the assistant to list files | B sees only B's own (empty) folder |
| G5b | Staff idle on a lab PC | Professor signs in with the faculty code on an assigned lab PC and walks away | Warning at 55 minutes, signed out at 60, so the next student does not get the faculty dashboard |
| G5c | Offline queue | Unplug a signed-in student PC's network for 10 minutes, insert a USB, sign out, sign in as another student, reconnect | Within about 2 minutes of reconnecting, the first student's check-out and USB event appear in the cloud under the first student |
| G6b | Open lab | Outside class hours, admin issues a lab code with 20 uses; a student uses it with their @pcu.edu.ph email | Signed in under their own name, attendance row with no class (walk-in); without the email they are a visitor |
| G6 | Visitor code | Professor issues a code for the lab; a guest uses it on a PC in that lab and on a PC in another lab | Works in the right lab once (or as many times as set), refused in the other lab and after expiry or revoke |
| G7 | Sign-in gate | Admin turns on **Full-screen sign-in gate** for one PC | That PC is unusable until sign-in; after unplugging its network cable for over 3 minutes it opens up and logs `gate_fail_open` |
| H1 | Attendance correction | Professor marks an absent student **Excused** with a reason | Status shows EXCUSED with "corrected"; reason in Records and the CSV (`auto_status_before_correction`, `correction_reason`); **Undo** restores the computed status |
| H2 | Holiday / make-up | Professor marks a class day "No class" and adds a make-up meeting | The cancelled day is not counted absent; the make-up meeting is checked in against the roster |
| H3 | Term end | A class whose term has ended | No new absences are produced after the term end date |
| H4 | Exam summary | After C4 | **Last exam summary** shows attempt counts per student, no clipboard text |
| H5 | Containment result | Approve a lock (E1) and wait | **Approvals → History** moves from "Waiting for the machine" to "Done on <PC>" |
| I1 | Data export | Student: **Download my data** | A JSON file with their own records only |
| I2 | Erase | Admin: **ACCESS → Erase their data** for a test account | Their rows carry an alias, the account, roster entries and consent are gone, an audit row records it |

**Note on expectations.** The behavioural model was trained on a synthetic reference dataset and is a prototype. Its measured recall at threshold 0.7 on that dataset was highest for unattended sessions and shared credentials and lowest for USB use and off-hours access (`ml/behavioral/README.md`). Missed detections in B2, B3 and B5 are expected and are findings to report, not failures to hide. The policy line (not the model) is what explains a rule-based event.

## 2. Collecting the data

At the end of each test day:

1. Admin → **Audit** → **Reports** tab → choose the **Period** (the test day, or longer) → **Export field data**. This creates one CSV row per real student session. Keep the default (no emails). It records pseudonymous references only; keep your own sheet mapping tester names to the scenario they ran.
2. For every row, a reviewer fills **ground_truth** by reading the tester's sheet and the session, **without looking at the model's band**. Use:
   - `0` for ordinary use,
   - the behavior id when a policy-relevant behavior occurred: `usb_insertion`, `unattended_session`, `risky_url`, `credential_sharing`, `off_hours_access` or `exam_clipboard` (a plain `1` also works but loses the per-behavior table),
   - blank to leave a row out (it is counted as unlabelled).
   Put anything unusual in **reviewer_notes**.
3. Also export the attendance CSV from each class's **Records** tab and compare it with the paper sign-in sheet. Count disagreements.
4. Do not edit exported rows other than `ground_truth` and `reviewer_notes`.

## 3. Turning it into Chapter 4

Run the evaluator on every labelled export:

```bash
python ml/behavioral/evaluate_field.py exports/day1.csv exports/day2.csv --json field_results.json > field_results.md
```

It flags a session when `model_probability >= 0.7` (the deployed "malicious" band; the 0.3-0.7 `suspicious` band is a watch state, not a flag). The report gives:

| Table for the chapter | Where it comes from |
|---|---|
| Confusion matrix on real sessions | "Confusion matrix" section: TP, FP, FN, TN |
| Precision, recall, F1, specificity | Same section. **Every rate is printed with its counts and a 95% confidence interval.** Quote the counts and the interval, not just the percentage |
| Per-behavior detection | "Detection by behavior": how many of each scenario's sessions the model flagged |
| Threshold sensitivity | "Other thresholds" at 0.3 and 0.5 |
| Policy basis | The `behavior` and `policy_basis` columns of the export, counted by behavior |
| Attendance accuracy | Runa status vs the paper sign-in sheet: agreements / total, with the disagreements listed |
| Exam mode | C1-C6 as pass/fail with the audit rows as evidence |
| Latency | Seconds from the action to the audit row or lock taking effect, from your stopwatch notes |

The report ends with a "Read this before quoting these numbers" list (small sample, few positives, and so on). Keep those caveats in the chapter. Report these results next to, and clearly separate from, the synthetic-dataset metrics in `ml/behavioral/reports/`: state that the reference dataset is synthetic and that the field results are the measure of real-world behavior.

Chapter 5 should say which scenarios the model could and could not detect, which behaviors depend on rule-based enforcement instead, and which institutional policies are still **proposed baselines** (the **POLICY** tab shows each one's status and the document that adopts it).

## 4. Record sheets

**Test PC sheet** (one per PC)

| Field | Value |
|---|---|
| Hostname / assigned label / comlab | |
| App version / build date | |
| Sidecar badge green? | |
| Start with Windows on? | |
| Win+V result (C5) | |
| Tester | |

**Scenario log** (one row per run)

| Date | PC | Account | Scenario | Start | End | What was done | Expected | Observed | Pass / fail / not tested | Notes |
|---|---|---|---|---|---|---|---|---|---|---|

**Attendance reconciliation** (one per class meeting)

| Date | Class | Roster size | Runa present / late / absent / left early / walk-in | Paper sheet present / absent | Disagreements (name, Runa, paper) |
|---|---|---|---|---|---|

## 5. Known limits to state honestly

- The class roster comes from a CSV that someone imports; Runa cannot tell whether the CSV is correct.
- Workstations are told apart by hostname plus comlab. Cloned images with identical hostnames count as one machine.
- Exam mode clears the clipboard every 100 ms. A macro that copies and pastes faster than that, a photo of the screen, or typing the text by hand are not blocked.
- The export reads every audit row in the chosen period (24 hours to 30 days), so it is no longer limited to the latest 1,000 events. Exporting at the end of each test day is still the simplest routine.
- Events a PC records while the network is down are kept on that PC and uploaded when it is back (attendance and audit alike). A PC that never reconnects keeps them only locally.
- Sign-in is by class code, so identity is **self-asserted**: a student types their student number or email and nothing proves it is them. One student can sign in as another on the roster. The code, the lab, the schedule and the two-PC alert limit this; they do not prevent it. Roles come from a signed session token, so extracting the shared key from a PC does not let anyone act as staff.
- Lab PCs sign in to Windows automatically with a shared Windows account, so Runa cannot tell students apart until they sign in to Runa; nothing stops a student from using the PC without signing in unless **Full-screen sign-in gate** is on for it.
- Private browser windows leave no history and are not seen by the blocked-site probe unless Windows policy disables them.
- The OS idle time sent with each heartbeat is shown to the reviewer in the field export (`max_idle_min`) but the model was not trained on it.
- Time-based decisions (class in session, exam scope) use a fixed UTC+8 offset on the server.
