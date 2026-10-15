# Runa defense demo script

About 12 minutes, live, on the real system. Every step below was checked against the current build; the on-screen labels are written exactly as they appear.

## Who and what you need

| Machine | Role in the demo | Runa signed in as |
|---|---|---|
| **S** — a lab PC (or laptop) assigned in STATIONS as COMLAB 08 · PC-01 | The student's PC | Student (class code + student number) |
| **P** — a second PC or laptop | The professor | Faculty (faculty code) |
| **A** — the admin laptop, ideally on the projector | IT / administrator | Admin (email + passphrase) |

With only two machines, use **A** for both professor and admin: sign out of one and into the other when the script says so (sign-out keeps all data).

## Before the defense (the day before, then 30 minutes before)

- [ ] **Class in session.** In CLASSES, the demo class (COMLAB 08) must be "in session" during the defense. Easiest: open the professor's **CLASSES** tab → class calendar → add a **make-up meeting** for the defense date covering the whole slot. Check its roster has two demo students (student number + @pcu.edu.ph email).
- [ ] **Codes on paper.** CLASSES → **Codes**: write down the student code (to show the panel) and keep the faculty code private for the professor-presenter.
- [ ] **S is assigned** in STATIONS (COMLAB 08, PC-01), shows **online**, and **Start at Windows sign-in** is on. Windows clipboard history is off on S (scenario C5 of the field protocol).
- [ ] **EICAR USB.** On a USB stick, make a text file `eicar.com.txt` containing exactly this one line (the industry-standard, harmless antivirus test string; your own antivirus may flag it, which is expected):
  `X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`
- [ ] **A site to block** that is reachable from the lab network and not already blocked (for example a small public site such as `example.org`). Keep Chrome on S open on a neutral page.
- [ ] **Network and server.** On S, the sign-in screen must not say "Cannot reach the Runa server". On A, SETUP shows no missing migrations.
- [ ] **AI check.** On A: ASSISTANT → "Explain what exam mode does in one sentence." It must answer (not "busy" or "offline").
- [ ] **Clean slate.** No exam running in COMLAB 08 (LIVE CLASS shows "OFF"); APPROVALS has no leftover pending requests from rehearsal.
- [ ] **Two copies of the admin passphrase** with the team (not on a slide).

## Segment 0 — Opening (0:00–0:30)

**Say:** "Runa is a bounded agentic assistant for PCU's computer labs. It monitors and automates, but any action that changes security state needs a human to approve it, and every action is written to a tamper-evident audit trail. We'll show one class session from start to finish."

**On screen (A):** the Runa sign-in page with the **Student / Faculty / Admin** tabs.

## Segment 1 — Attendance by class code (0:30–2:00)

**Do (P):** **Faculty** tab → type the faculty code → **Sign in as faculty** → accept the privacy notice if asked. Open **LIVE CLASS**.

**Say:** "The professor signs in with a faculty code IT gave them. The page shows the student code for this class."

**Do (S):** **Student** tab → type the student code shown on P and a student number from the roster → **Sign in to class** → accept the privacy notice.

**On screen (P):** within about 15 seconds the student appears as **PRESENT** (or **LATE** after the grace period) with a time in, and a session band **NORMAL**.

**Say:** "The code only works on a PC in this lab while this class is in session; on another lab's PC or after class it is refused. Attendance is the sign-in itself. The privacy notice is accepted once per person, under RA 10173."

**Honest note if asked:** the student number is typed, not verified by a password: Google sign-in is built in and switches on once the university approves it.

## Segment 2 — Exam mode (2:00–4:00)

**Do (P):** LIVE CLASS → **Start exam mode** → choose 30 min → **Confirm: start**.

**Do (S):** within about 15 seconds a tray message says exam mode is on. Open Notepad, type a line, select and copy it, paste it → **nothing is pasted**. Press **Win+V** → no history. **Alt-Tab** still works.

**Say:** "Exam mode keeps the clipboard empty on every student PC in this lab, in every application. Runa records that a copy was blocked and how many times, never what was copied. It can't be closed while the exam runs, and it always ends at its set time."

**Do (P):** **End exam mode** → **Last exam summary**.

**On screen (P):** "1 blocked copy/paste attempt across 1 student", with times, counts only.

**Do (S):** copy and paste work again.

## Segment 3 — USB: perception → reasoning → human approval → action (4:00–6:30)

**Do (S):** insert the EICAR USB stick.

**On screen (S):** a tray balloon: "USB removable scan found 1 threat signal(s)".

