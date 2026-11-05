# RUNA Lambda backends

Four Lambda functions sit between the desktop app and Supabase. The desktop never holds the
Supabase service key; only the Lambdas do.

| Source file | Deployed function | Purpose |
| --- | --- | --- |
| `runa_audit_handler.py` | `runa_audit_handler` | Audit log, attendance, classes, rosters |
| `runa_policy_handler.py` | `runa_policy_handler` | Blocklist, exam mode, stations, policy adoption, setup check |
| `runa_approvals_handler.py` | `runa_approvals_handler` | Human-in-the-loop approval queue |
| `runa_ai_task_handler.py` | `runa-ai-task` | Assistant (Groq) with knowledge-base retrieval |

Runtime: Python 3.12, standard library only, so a single-file zip is enough.

## 1. Database

Run **`aws/supabase/ALL_MIGRATIONS.sql`** once in the Supabase SQL editor. It contains migrations
001-011 in order and every statement is idempotent, so it is safe on a project that already has some
of them. Regenerate it with `python scripts/build_sql_bundle.py` after adding a migration (`npm test`
fails if it is stale).

Afterwards open the admin dashboard, **SETUP** tab: it names any table or column still missing.
Row level security cannot be read remotely; confirm it with:

```sql
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
```

Every row must show `true`. Until it does, anyone holding the project's public anon key can read and
write these tables directly, bypassing the Lambdas.

| Migration | Adds |
| --- | --- |
| 001 baseline | `audit_log`, `approval_requests`, `blocked_domains` |
| 002 audit envelope | `event_description`, `threat_level` on audit rows |
| 003 knowledge chunks | assistant knowledge base |
| 004 attendance | `lab_attendance_sessions` |
| 005 classes | `classes`, `class_roster`, `lab_attendance_sessions.class_id` |
| 006 exam mode | `exam_mode`, `audit_log.workstation_id` |
| 007 stations | `stations` (admin-assigned PC designation) |
| 008 policy adoption | `policy_adoption` |
| 009 identity and flows | `accounts`, `consents`, `access_codes`, `attendance_overrides`, `class_exceptions`, class term dates, per-station remote settings and hardware identity |
| 010 security | row level security on every table, no anon/authenticated access |
| 011 class codes | `classes.join_code` / `faculty_code` (backfilled), `auth_failures` (its own row level security) |

## 2. Environment variables

All three data handlers (`audit`, `policy`, `approvals`):

| Variable | Required | Meaning |
| --- | --- | --- |
| `SUPABASE_URL` | yes | Project URL, no trailing slash |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Service role key (bypasses RLS). Lambda only; never on a PC |
| `RUNA_API_KEY` | yes | Shared secret every request sends as `x-runa-key`. One key, or several separated by commas so a new key can be rolled out before the old one is retired. **With no key set the Lambda refuses all requests** |
| `RUNA_TOKEN_SECRET` | yes | A second long random value. Signs and verifies the session token (`x-runa-token`). Without it nobody can sign in. Must be identical on all three |
| `RUNA_ALLOW_UNAUTHENTICATED` | no | Set to `1` only for local experiments; disables the key check |
| `RUNA_ALLOWED_DOMAIN` | no | Email domain allowed to sign in (audit, policy). Default `pcu.edu.ph` |

Policy Lambda only:

| Variable | Required | Meaning |
| --- | --- | --- |
| `RUNA_ADMIN_PASSPHRASE` | yes, for admin sign-in | The shared administrator passphrase (long, 20+ characters). Without it nobody can sign in as administrator |
| `RUNA_BOOTSTRAP_ADMINS` | yes | Comma-separated @pcu.edu.ph addresses allowed to sign in as administrator (together with the passphrase) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Turn Google sign-in on. Both are handed to the desktop by `auth_config`, so PCs need no Google settings. Off until the university approves it |
| `RUNA_TZ_OFFSET_MIN` | no | Minutes ahead of UTC for class schedules. Default `480` (Philippines) |

A PC holds only `RUNA_API_KEY` and `AI_LAMBDA_URL`, built into the exe from `runa.config.json` (see
`runa.config.example.json`); nothing else is on a PC. Generate the random values with
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

