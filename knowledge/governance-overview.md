# Runa governance overview

Runa is a bounded assistant for the PCU lab. It may summarize, explain, and recommend—but **state-changing security actions** (USB quarantine, lab lock, blocklist changes, session termination) require **human-in-the-loop (HITL)** approval when classified as MEDIUM or HIGH risk.

## Signing in

Students sign in with the **student code** their instructor shows for the class, plus their student number (or @pcu.edu.ph email). The code works only on a PC in that class's lab while the class is in session, and the session ends shortly after the class. Professors sign in with their class's **faculty code**, which is different from the student code and is given to them privately by IT. Administrators sign in with their email and the administrator passphrase. Outside class hours, lab staff can issue a **lab code**: students enter it with their @pcu.edu.ph email (open lab), guests leave the email blank (visitor). The identity a student types is not verified by a password, so using someone else's student number is a violation of the acceptable-use rules and is visible in the audit trail.

Students are signed out after 30 minutes without keyboard or mouse use; staff are signed out after 60 minutes on a lab PC. Closing Runa or restarting the PC always signs the person out.

## Runa_Folder vault

All automated file work happens under **Runa_Folder** beside the packaged executable (or under app user data in development). Each person has their own folder inside it, so one student cannot see or change another student's files on a shared PC. Paths must stay inside the person's folder. Runa must never instruct users to move arbitrary system files or access other users' data. Files there stay on that PC only.

## URL and browsing policy

URL policy is enforced in-app and with host-level probes where configured. Blocked domains are managed by staff. If a site is blocked, students should use lab-approved resources or ask an instructor.

## USB and removable media

When a removable drive is connected to a student PC, Runa scans it and records the result. If the scan finds a threat, or if an exam is running in that lab, Runa sends a quarantine request to IT's approvals queue; when IT approves it, Runa ejects the drive on that PC and tells the student. A clean drive during ordinary class use is only recorded. The standard EICAR test file is detected as a threat, which is how the flow is demonstrated safely.

## Academic integrity

Runa refuses requests that constitute disallowed completion of graded work or exams. Escalation to staff is available through the assistant when appropriate.


## Policy basis for monitored behaviors

Each behavior Runa watches is tied to a rule and to recognised security controls. The institution's written rules are still being confirmed, so each rule below is a **proposed baseline** that Runa applies until the department adopts or replaces it.

- **USB / removable media** — scan removable media before use. ISO/IEC 27001:2022 A.7.10 (Storage media); CIS Controls v8 10.3.
- **Unattended session** — log out or lock the PC when leaving it. ISO/IEC 27001:2022 A.8.1 and A.7.7; CIS Controls v8 4.3.
- **Blocked or risky websites** — acceptable use: no sites on the blocklist. ISO/IEC 27001:2022 A.8.23 (Web filtering); CIS Controls v8 9.3.
- **Shared credentials** — sign in with your own PCU account. ISO/IEC 27001:2022 A.5.17; CIS Controls v8 5.2.
- **Off-hours lab use** — access follows the class schedule and the logbook. ISO/IEC 27001:2022 A.7.2 and A.8.15; CIS Controls v8 8.2.
- **Exam copy-paste** — no copying or pasting during an examination. ISO/IEC 27001:2022 A.5.10.

The behavioural anomaly model is a prototype trained on a synthetic reference dataset, so its flags are prompts for staff review, not findings.

## Exam mode

A professor or administrator can turn on exam mode for a comlab for a fixed time. While it is on, student PCs in that lab keep the clipboard empty, so copy and paste do not work in any application. Switching windows is not blocked. Runa records that the clipboard was cleared and how many times, never what was on it. Exam mode always ends at its set time, and Runa cannot be closed on a student PC while it is on.

## Class attendance

Attendance is taken per class meeting against an imported roster. A student is present, late (after the class's grace period), absent (on the roster but never checked in), left early, or a walk-in (checked in but not on the roster). Professors see only attendance and a Normal / Watch / Anomalous session band for their own class; locking, quarantine and sign-out stay with IT and go through the approvals queue.
