# RUNA Sprint Change Log

One entry per change on the branch `sprint/thesis-deadline`. Each entry lists the files touched, the tests run with their results, and the commit hash. A commit cannot contain its own hash, so each entry's hash is filled in by the next commit.

Test counts are taken from the `npm test` output of the commit named in the entry.

| ID | Date | Task | Commit | Tests |
|---|---|---|---|---|
| CL-001 | 2026-10-27 | Audit reports and deadline sprint plan | `60d5733` | none (documentation) |
| CL-002 | 2026-10-27 | T-01 local approval authorization defect | `045b162` | 33 suites passed (250 JS, 196 Python) |
| CL-003 | 2026-10-27 | T-13 local audit attribution guard | see entry | 34 suites passed (267 JS, 196 Python) |

---

## CL-001: audit reports and deadline sprint plan

- **Date:** 2026-10-27
- **Task:** sprint setup
- **Files added:** `docs/status/RUNA_PROGRESS_BASELINE.md`, `docs/status/RUNA_MANUSCRIPT_SOFTWARE_TRACEABILITY.md`, `docs/status/RUNA_CHAPTER4_READINESS.md`, `docs/status/RUNA_MASTER_PENDING_TASKS.md`, `docs/status/RUNA_DEADLINE_SPRINT.md`, `docs/status/RUNA_SPRINT_CHANGELOG.md`
- **Application code changed:** none
- **Tests:** none needed. Baseline before the sprint, from the audit on commit `d22ce00`: 32 suites passed (237 JavaScript tests, 196 Python tests).
- **Commit:** `60d5733`

---

## CL-002: local approval authorization defect (T-01, P0)

- **Date:** 2026-10-27
- **Defect:** the main process took the approver's, requester's and commenter's identity from values the renderer sent, and never checked the signed-in role. Code running in a student's renderer could call `agent:approve` on a queued action. The approvals Lambda ignored the decision (only an administrator token may change one), but the PC had already executed the action locally and logged it with `actorRole: "admin"`. Not reachable through the shipped student screens, which never call approve; reachable by any script in the renderer.
- **Fix:** every approval handler now acts as the person signed in on that PC.
  - `agent:approve`: only a signed-in administrator, on a pending request; the self-approval rule for non-admin requests is kept (now case-insensitive). Checked before the queue is written or anything executes.
  - `agent:reject`, `agent:request-info`: only a signed-in administrator, checked before the queue is read or written.
  - `agent:propose`: the requester is the signed-in person; the renderer's `requesterId` and `requesterRole` are ignored. Signed-out calls are refused.
- **Files:**
  - `electron/approvalAuth.ts` (new): pure guard `proposerOf`, `reviewerOf`, `approverOf`
  - `electron/main.ts`: the four handlers above use the guard; identities come from the session
  - `electron/preload.ts`: comment that the identity fields are ignored (API unchanged, so no renderer change)
  - `electron/approvalAuth.test.mjs` (new): 13 regression tests (10 rule cases, 3 source checks that each handler applies the guard before writing or executing)
  - `scripts/run_tests.mjs`: lists the new suite
- **Tests:**
  - `npm test`: **33 of 33 suites passed** in 31.1 s; 250 JavaScript tests and 196 Python tests, 0 failures. The new "approval authorization" suite: 13 passed.
  - Regression proof: the 3 source checks run against the pre-fix `electron/main.ts` from `d22ce00` **fail** (`approverOf`, `reviewerOf`, `proposerOf` missing) and pass on the fix.
  - Not run: a manual check in the packaged app (admin approves a student request on two PCs). Field scenarios D1, E1 and H5 cover it on the release candidate.
- **Behaviour unchanged for real users:** only the admin dashboard renders the Approvals Queue (`src/app/components/Dashboard.tsx:99`), professors and students only propose, and vault actions were already confined to the signed-in person's folder.
- **Chapter 4 evidence:** a security-safeguard row for B3 ("non-administrator cannot approve, reject or annotate requests; identities come from the signed-in session"), with the suite output as the record.
- **Commit:** `045b162`

---

## CL-003: local audit attribution guard (T-13, P1, same defect class as T-01)

- **Date:** 2026-10-27
- **Defect:** the renderer's `audit:log` call wrote whatever `actorUserId` and `actorRole` it was given into the PC's hash-chained audit log. The cloud already refused such rows (`_may_write_audit_row`), but the local chain kept them, so a script in a student's renderer could put rows in an administrator's or another student's name into the log that the integrity check vouches for.
- **Fix:** `audit:log` applies the audit Lambda's own rule on the PC before logging. An administrator may write any row; anyone else only rows about themselves, the machine or the assistant, in their own role; a PC with nobody signed in only machine rows. Refused rows raise `forbidden` and are not written.
- **Files:**
  - `electron/auditActor.ts` (new): pure `mayWriteAuditRow`
  - `electron/main.ts`: `audit:log` calls it before `logEvent`
  - `electron/auditActor.test.mjs` (new): 17 tests (15 rule cases, 1 contract test that runs the same cases through the Lambda's `_may_write_audit_row` and requires identical answers, 1 source check)
  - `scripts/run_tests.mjs`: lists the new suite
- **Compatibility check:** every renderer caller of `audit.log` (App heartbeat, error screens, assistant, monitoring panel, student dashboard) already writes rows the cloud accepts, so none is refused.
- **Tests:**
  - `npm test`: **34 of 34 suites passed** in 19.1 s; 267 JavaScript tests and 196 Python tests, 0 failures. New "audit attribution" suite: 17 passed.
  - Regression proof: the source check run against `electron/main.ts` from `045b162` **fails** ("guard missing").
- **Chapter 4 evidence:** B3 row "the local audit log accepts only rows the cloud would accept; the rule is proven identical to the cloud's on 15 cases".
- **Commit:** pending (recorded in CL-004)
