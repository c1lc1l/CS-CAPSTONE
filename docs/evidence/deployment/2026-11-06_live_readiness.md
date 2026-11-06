# Live infrastructure readiness (read-only check)

| Field | Value |
|---|---|
| Evidence class | offline (configuration of the deployed cloud services; no service was invoked) |
| Checked | 2026-11-06T05:20:08.242Z |
| Repository commit compared | `18af054ea1024733bef3fe524cd45cd0f975bae8` |
| AWS account | ending ...5646 (profile `Marika`, region ap-southeast-1) |

**Result:** 0 FAIL, 0 WARN. Only read operations were used; settings are listed by name, never by value.

| Scope | Check | Status | Detail |
|---|---|---|---|
| account | Lambda concurrent executions | PASS | 400 (unreserved 400); 10-20 PCs need the quota raise or the documented 10-limit fallback |
| account | quota increase requests (L-B99A9384) | INFO | [{"status":"CASE_CLOSED","desired":1000,"created":"2026-10-15T03:24:02.331000+08:00"}] |
| runa_audit_handler | state | PASS | Active / Successful |
| runa_audit_handler | runtime | PASS | python3.12 |
| runa_audit_handler | timeout (s) | PASS | 12 (expected 12) |
| runa_audit_handler | memory (MB) | PASS | 256 (expected 256) |
| runa_audit_handler | required settings present (names only) | PASS | SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RUNA_API_KEY, RUNA_TOKEN_SECRET |
| runa_audit_handler | no unauthenticated mode | PASS | RUNA_ALLOW_UNAUTHENTICATED absent |
| runa_audit_handler | deployed code = repository file | PASS | matches aws/lambda/runa_audit_handler.py |
| runa_audit_handler | last modified | INFO | 2026-11-06T05:18:34.000+0000 |
| runa_audit_handler | function URL | INFO | auth NONE, BUFFERED |
| runa_audit_handler | reserved concurrency | INFO | none |
| runa_audit_handler | last 7 days: invocations / errors / throttles | INFO | 3515 / 0 / 0 |
| runa_policy_handler | state | PASS | Active / Successful |
| runa_policy_handler | runtime | PASS | python3.12 |
| runa_policy_handler | timeout (s) | PASS | 12 (expected 12) |
| runa_policy_handler | memory (MB) | PASS | 256 (expected 256) |
| runa_policy_handler | required settings present (names only) | PASS | SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RUNA_API_KEY, RUNA_TOKEN_SECRET, RUNA_ADMIN_PASSPHRASE, RUNA_BOOTSTRAP_ADMINS |
| runa_policy_handler | no unauthenticated mode | PASS | RUNA_ALLOW_UNAUTHENTICATED absent |
| runa_policy_handler | deployed code = repository file | PASS | matches aws/lambda/runa_policy_handler.py |
| runa_policy_handler | last modified | INFO | 2026-11-06T05:17:58.000+0000 |
| runa_policy_handler | function URL | INFO | auth NONE, BUFFERED |
| runa_policy_handler | reserved concurrency | INFO | none |
| runa_policy_handler | last 7 days: invocations / errors / throttles | INFO | 3093 / 0 / 0 |
| runa_approvals_handler | state | PASS | Active / Successful |
| runa_approvals_handler | runtime | PASS | python3.12 |
| runa_approvals_handler | timeout (s) | PASS | 12 (expected 12) |
| runa_approvals_handler | memory (MB) | PASS | 256 (expected 256) |
| runa_approvals_handler | required settings present (names only) | PASS | SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RUNA_API_KEY, RUNA_TOKEN_SECRET |
| runa_approvals_handler | no unauthenticated mode | PASS | RUNA_ALLOW_UNAUTHENTICATED absent |
| runa_approvals_handler | deployed code = repository file | PASS | matches aws/lambda/runa_approvals_handler.py |
| runa_approvals_handler | last modified | INFO | 2026-11-06T05:18:57.000+0000 |
| runa_approvals_handler | function URL | INFO | auth NONE, BUFFERED |
| runa_approvals_handler | reserved concurrency | INFO | none |
| runa_approvals_handler | last 7 days: invocations / errors / throttles | INFO | 1314 / 0 / 0 |
| runa-ai-task | state | PASS | Active / Successful |
| runa-ai-task | runtime | PASS | python3.12 |
| runa-ai-task | timeout (s) | PASS | 18 (expected 18) |
| runa-ai-task | memory (MB) | PASS | 256 (expected 256) |
| runa-ai-task | required settings present (names only) | PASS | RUNA_API_KEY, GROQ_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY |
| runa-ai-task | no unauthenticated mode | PASS | RUNA_ALLOW_UNAUTHENTICATED absent |
| runa-ai-task | deployed code = repository file | PASS | matches aws/lambda/runa_ai_task_handler.py |
| runa-ai-task | last modified | INFO | 2026-11-06T05:19:03.000+0000 |
| runa-ai-task | function URL | INFO | auth NONE, BUFFERED |
| runa-ai-task | reserved concurrency | INFO | none |
| runa-ai-task | last 7 days: invocations / errors / throttles | INFO | 38 / 0 / 0 |
| keep-alive | EventBridge rule runa-supabase-keepalive | PASS | ENABLED, rate(1 day) |

Not covered here (needs the Supabase SQL editor): `select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;` must show `true` for every table.
