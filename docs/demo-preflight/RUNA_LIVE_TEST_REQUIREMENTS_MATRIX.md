# RUNA live-test requirements matrix (two-lab pilot)

**Numbering source:** the team's Chapter IV Table 4.1 (FR-01 to FR-24) and Table 4.2 (NFR-01 to NFR-16). This replaces the earlier version of this file, which wrongly used the candidate list in `docs/status/RUNA_CHAPTER4_READINESS.md`. That candidate list uses **different numbers for different things** (its FR-07 is station registration; Table 4.1's FR-07 is File Malware Scanning). Do not cite the two together.

**Wording limit:** only the requirement **titles** were available. The repository manuscript (`Manuscript-Proper.pdf`) ends at Chapter III and appendices and has no Chapter IV draft. Every assessment below is against the title and the implemented code. **Recheck each row against the draft "shall" wording before it goes into the thesis.** Rows that depend most on that wording are marked †.

**Scope warning:** a successful two-lab pilot of up to about 20 active PCs does not demonstrate four-laboratory or 80-endpoint capacity.

## Key

**Pilot coverage**

| Value | Meaning |
|---|---|
| **Tested** | The pilot procedure exercises it and records evidence |
| **Partial** | Exercised in reduced or supervised form, or only some sub-functions |
| **Not tested** | Implemented at least in part, but outside this pilot |
| **Unsupported** | Not implemented as the title implies; a pilot cannot show it |

**Evidence columns** (state for build 1.0.1-rc.2). Nothing has been run on a laboratory PC or against the deployed cloud in this work, so those two columns are not repeated per row: **for every row below, laboratory-PC evidence and live-cloud evidence are NONE.**

| Code | Meaning |
|---|---|
| S | Source inspected |
| L | Isolated logic test passed on the development PC (cloud mocked) |
| I | Integration run on the development PC: real compiled main process and/or real sidecar, fake Electron shell, fake cloud |
| W | Real Lambda handlers driven through the pilot workflows, database stand-in (`aws/lambda/test_workflows.py`) |
| E | The packaged test build end to end against the real Lambda handlers on this PC, database and AI provider stood in (`scripts/validate_e2e.mjs`) |
| P | The installed release itself, on the development PC (`scripts/validate_production.mjs`) |
| – | No evidence of that kind |

## Table 4.1 Functional requirements

