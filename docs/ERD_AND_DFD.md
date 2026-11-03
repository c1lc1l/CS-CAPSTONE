# ERD and Data Flow Diagram basis

Runa stores everything shared in one Supabase (PostgreSQL) schema of **16 tables**, reached only through four AWS Lambdas. This page is the basis for the manuscript's ERD and DFD figures.

Checked on 2026-11-03 against:

- the **live Supabase project** named in the local `.env`, through the schema description PostgREST publishes (tables, columns, types, defaults, primary and foreign keys; no row data was read)
- the code on branch `sprint/thesis-deadline`: `aws/supabase/migrations/001`–`011`, `aws/lambda/*.py`, `electron/main.ts`, `python-service/service.py`

What each claim was checked against is listed in [Verification log](#8-verification-log). The diagrams are Mermaid, so they render on GitHub and in the VS Code Markdown preview.

---

## 1. Data stores

The cloud database is the system of record. Each lab PC keeps only caches and an upload queue. These are the DFD data stores.

| ID | Data store | Where | Tables / contents |
| --- | --- | --- | --- |
| D1 | Identity & access | Supabase | `accounts`, `consents`, `access_codes`, `auth_failures` |
| D2 | Classes & attendance | Supabase | `classes`, `class_roster`, `class_exceptions`, `lab_attendance_sessions`, `attendance_overrides` |
| D3 | Lab policy | Supabase | `blocked_domains`, `exam_mode`, `stations`, `policy_adoption` |
| D4 | Approvals | Supabase | `approval_requests` |
| D5 | Audit log | Supabase | `audit_log` |
| D6 | Knowledge base | Supabase | `runa_knowledge_chunks` |
| D7 | Local PC store | Lab PC (electron-store, `Runa_Folder`) | session, settings, cached approvals queue, pending audit uploads, local audit chain, cached classes / blocklist / exam mode, the assistant's file vault |

The desktop app never talks to Supabase directly. Every read and write goes through a Lambda that holds the service-role key.

---

## 2. ERD

Solid lines are foreign keys the database enforces. Dashed lines are logical links: the Lambdas join on matching values, with no foreign key in the database.

```mermaid
erDiagram
    classes ||--o{ class_roster : "class_id"
    classes ||--o{ class_exceptions : "class_id"
    classes ||--o{ attendance_overrides : "class_id"
    classes |o--o{ lab_attendance_sessions : "class_id (nullable)"
    classes |o--o{ exam_mode : "class_id (nullable)"
    accounts ||..o{ classes : "professor_email"
    accounts |o..o{ consents : "user_email"
    accounts |o..o{ access_codes : "issued_by"
    accounts |o..o{ audit_log : "actor_user_id"
    approval_requests |o..o{ audit_log : "approval_id"
    class_roster |o..o{ lab_attendance_sessions : "class_id + student_email"

    accounts {
        text email PK "lowercase"
        text role "admin | professor | student"
        text display_name
        boolean active
        text created_by
        timestamptz created_at
        timestamptz updated_at
    }
    consents {
        text user_email PK
        text version PK
        timestamptz accepted_at
    }
    access_codes {
        text code PK
        text comlab_id
        text issued_by
        timestamptz issued_at
        timestamptz expires_at
        int max_uses "1 to 200"
        int used_count
        text note
    }
    auth_failures {
        bigint id PK
        text bucket
        timestamptz at
    }
    classes {
        bigint id PK
        text course_code
        text section
        text subject
        text professor_email
        text professor_name
        text comlab_id
        smallint_array days
        time start_time
        time end_time
        int late_grace_min "default 15"
        text term
        date term_start
        date term_end
        text join_code UK "student sign-in code"
        text faculty_code UK "professor sign-in code"
        timestamptz created_at
        timestamptz updated_at
    }
    class_roster {
        bigint id PK
        bigint class_id FK
        text student_email "unique per class"
        text student_no
        text full_name
        timestamptz created_at
    }
    class_exceptions {
        bigint id PK
        bigint class_id FK
        date exception_date
        text kind "cancelled | extra"
        time start_time
        time end_time
        text note
        text created_by
        timestamptz created_at
    }
    lab_attendance_sessions {
        bigint id PK
        bigint class_id FK "nullable"
        text student_email
        text comlab_id
        text comlab_label
        text workstation_label
        text professor_name
        timestamptz time_in
        timestamptz time_out
        timestamptz last_seen_at
        timestamptz created_at
        timestamptz updated_at
    }
    attendance_overrides {
        bigint id PK
        bigint class_id FK
        date meeting_date
        text student_email
        text status "present | late | absent | excused"
        text reason "required"
        text set_by
        timestamptz set_at
    }
    exam_mode {
        text comlab_id PK
        bigint class_id FK "nullable"
        boolean enabled
        text started_by
        timestamptz started_at
        timestamptz ends_at
        timestamptz updated_at
    }
    stations {
        text hostname PK
        text comlab_id
        text pc_label "unique per lab once assigned"
        text assigned_by
        timestamptz assigned_at
        boolean auto_start
        boolean kiosk
        boolean lock_until_sign_in
        text machine_guid
        timestamptz guid_changed_at
        timestamptz last_seen_at
        timestamptz created_at
    }
    blocked_domains {
        text domain PK
        timestamptz created_at
        timestamptz updated_at
    }
    policy_adoption {
        text behavior_id PK
        text status "proposed-baseline | confirmed"
        text document_ref "required when confirmed"
        text adopted_by
        timestamptz adopted_at
        timestamptz updated_at
    }
    approval_requests {
        text id PK
        text requester_id
        text requester_role
        jsonb action
        text risk_tier
        jsonb evidence
        text status
        jsonb decision
        jsonb comments
        timestamptz created_at
    }
    audit_log {
        bigint id PK
        text event_type
        text actor_user_id
        text actor_role
        text detail
        text event_description
        text approval_id
        text approver_user_id
        text risk_tier
        text threat_level "low | medium | high"
        float confidence_score
        text workstation_id
        timestamptz created_at
    }
    runa_knowledge_chunks {
        bigint id PK
        text source
        text title
        text content
        int chunk_index
        text visibility "student | admin | both"
        timestamptz created_at
    }
```

`stations`, `blocked_domains`, `policy_adoption`, `runa_knowledge_chunks` and `auth_failures` have no links to other tables.

### Relationships and cardinality

| Parent | Child | Cardinality | Link | When the parent is deleted |
| --- | --- | --- | --- | --- |
| classes | class_roster | 1 : N | FK `class_id` | child rows deleted (cascade) |
| classes | class_exceptions | 1 : N | FK `class_id` | child rows deleted (cascade) |
| classes | attendance_overrides | 1 : N | FK `class_id` | child rows deleted (cascade) |
| classes | lab_attendance_sessions | 0..1 : N | FK `class_id`, nullable | `class_id` set to null; history kept |
| classes | exam_mode | 0..1 : N | FK `class_id`, nullable | `class_id` set to null |
| accounts | classes | 1 : N | logical, `professor_email` | — |
| accounts | consents | 0..1 : N | logical, `user_email` | — |
| accounts | access_codes | 0..1 : N | logical, `issued_by` | — |
| accounts | audit_log | 0..1 : N | logical, `actor_user_id` | — |
| approval_requests | audit_log | 0..1 : N | logical, `approval_id` | — |
| class_roster | lab_attendance_sessions | 0..1 : N | logical, `class_id` + `student_email` | — |

Things a panel may ask about:

- **There is no lab (comlab) table.** A lab is just the `comlab_id` text shared by `classes`, `stations`, `exam_mode`, `access_codes` and `lab_attendance_sessions`.
- **Students usually have no `accounts` row.** A PCU address that isn't listed counts as a student (this is the live table's own comment). That is why most links from `accounts` are 0..1. Saving a class creates the professor's account if it doesn't exist, so `accounts` → `classes` is 1.
- **`audit_log` has no foreign keys.** It stores ids and emails as plain text. When a person is erased, their audit rows are kept and their email is replaced with an alias.