AI Lambda: `RUNA_TOKEN_SECRET` (the same value as the other Lambdas; once set, a request needs a signed session and its role comes from that session, and until then every caller is treated as a student), `GROQ_API_KEY` (required), `GROQ_MODEL` (optional, default `llama-3.3-70b-versatile`),
`DEMO_SHARED_TOKEN` (optional, clients then send `x-api-key`), and for retrieval `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, optional `RUNA_KB_TABLE`, `RUNA_KB_TOP_K`, `RUNA_KB_MAX_CHUNK_CHARS`.
See `docs/KNOWLEDGE_BASE_SETUP.md`. Never put `GROQ_API_KEY` on a PC.

## 3. Package and deploy

```bash
python scripts/package_lambdas.py
```

This zips each handler as `lambda_function.py` (the name AWS expects; the repo filenames are not the module
names), checks it parses and, for the three data handlers, still contains the auth block, then prints the
`aws lambda update-function-code` commands. Handler setting for every function: `lambda_function.lambda_handler`.

Create a Function URL (auth type NONE, `POST`, CORS on) for each, and set them in `electron/main.ts`
`CLOUD_ENDPOINTS`: `approvals`, `audit`, `policy`. The AI URL goes in `AI_LAMBDA_URL` for the sidecar.

Verify after deploying. An import error still returns HTTP 502, so send real requests:

```bash
# should be 401 (no key) - proves the gate is on
curl -s -o /dev/null -w "%{http_code}\n" -X POST "<audit-url>" -H "content-type: application/json" -d '{"op":"list"}'
# should be 403: the key alone is only the limited "system" role, which may not list audit rows
curl -s -o /dev/null -w "%{http_code}\n" -X POST "<audit-url>" -H "content-type: application/json" \
  -H "x-runa-key: <RUNA_API_KEY>" -H "x-runa-role: admin" -d '{"op":"list","limit":1}'