| ID | Title | What exists today | Pilot coverage | Dev evidence | Pilot evidence to collect | Limits to state |
|---|---|---|---|---|---|---|
| FR-01 | User Authentication | Class code + student number/email; faculty code; lab code; admin email + passphrase; signed session tokens | **Tested** (student, professor, admin). Lab code not tested | S, L, I | Sign-in sheet, sequence log, response time | Student identity is self-entered and checked only against the roster; school-domain walk-ins are admitted rc.2: a student's sign-in is checked against the station table and bound to lab, PC and class in the signed session (W, E). Identity is still entered information plus roster matching, not verified. |
| FR-02 | Account Management † | Admin ACCESS: account list/set; roster CSV import | **Partial** (admin imports rosters; account changes not exercised) | S, L | Roster import screenshot | Done by the administrator only in this pilot |
| FR-03 | Session Monitoring | Sessions, presence heartbeat (5 min), attendance check-in/out, idle and expiry sign-out | **Tested** (sign-in, presence, attendance, sign-out). Idle sign-out not tested | S, L, I | Attendance reconciliation vs manual roster; check-in-to-professor delay | Monitoring runs only during student sessions. No monitoring with nobody signed in rc.2: check-in, heartbeat and check-out need the signed session; offline recovery needs the session's own token (W, E). |
| FR-04 | Endpoint Monitoring | Station registry by hostname; 120 s heartbeat; online, offline, *pending sync* | **Tested** | S, L | Station sheet; change-to-applied delay | Hostname-keyed; clones merge. *Pending sync* exists only in an RC build rc.2: assigning no longer marks a PC as seen, and a cloned hostname cannot take over an assigned station (W). |
| FR-05 | Website Access Governance | One global blocklist; requests via assistant or URL checker; HIGH-risk approval; admin removal | **Partial** (one supervised add and remove) | S, L, I | Approval and POLICY screenshots | No direct "add domain" screen; the list applies to all labs rc.2: administrators can propose a block directly in POLICY; it goes through the same HIGH-risk approval. Stages shown: awaiting approval, saved, received by n of m PCs. Screen not observed in a live run. |
| FR-06 | Website Policy Enforcement † | Reactive: reads browser history every 15 s and closes the browser | **Partial** (one test PC, Chrome) | S, L, I | Video, audit row, elapsed time | **After the visit, not preventive.** Private windows and other browsers are not covered. Unsupported if the draft says "prevent" or "block access" rc.2: STATIONS shows which PCs have received the current list. Received is not the same as enforced, and enforcement stays reactive. |
| FR-07 | File Malware Scanning | No signature engine. EICAR marker check only, on top-level files of removable drives | **Unsupported** | S | None | ClamAV not integrated (`docs/status/RUNA_CLAMAV_PLAN.md`) |
| FR-08 | Removable Media Scanning † | Sidecar scans removable mounts for the marker and raises an IT review | **Not tested** | S | None | Not malware scanning in the signature sense |
| FR-09 | Antivirus Definition Updates | Health reports a stub engine; no definitions exist | **Unsupported** | S | None | Depends on FR-07 |
| FR-10 | Security Alerts | Tray notices, audit feed, monitoring warnings, HIGH-risk queue | **Partial** (seen during the URL test) | S, L, I | Screenshot of the alert path | MONITORING's latest warning reads the newest 200 rows across labs, so a busy lab can hide another's |
| FR-11 | Machine Learning Threat Classification | URL host classifier (Random Forest) via sidecar; both models load in a frozen build | **Not tested** live (optional one URL check) | S, L, I (models load) | Optional: one URL check screenshot | Metrics are offline results on PhiUSIIL, not field results |
| FR-12 | Behavioral Anomaly Detection † | Behavioural model scores sessions; professors see a risk band | **Not tested as a claim** (bands may be visible) | S, L | None | Trained on the synthetic reference dataset; no field labels from this pilot |
| FR-13 | Academic Productivity Assistance | Student assistant via sidecar and AI Lambda | **Partial** (one supervised task per student) | S, L | Response time; fallback count | Needs sidecar, AI Lambda and provider key rc.2: needs a signed session; cloud throttling is reported apart from an AI failure (W, E). |
| FR-14 | Retrieval-Augmented Generation † | Keyword search over a small knowledge base, then the language model | **Partial** (one question per student) | S, L | Whether the answer used knowledge-base content | Keyword retrieval, not vector search (`docs/status/RUNA_RAG_MINIMUM.md`). A cloud failure appears as a local fallback answer |
| FR-15 | Bounded Task Automation | Assistant file tools inside the student's own folder; risk-gated actions | **Not tested** | S, L | None | Optional add-on only |
| FR-16 | File Organization | Create, read, write, move, delete inside the per-person Runa folder | **Not tested** | S, L | None | Optional add-on only |
| FR-17 | Risk Classification and Escalation | Fixed rule table LOW / MEDIUM / HIGH; MEDIUM and HIGH are queued | **Partial** (block request is HIGH) | S, L, I | APPROVALS screenshot | Fixed rules, not a learned risk model |
| FR-18 | Human-in-the-Loop Approval | Admin-only decisions, confirmed by the cloud before anything runs | **Tested** (one REJECT; one supervised APPROVE) | S, L, I | Queue and history screenshots | An admin may approve their own request. T-18 server guard not deployed; safe with one administrator |
| FR-19 | Administrative Override † | Lock, sign out, vault wipe, USB eject by approved dispatch; attendance corrections | **Not tested** | S, L | None | Runs only where a student is signed in |
| FR-20 | Administrative Dashboard | COMMAND, MONITORING, STATIONS, POLICY, CLASSES, ACCESS, AUDIT, APPROVALS, SETUP | **Tested** | S, L | Per-lab screenshots; refresh delay | The admin's MONITORING tab is the largest traffic burst |
| FR-21 | Reports and Records | Class records, audit view, field-data export | **Partial** (records; export after the session) | S, L | Export file, reconciliation | – |
| FR-22 | Audit Logging | Local rows plus immediate cloud insert; offline queue | **Tested** | S, L, I | Audit rows for the session | No idempotency key: a replayed insert can duplicate a row rc.2: a retried row is stored once, via `client_op_id` (W, PGlite). Needs migration 012. |
| FR-23 | Privacy and Access Restrictions † | Role-checked Lambdas; consent; export; erase; retention | **Partial** (role separation observed; erase and retention not exercised) | S, L, I | Observation that no cross-class data is shown | Record listings now require a valid session and enforce ownership (in the next RC, not the Oct 15 exe). **Still open:** the local store is unencrypted on a shared Windows account; T-21 not deployed; professor `class_list` is unscoped rc.2: professor listings scoped, a roster edit no longer opens a trail, offline class cache scoped (W, E). |
| FR-24 | Audit Record Integrity † | Per-PC hash chain over the latest 500 rows; VERIFY INTEGRITY | **Partial** (run once, reports intact) | S, L, I | Screenshot | Stripped hashes and interior deletions are now detected (in the next RC, not the Oct 15 exe). **Cannot detect** a complete rewrite with recomputed hashes, or rows cut from the end: the chain is unkeyed and unanchored. Do not claim tamper-proof or "any alteration is detectable". The cloud table has no chain |