---

## 3. DFD: external entities and processes

### External entities

| ID | Entity | Sends | Receives |
| --- | --- | --- | --- |
| E1 | Student | class code + student number or email, check-in/out, assistant questions | session, attendance status, assistant answers |
| E2 | Professor | faculty code, class details, roster CSV, class exceptions, attendance corrections, exam mode on/off, visitor codes, proposed actions | class list and codes, attendance records |
| E3 | Administrator | email + passphrase, accounts, visitor codes, blocklist, stations, policy adoption, approval decisions | pending approvals, audit trail, privacy exports, setup health |
| E4 | Visitor | visitor code issued by staff | session limited to one lab |
| E5 | Groq LLM API | assistant completion | prompt + retrieved knowledge |
| E6 | Lab PC devices | USB mounts, browser history, clipboard | eject, site block, clipboard clear |

Google sign-in is built but turned off until the university approves it (`GOOGLE_CLIENT_ID` unset). Leave it out, or draw it as a dashed seventh entity.

### Processes

| No. | Process | Runs in | Lambda ops / components | Stores |
| --- | --- | --- | --- | --- |
| 1.0 | Authenticate user | Policy Lambda | `auth_class_code`, `auth_admin`, `auth_code`, `auth_config`, `consent_get`, `consent_accept` | reads D1, D2; writes D1 (`auth_failures`, `access_codes.used_count`, `consents`) |
| 2.0 | Manage classes | Audit Lambda | `class_upsert`, `class_list`, `class_code_rotate`, `roster_replace`, `roster_list`, `class_exception_add/remove`, `attendance_override_set/clear/list` | D2 |
| 3.0 | Record attendance | Audit Lambda + app | `attendance_check_in`, `attendance_check_out`, `attendance_touch`, `attendance_close_stale`, `attendance_list`; status rules in `src/app/attendance/attendanceStatus.ts` | D2 |
| 4.0 | Enforce lab policy | Lab PC: Electron main + Python sidecar | browser-history probe, USB scan (ClamAV when installed), exam-mode clipboard clear; `station_register`, `get_exam_mode`, `list_blocked_domains` | reads D3, writes `stations` in D3, caches in D7 |
| 5.0 | Approve actions | Approvals Lambda | `list`, `upsert` | D4; cache in D7 |
| 6.0 | Log audit events | Audit Lambda | `insert`, `insert_late`, `list`, `audit_for_users`, `privacy_export`, `privacy_erase`, `retention_sweep` | D5; offline queue in D7 |
| 7.0 | Answer assistant queries | AI Lambda (`runa-ai-task`) via the sidecar | knowledge-base retrieval, Groq call | reads D6 |
| 8.0 | Administer lab settings | Policy Lambda | `account_set`, `access_code_issue/revoke`, `upsert/delete_blocked_domain`, `station_set`, `station_settings_set`, `set_exam_mode`, `policy_adoption_set` (professors may only issue visitor codes and set exam mode) | writes D1, D3 |