```

Both are expected failures. A header that claims a role is ignored. A working admin call needs a real session
token, which you get by signing in through the app; then open the **SETUP** tab, which shows what the Lambdas
and database report.

## 4. What the authentication does, and does not do

Two credentials:

1. `x-runa-key`, the shared secret. Alone it grants only the limited **system** role: the boot-time station sync,
   audit rows written before anyone signs in, and the sign-in operations themselves.
2. `x-runa-token`, a signed session token (HMAC-SHA256, `RUNA_TOKEN_SECRET`) issued by the policy Lambda after a
   sign-in. The role and email in the token are the only source of who is calling. A role or user named in any other
   header is ignored.

Sign-in methods (policy Lambda, callable only with the key alone):

- **Class student code** (`auth_class_code`): the 6-character `join_code` of a class. Accepted only from a PC in the
  class's lab, only while a meeting of the class is in session (early-open window included), for a person on the
  roster (by email or student number) or a @pcu.edu.ph walk-in. The token ends 30 minutes after the class does
  (at most 8 hours). The identity typed is not verified.
- **Class faculty code** (same op): the `faculty_code` signs in the class's professor, any time, any lab. Codes are
  shown only to administrators and to that class's professor, and never cached on a PC.
- **Administrator** (`auth_admin`): an address in `RUNA_BOOTSTRAP_ADMINS` (or an active admin account) plus
  `RUNA_ADMIN_PASSPHRASE`. A wrong passphrase and a non-admin give the same answer.
- **Lab code** (`auth_code`): lab-scoped, expiring, limited uses, issued by staff. Alone it gives a short visitor
  session; with a @pcu.edu.ph `identity` it gives a student session under that address for open-lab use (self-asserted,
  checked before a use is spent).
- **Google** (`auth_google`): verified with Google (audience, issuer, expiry, verified email, domain, nonce). Off
  unless `GOOGLE_CLIENT_ID` is set.

All of them are rate-limited: failures are recorded in `auth_failures` and further tries are refused with
`too_many_attempts` once a PC's address (40 in ten minutes), a student identity (8) or an administrator email (5)
has too many. Students' tokens last at most 8 hours, visitors' 4, staff 10.

Roles: a class student code gives `student`; a class faculty code gives `professor` for that class's professor;
the administrator sign-in gives `admin`. The `accounts` table can switch a person off (a deactivated account cannot
sign in by any method) and lists extra administrators. Assigning a professor to a class creates their account.

On top of the per-operation role table, the Lambdas apply ownership rules:

- Students read only their own audit rows and write only their own attendance; they cannot create staff-role
  audit rows, manage stations, classes, rosters, exam mode, the blocklist or policy adoption.
- Professors manage only classes under their own email, see rosters and attendance only for those classes, can
  run exam mode only in a lab where they are teaching right now (and not past the class end), and never read raw
  audit rows (only rostered students' rows, fetched for risk scoring in the desktop's main process).
- Anyone but an admin can add an approval request but cannot change a decision. A signed-in machine may append
  only its own execution result to an approved request addressed to it.
- An admin's decision lands only on a request that is still open at that instant (a conditional update on its
  status). A request someone else decided first, or a stale copy that would reopen or re-decide a decided
  request, is not written and comes back in `conflicts`. Only the status, decision and comments change; what was
  requested stays as filed. (Code change of 2026-10-27; takes effect when `runa_approvals_handler` is redeployed.)
- Admins can do everything above.

What it does not do: with class codes, a student's identity is self-asserted. Whoever knows the code can sign in
as any rostered student while the class is in session. The shared key is in every exe; with it a stranger can try
to sign in (rate-limited) and call `system` operations, but cannot read or change records. Roles are not
re-checked mid-token: removing someone takes effect at their next sign-in (deactivate the account in **ACCESS**
to stop new sign-ins; rotate a class's codes if a code leaks).

## 5. Operations reference

**Audit Lambda** - roles in brackets.
- `list` [admin, student(own rows only)] with optional `excludeTypes` (for example `["presence_heartbeat"]`);
  `insert` [all, with the forgery rules above]; `audit_for_users` [admin, professor(roster only)]
- `attendance_check_in`, `attendance_check_out`, `attendance_touch` [admin, student(self), system]. A check-in for the same
  student and time-in as an existing row is acknowledged, not copied (PCs replay check-ins recorded offline). A check-out may
  name `timeIn` (close only that session) and `timeOut` (when the student left), so a late replay neither closes a newer
  session nor stamps the time it got through.
- `insert_late` [system]: uploads an audit row a PC recorded offline, carrying the token of the session that wrote it; accepted
  only if that token is genuine and was valid at the row's own time (and the row is under 14 days old)
- `attendance_list` [admin, professor(own class)] with `comlabId`, optional `classId`, `since`, `limit`
- `attendance_close_stale` [all] closes sessions whose machine stopped reporting, at their last-seen time (`staleMinutes`, 5-240, default 20)
- `class_list` [all; sign-in codes only for admin and the class's own professor], `class_upsert` [admin, professor(own)], `class_code_rotate` [admin, professor(own class)], `roster_list` and `roster_replace` [admin, professor(own class)]
- `class_exception_add` / `class_exception_remove` [admin, professor(own class)]: holidays (`cancelled`) and make-up meetings (`extra`)
- `attendance_override_list` / `_set` / `_clear` [admin, professor(own class)]: corrections to present, late, absent or excused; a reason is required
- `exam_report` [admin, professor(own class)]: counts of blocked copy/paste attempts per student for a time range
- `privacy_export` [own data for everyone; any person for admin], `privacy_erase` [admin], `retention_sweep` [admin]
  - Approval requests (code change of 2026-10-27; takes effect when `runa_audit_handler` is redeployed): the export
    includes the requests a person filed; erasure rewrites every mention of the person in approval requests to the
    same alias as their audit rows and removes free text they wrote, keeping request ids so audit rows stay linked;
    retention deletes a request only when it was decided, and its decision and every reported execution happened,
    before the cutoff. Open requests are never deleted by retention.

**Policy Lambda**
- `list_blocked_domains` [all], `upsert_blocked_domain` and `delete_blocked_domain` [admin]
- `get_exam_mode` [all], `set_exam_mode` [admin, professor(teaching now)]; `durationMin` 1-480, always has an end time
- `station_register`, `station_get` [all] (`station_get` also records that the machine is on and its hardware identity); `station_list`, `station_set`, `station_clear`, `station_settings_set`, `station_delete` [admin]; labels `PC-01`..`PC-99`, one machine per label per lab
- A scheduled EventBridge event (`{"source": "aws.events"}`, no `requestContext`) runs one small read and returns: the daily
  keep-alive. It cannot be reached through the Function URL, whose events always carry `requestContext`.
- `policy_adoption_list` [all], `policy_adoption_set` [admin]; confirming requires a `documentRef`
- `schema_status` [admin] probes every table/column the app needs and names the migration that adds each
- `auth_class_code`, `auth_admin`, `auth_code`, `auth_google` [system only]: the sign-in methods above; each returns the session token
- `auth_config` [system only]: which sign-in methods are on (and the Google client when Google is enabled); never any server secret
- `account_list`, `account_set` [admin]
- `access_code_issue`, `access_code_list`, `access_code_revoke` [admin, professor]: visitor codes (6 hex, one lab, expiring, limited uses)
- `consent_get`, `consent_accept` [admin, professor, student]: per-person acceptance of the versioned privacy notice

**Approvals Lambda**
- `list` [admin, professor, student, filtered by role], `upsert` [admin, professor, student(add only)]; `upsert` answers `{ ok, conflicts: [ids] }`

Sessions issued by the sign-in operations carry `expiresInMs` as well as `expiresAt`; the desktop counts from when it
receives the answer, so a PC with a wrong clock still ends sessions on time.

All three data handlers share one HTTP transport (a test checks they are identical) that keeps one HTTPS connection to
Supabase open across warm invocations, so a database call does not pay for a new TLS handshake each time. A throttled call
(HTTP 429, the account's concurrent executions used up) is retried by the desktop with a randomised backoff.

The AI Lambda answers "the assistant is busy" (with `busy: true`) when the AI provider rate-limits it, instead of the
generic offline text.

## 6. Tests

`python aws/lambda/test_lambdas.py` runs the Lambda tests with the database mocked. They include the check that the
three auth blocks are identical, token forgery/expiry/tamper cases, the role table, ownership rules, approval
forgery protection, URL-encoding of every query, the sign-in flow against a fake Google, and that the setup
check's table/column list matches the real schema produced by the migrations.