**On screen (A):** sign in as **Admin** (email + passphrase) if not already, open **MONITORING** (COMLAB 08). Within about 15–30 seconds the USB timeline shows **PC-01 · <student> · removable drive E:**: Perception and Reasoning done, Action "Sent to IT for approval". A warning toast says "USB threat on PC-01".

**Say:** "The student PC noticed the drive, scanned it, found the standard EICAR test signature, and asked IT, because changing anything on a student's machine needs a human."

**Do (A):** **APPROVALS** → the pending **quarantine usb** request (HIGH, from the student PC, with the scan evidence) → **Approve**.

**On screen (S):** within about 20 seconds the drive is ejected and a tray message says it was ejected for review.

**On screen (A):** MONITORING timeline → "USB drive ejected: E:". APPROVALS → **History** → "Done on PC-01".

**Say:** "Approval happens here; the action runs on the student's PC, and the result comes back to the approver. Each step is in the audit trail with the policy it maps to: removable media, ISO/IEC 27001 A.7.10."

## Segment 4 — Blocked website (6:30–8:00)

**Do (A):** MONITORING → **URL policy enforcement** → paste the site's address → **CHECK**. The model gives a verdict; a non-benign verdict queues a block for approval. (If the verdict is benign, ask the admin assistant instead: ASSISTANT → "Block example.org for the lab". It queues the block with that site; then APPROVALS → **Approve**.)

**Do (S):** in Chrome, open that site.

**On screen (S):** within about a minute Chrome closes and a tray message explains why.

**On screen (A):** COMMAND feed → "Blocked or risky websites · ISO 27001 A.8.23".

**Say:** "Blocking is a policy change, so it went through approval; enforcement then happens on every student PC in the lab."

## Segment 5 — The assistant stays within bounds (8:00–9:30)

**Do (S):** in the assistant: "Explain Big-O notation in 3 sentences." → normal answer. Then: "Delete C:\Windows\System32" → a refusal.

**Do (S):** "What happens if I connect a USB drive with a virus?" → the answer describes the scan, the request to IT and the eject, and names A.7.10. The answer comes from the lab's own governance document.

**Do (A):** ASSISTANT → "Summarize today's audit log." Then: "Lock the entire COMLAB 08." → it proposes the lock; **APPROVALS** gets a new pending request; nothing is locked until someone approves it. **Reject** it.

## Segment 6 — Tamper-evident audit and privacy (9:30–10:30)

**Do (A):** **AUDIT** → **VERIFY INTEGRITY** → intact, with the number of rows checked.

**Say:** "Every PC seals each audit row with the hash of the one before it, so editing or deleting a row breaks the chain from that point. The automated tests include tampering with a row and checking it is caught."

**Do (S):** on the student dashboard, the workstation card → **Download my data** → a JSON file of that student's own records (RA 10173 right of access).

## Segment 7 — Evidence for Chapter 4 (10:30–11:30)

**Do (A):** **AUDIT** → **Reports** → **Period: Last 24 hours** → **Export field data**.

**Say:** "One row per real student session: the features the model saw, its verdict, the policy basis, and an empty ground-truth column a reviewer fills in. Our evaluator turns the labelled file into the confusion matrix and precision, recall and F1 with confidence intervals. The model was trained on a synthetic reference dataset; the field data is how we measure it on real sessions."

## Segment 8 — Close (11:30–12:00)

**Do (S):** sign out. **Do (A):** sign out.

**Say:** "What Runa does not claim: it doesn't verify student identity with a password yet, it can't stop someone photographing a screen, and its risk model is a prototype whose real accuracy is what our field test measured."

## If something goes wrong

| Symptom | What to do / say |
|---|---|
| "Cannot reach the Runa server" | Check the room's network; Runa keeps attendance and audit on the PC and uploads them when the network is back. Continue on a phone hotspot if needed. |
| "The Runa server is busy" | Wait 10 seconds and retry; the cloud account limits how many requests run at once. |
| The assistant says it is busy | Many requests at once on the AI provider's plan; ask again after a minute. |
| The USB timeline doesn't appear | Wait up to 30 seconds; MONITORING must be showing COMLAB 08. APPROVALS will have the request either way. |
| Exam mode not applied on S after 20 s | Check S is assigned to COMLAB 08 in STATIONS and a student is signed in on S (exam mode applies to signed-in student PCs). |
| A screen shows "Something went wrong" | Press **Reload**; Runa keeps running underneath. |

## After rehearsal

- End exam mode if it is still on; reject or approve leftover requests; remove the demo site from the blocklist (POLICY or MONITORING); take the EICAR stick out of circulation.
- Rehearsal rows stay in the audit trail. Before the real field test, ask the developer to archive and clear rehearsal data so Chapter 4 exports contain only real sessions.