How approvals work: the PC rates every proposed action. Low-risk actions run at once and are logged. Medium- and high-risk ones go to D4 and wait. Only an administrator can approve or reject. The target PC picks up an approved action from the shared queue, carries it out, and reports the result back. Actions are proposed by the assistant (7.0), by professors and the lab monitoring panel, and automatically by 4.0 when a USB scan finds a threat or a drive is inserted during an exam.

---

## 4. DFD Level 0 (context diagram)

```mermaid
flowchart LR
    E1["E1 Student"]
    E2["E2 Professor"]
    E3["E3 Administrator"]
    E4["E4 Visitor"]
    E5["E5 Groq LLM API"]
    E6["E6 Lab PC devices"]
    P0("0<br/>Runa Lab Portal<br/>desktop app, sidecar, AWS Lambdas")

    E1 -- "class code, student ID, questions" --> P0
    P0 -- "session, attendance status, answers" --> E1
    E2 -- "faculty code, classes, roster, corrections" --> P0
    P0 -- "attendance records, class codes" --> E2
    E3 -- "passphrase, settings, approval decisions" --> P0
    P0 -- "pending approvals, audit trail" --> E3
    E4 -- "visitor code" --> P0
    P0 -- "lab session" --> E4
    P0 -- "prompt + context" --> E5
    E5 -- "completion" --> P0
    E6 -- "USB mounts, browser history" --> P0
    P0 -- "eject, block, clipboard clear" --> E6
```