## Table 4.2 Non-functional requirements

| ID | Title | Pilot coverage | Dev evidence | Measures | Limits to state |
|---|---|---|---|---|---|
| NFR-01 | Performance Efficiency | **Partial** | S | Startup t0–t6, sign-in time, check-in-to-professor delay, assistant time | Small n; median and p95 only if n ≥ 20. Development timings are not lab results |
| NFR-02 | Resource Efficiency | **Partial** | – | CPU and RAM on two low-spec PCs | Short session only |
| NFR-03 | Compatibility | **Partial** | S | Windows version per PC, hash parity, Chrome only | Unsigned exe; SmartScreen prompt; only the PCs used |
| NFR-04 | Reliability | **Partial** | S, L | `server_busy`, timeouts, recoveries, missing records | One session; no fault injection rc.2 adds fault injection on the development PC only: 429, outage, database failure, sidecar stop (E). Not laboratory evidence. |
| NFR-05 | Connectivity Resilience | **Not tested** by default (optional one-canary cable pull) | S, L, I (gate offline path only) | If run: queued rows upload after reconnect | Offline attendance and audit queues are not exercised live rc.2: offline check-out replayed after restart with no duplicate (E). Not laboratory evidence. |
| NFR-06 | Usability | **Only with approved instruments** | – | Observation notes; SUS if approved | No score unless collected. Chapter III method unchanged |
| NFR-07 | Access Security | **Partial** | S, L, I | Role views observed | H7 not deployed; shared-key attendance path; extractable key; per-IP throttle rc.2 closes, in source: H7, the shared-key attendance path, the per-IP collective lockout, role from the AI request body, and unauthorized debugging (P). **Live only after deployment.** The key is still extractable; it no longer writes attendance. |
| NFR-08 | Data Privacy | **Partial** | S, L, I | Consent shown; export without email; startup log has no personal data | Same limits as FR-23 |
| NFR-09 | Audit Integrity | **Partial** | S, L, I | VERIFY INTEGRITY result | Same limits as FR-24 |
| NFR-10 | Bounded Autonomy | **Partial** | S, L, I | HIGH-risk action does not run before a decision | Only the actions exercised |
| NFR-11 | Communication Security † | **Not tested** | S, L | Owner check of Function URL settings | HTTPS and shared key by design; deployed settings unread. Sidecar is loopback with a per-launch token |
| NFR-12 | Operational Traceability | **Tested** | S, L, I | Build SHA-256 per result; audit rows with actor and lab | Build must be recorded on every sheet |
| NFR-13 | Maintainability † | **Not tested** in the field | S, L | Automated suites only | Not a pilot outcome |
| NFR-14 | Security Maintenance | **Unsupported** for definitions; otherwise **Not tested** | S | None | No definition updates; no auto-update; unsigned builds |
| NFR-15 | AI Response Reliability | **Partial** | S, L | Answer count, fallback count, time | AI failures show as an "ok" fallback, so the system cannot report them; count them by observation rc.2: "server busy" from cloud capacity is told apart from an AI provider fallback. |
| NFR-16 | Operational Capacity | **Partial (up to the highest stable count observed)** | S | Highest stable PC count; CloudWatch concurrency and throttles | **Not** 80 endpoints or four labs. Quota 400, read 2026-11-06. rc.2 workload figures are a simulation, kept separate in [RUNA_AWS_CAPACITY_REPORT.md](RUNA_AWS_CAPACITY_REPORT.md); they are not capacity evidence. |

## Cannot be claimed from any pilot of the current build

- Signature-based malware scanning or definition updates (FR-07, FR-09, NFR-14).
- Preventive URL blocking; monitoring of private browsing.
- OS-level lockdown.
- Independent identity verification.
- Per-lab blocklists, or that a PC has *applied* a policy. A PC reports the version it *received*.
- Tamper-proof audit records, or a cloud-side audit chain.
- That attendance proves who was present. The server binds it to a signed session on an assigned PC, but the hostname is reported by the PC, the session rests on an entered identity and a shared class code, and a holder of a session token can act within that session.
- Anything about the deployed cloud until the approval package has been carried out and verified.