---

## 5. DFD Level 1

```mermaid
flowchart LR
    U["E1–E4 Users"]
    E1["E1 Student"]
    E2["E2 Professor"]
    E3["E3 Administrator"]
    E5["E5 Groq LLM API"]
    E6["E6 Lab PC devices"]

    P1("1.0 Authenticate user")
    P2("2.0 Manage classes")
    P3("3.0 Record attendance")
    P4("4.0 Enforce lab policy")
    P5("5.0 Approve actions")
    P6("6.0 Log audit events")
    P7("7.0 Answer assistant queries")
    P8("8.0 Administer lab settings")

    D1[("D1 Identity & access")]
    D2[("D2 Classes & attendance")]
    D3[("D3 Lab policy")]
    D4[("D4 Approvals")]
    D5[("D5 Audit log")]
    D6[("D6 Knowledge base")]
    D7[("D7 Local PC store")]

    U -- "sign-in code or passphrase, privacy consent" --> P1
    P1 -- "signed session token" --> U
    D1 -- "accounts, visitor codes" --> P1
    D2 -- "class codes, schedule" --> P1
    P1 -- "failed sign-ins, code use count, consent" --> D1

    E2 -- "class details, roster CSV, exceptions, corrections" --> P2
    P2 -- "class list, class codes" --> E2
    P2 -- "class, roster, exception, correction rows" --> D2
    D2 -- "classes, rosters" --> P2

    E1 -- "check-in, check-out" --> P3
    P3 -- "attendance status" --> E1
    P3 -- "attendance records" --> E2
    P3 -- "attendance sessions" --> D2
    D2 -- "open sessions, schedule" --> P3

    E3 -- "accounts, visitor codes, blocklist, stations" --> P8
    E2 -- "exam mode on/off, visitor codes" --> P8
    P8 -- "accounts, visitor codes" --> D1
    P8 -- "blocklist, exam mode, station settings" --> D3

    D3 -- "blocklist, exam mode, station settings" --> P4
    P4 -- "station check-in" --> D3
    E6 -- "USB mounts, browser history" --> P4
    P4 -- "eject, block, clipboard clear" --> E6
    P4 -- "USB quarantine request" --> P5
    P4 -- "security events" --> P6

    E1 -- "question" --> P7
    P7 -- "answer" --> E1
    D6 -- "knowledge chunks" --> P7
    P7 -- "prompt + context" --> E5
    E5 -- "completion" --> P7
    P7 -- "proposed action" --> P5
    E2 -- "proposed action" --> P5

    E3 -- "approve or reject" --> P5
    P5 -- "pending requests" --> E3
    P5 -- "requests, decisions" --> D4
    D4 -- "approval queue" --> P5
    P5 -- "cached queue" --> D7
    P5 -- "approved action" --> P4

    P6 -- "audit rows" --> D5
    D5 -- "audit history" --> P6
    P6 -- "audit trail, privacy export" --> E3
    P6 -- "rows queued while offline" --> D7
    D7 -- "queued rows for retry" --> P6
```

The Level 1 figure leaves out some minor flows to stay readable. For example, 2.0's class-code rotations, exceptions and corrections, and the admin's privacy erase and retention sweep, also write audit rows to D5.

---

## 6. Notes for the manuscript

- **Notation:** use crow's foot for the ERD and Gane–Sarson for the DFD. Keep the names D1–D7, E1–E6 and 1.0–8.0 so the text and figures agree.
- **Trust boundary:** a built lab PC carries only `RUNA_API_KEY` and the AI Lambda URL (from `runa.config.json`). The Supabase service key and the Groq key stay in the Lambda environment.
- **Privacy:** `privacy_erase` deletes a person's account, consents and roster entries. It replaces their email with an alias in audit, attendance, correction and approval rows. `privacy_export` returns everything held about one person. Put this under the Data Privacy Act discussion, not as a separate process.
- **Keep in sync:** if a migration 012 is added, re-check this page against `aws/supabase/ALL_MIGRATIONS.sql` and the live schema.

---

## 7. Not verifiable from here

| Item | Why | How to confirm |
| --- | --- | --- |
| Row level security on every table (migration 010) | PostgREST does not expose `pg_tables` | Run the query in `aws/lambda/README.md` §1 in the Supabase SQL editor; every row must be `true` |
| ON DELETE rules, CHECK constraints, unique indexes | Not included in the PostgREST schema description | Same SQL editor: `\d+ public.<table>`, or the Table editor |
| That the `.env` project is the one the deployed Lambdas use | The deployed Lambda environment was not read | Compare `SUPABASE_URL` in the AWS console with `.env` |
| Google sign-in off and the Groq model in production | Deployed Lambda environment was not read | AWS console → each Lambda → Configuration → Environment variables |

---

## 8. Verification log

| # | Claim | Checked against | Result |
| --- | --- | --- | --- |
| 1 | The public schema has exactly 16 tables | Live DB | Matches migrations 001–011 |
| 2 | Every column, type, NOT NULL and default in the ERD | Live DB | Matches |
| 3 | Primary keys, including the composite key on `consents` | Live DB | Matches |
| 4 | Exactly 5 foreign keys, all to `classes.id` | Live DB | Matches |
| 5 | Cascade / set-null rules, CHECK lists, unique constraints | Migrations 005, 006, 007, 009, 011 | From code only (see §7) |
| 6 | Lambda op names in the process table | `op ==` dispatch in each handler | Matches |
| 7 | Only an administrator can decide an approval | `runa_approvals_handler.py` `_op_upsert`, `electron/preload.ts` | Matches |
| 8 | Low risk runs at once; medium and high are queued | `electron/main.ts` `agent:propose` | Matches |
| 9 | USB threat or USB during an exam creates a high-risk quarantine request | `electron/main.ts` `queueApproval({ type: "quarantine_usb" … })` | Matches |
| 10 | Who proposes actions | `proposeAction(` in `ProductivityAssistant`, `ProfessorDashboard`, `LabMonitoringPanel` | Matches |
| 11 | D7 contents | `store.get/set` keys in `electron/main.ts`, `electron/runaFiles.ts` | Matches |
| 12 | Sign-in writes `auth_failures` and `access_codes.used_count` | `runa_policy_handler.py` | Matches |
| 13 | Only the admin and the class's own professor see class codes | `runa_audit_handler.py` `_may_see_codes` | Matches |
| 13a | Saving a class creates the professor's account; professors may set exam mode and issue visitor codes | `_ensure_professor_account` in `class_upsert`; `OP_ROLES` in `runa_policy_handler.py` | Matches |
| 14 | Which Lambda ops write their own audit rows | `_audit(ctx, …)` calls in `runa_audit_handler.py` | Class-code rotations, exceptions, corrections, privacy erase, retention sweep |
| 15 | What erase and export do | `_op_privacy_erase`, `_op_privacy_export` | Matches |
| 16 | The built PC holds no service or Groq key | `aws/lambda/README.md`, `electron/secretsOnPc.test.mjs` | From code; deployed exe not inspected |
