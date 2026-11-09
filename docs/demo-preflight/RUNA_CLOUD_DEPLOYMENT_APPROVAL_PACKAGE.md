# RUNA cloud deployment approval package (1.0.1-rc.2)

**For:** the researcher who authorizes live cloud changes, and the AWS account owner who runs them.

**Status: DEPLOYED except step 5b, on 2026-11-06.** Steps 1 to 5a are live, and section 5 check 1 passes. Step 5b is held until the lab PCs run rc.2. Section 5 checks 2 to 8 are still to do: they need test identities on an authorized PC, so they run with the smoke test. The record is in section 8.

**Build 1.0.1-rc.4 (2026-11-09) runs on this cloud unchanged:** its Lambda sources are identical to rc.2. Wherever this package says lab PCs must run rc.2, rc.4 counts. See the [release manifest](RUNA_RELEASE_MANIFEST.md).

## 1. What approval covers

| # | Target | Change | Why |
|---|---|---|---|
| 1 | Supabase project (SQL editor) | Migration `012_attendance_idempotency_station_truth.sql` | Retry-safe attendance and audit rows; station rows stop implying a PC checked in |
| 2 | Lambda `runa_policy_handler` | New code | Sessions bound to lab, PC and class; NAT-aware throttling; station truth; policy version |
| 3 | Lambda `runa_audit_handler` | New code | Attendance bound to the session; professor scoping; roster audit; H7 and T-21 ship with this |
| 4 | Lambda `runa_approvals_handler` | New code | T-18 one decision per request; safe error messages |
| 5 | Lambda `runa-ai-task` | New code, then **one new environment variable** `RUNA_TOKEN_SECRET` | Role from the signed session, not the request |
| 6 | Lab PCs | Install 1.0.1-rc.2 | Separate ICTC authorization; see the runbook |

Source revision and hashes: see section 7, which is filled from the release manifest.

## 2. Compatibility: the exe and the cloud move together

**After steps 2–3, builds older than rc.2 cannot sign students in** (they do not send the hostname, so they get `unassigned_pc`), and cannot write attendance. Administrators and professors can still sign in on an older build.

**Do not run rc.2 with students before steps 2–3 either.** It can sign in against the old Lambdas, but they refuse its check-in with an `ok: false` answer the app does not read, so it marks the row as sent and attendance is lost silently (R-20). Deploy the cloud first.

So:
- Deploy only when no class is relying on an older build. **RUNA is already running outside the development PC:** on 2026-11-06 lab PC `CL10-02` was signed in as an administrator and `Jeebitot` was checking in. Administrators keep working through the update. Find out which build each one runs, because a student cannot sign in on anything older than rc.2 after step 2.
- **A rollback restores both sides.** Rolling back only the exe leaves students unable to sign in.
- Sessions signed in before step 2 carry no lab claim and are refused for attendance until the person signs in again. They last 10 hours at most.

## 3. Before anything: take the rollback copies (read-only)

Owner, profile `Marika`, region `ap-southeast-1`. Never the default profile.

```powershell
aws login --profile Marika
aws sts get-caller-identity --profile Marika           # expect account 247860635646
$dir = "C:\Runa-Releases\lambda-rollback-$(Get-Date -Format yyyyMMdd-HHmm)"; New-Item -ItemType Directory $dir
foreach ($fn in "runa_audit_handler","runa_policy_handler","runa_approvals_handler","runa-ai-task") {
  aws lambda get-function --function-name $fn --profile Marika --region ap-southeast-1 --query Code.Location --output text | ForEach-Object { Invoke-WebRequest $_ -OutFile "$dir\$fn.zip" }
  aws lambda get-function-configuration --function-name $fn --profile Marika --region ap-southeast-1 > "$dir\$fn.config.json"
}
```

`*.config.json` holds secrets in plain text. Keep that folder local, and delete it when the pilot is over.

Also take a Supabase backup, or at least export `stations`, before step 1 changes that table's default.

**Done 2026-11-06:** all four functions saved and matched to the live `CodeSha256`, and `stations` exported (2 rows), in `C:\Runa-Releases\lambda-rollback-20261106-1044` on the development PC. That folder holds secrets. Keep it local.

## 4. Deployment steps, in this order

Build the zips from the tagged commit: `python scripts/package_lambdas.py`, which writes `aws/lambda/*.zip`.

| Step | Action | Expected effect | Data impact | Verify before going on |
|---|---|---|---|---|
| 1 | Paste `aws/supabase/migrations/012_attendance_idempotency_station_truth.sql` into the Supabase SQL editor | None visible | Adds nullable columns and unique indexes; drops the default and NOT NULL on `stations.last_seen_at`. **No row is changed or removed** | Admin SETUP shows migration 12 as present, after step 2 |
| 2 | `aws lambda update-function-code --function-name runa_policy_handler --zip-file fileb://aws/lambda/runa_policy_handler.zip --profile Marika --region ap-southeast-1` | Sign-ins carry lab, PC and class; older exes can no longer sign students in | Failed sign-ins use new bucket names; old ones age out in 10 minutes | Section 5 checks 1–3 |
| 3 | The same for `runa_audit_handler` | Attendance needs a session | None to existing rows | Section 5 checks 4–6 |
| 4 | The same for `runa_approvals_handler` | One decision per request | None | Section 5 check 7 |
| 5a | The same for `runa-ai-task`, whose zip is `aws/lambda/runa_ai_task_handler.zip` | Every caller is treated as a student until 5b | None | The assistant answers |
| 5b | Add `RUNA_TOKEN_SECRET`, **merging with the existing variables** (below), only once rc.2 is what people use | The assistant needs a signed session | None | Section 5 check 8 |

`update-function-configuration --environment` **replaces all variables**, so a careless command deletes `GROQ_API_KEY`. Merge from the current values:

```powershell
$cfg = aws lambda get-function-configuration --function-name runa-ai-task --profile Marika --region ap-southeast-1 | ConvertFrom-Json
$secret = (aws lambda get-function-configuration --function-name runa_policy_handler --profile Marika --region ap-southeast-1 | ConvertFrom-Json).Environment.Variables.RUNA_TOKEN_SECRET
$vars = @{}; $cfg.Environment.Variables.PSObject.Properties | ForEach-Object { $vars[$_.Name] = $_.Value }
$vars["RUNA_TOKEN_SECRET"] = $secret
$file = New-TemporaryFile; @{ Variables = $vars } | ConvertTo-Json | Set-Content -Encoding ascii $file
aws lambda update-function-configuration --function-name runa-ai-task --environment "file://$file" --profile Marika --region ap-southeast-1
Remove-Item $file
```

## 5. Verify the deployed behaviour

A change is complete when it is seen working on the deployed function, not when the code is committed. Use an authorized test class and test identities, on the authorized smoke-test PC.

| # | Check | Pass |
|---|---|---|
| 1 | `node scripts/check_live_readiness.mjs`, then compare with the LF hashes in the manifest | The four functions match the manifest |
| 2 | Admin SETUP | Migration 12 present, no red banner |
| 3 | Sign in as the test student on an assigned PC; then on an unassigned PC | First works; second shows "not assigned to a lab" |
| 4 | Sign in; the professor sees the check-in with the right class, lab and PC | Correct row |
| 5 | Sign out | `time_out` set, one row only |
| 6 | Faculty code: only that professor's classes are listed; the other lab's roster is refused | As stated |
| 7 | Reject a test approval twice from two windows | One decision stands |
| 8 | Assistant while signed in works; audit log shows no `role: admin` for a student | As stated |

## 6. Rollback

| Layer | Action |
|---|---|
| Lambdas | `aws lambda update-function-code --function-name <fn> --zip-file fileb://<rollback folder>\<fn>.zip …` for each. For `runa-ai-task`, also restore the variables from its saved config |
| Exe | Uninstall rc.2 (Settings → Apps, or `Uninstall PCU Lab Portal.exe /S`). Put the earlier build back |
| Migration | **Usually leave it.** It is additive and the old Lambdas ignore it. If it must go: `drop index if exists uq_attendance_client_op; drop index if exists uq_audit_client_op; alter table lab_attendance_sessions drop column if exists client_op_id; alter table audit_log drop column if exists client_op_id; alter table stations drop column if exists policy_version, drop column if exists policy_seen_at; update stations set last_seen_at = coalesce(last_seen_at, created_at); alter table stations alter column last_seen_at set default now(), alter column last_seen_at set not null;` |

Rolling back the Lambdas reopens every issue in this package: the shared key can write attendance again, and professors can reach other labs. Use it to finish a session, not to start one.

## 7. Evidence and identifiers

Filled from `release/rc-1.0.1-rc.2/release-manifest.json` and the reports. Regression evidence: [RUNA_INTEGRATION_TEST_REPORT.md](RUNA_INTEGRATION_TEST_REPORT.md).

| Item | Value |
|---|---|
| Source revision | `ac0211ee5e410e7635c4daf0014fe5b12912310f` |
| Build | 1.0.1-rc.2 |
| Exe SHA-256 | `df12f7fa86c14126712961bf265bbead026d9f0962109299fd3bc8a0d37c100f` |
| Regression | Workflows 44/44, Lambda 189, SQL 20/20, packaged end to end 58/58 |

Expected source hashes, LF-normalised:

| File | SHA-256 |
|---|---|
| `runa_audit_handler.py` | `41c252cfba4ee47bf63c4080a0b8c34e31367eb43874388d6d27eaf0d2d8f17e` |
| `runa_policy_handler.py` | `12c74023faa67abbf30df097dba4672dd4973b9c7015d9a9f7c9b66159784197` |
| `runa_approvals_handler.py` | `69c0006af72e5d1963ced100136919832fc2c253f9e352905aaaa7e9d214ac5e` |
| `runa_ai_task_handler.py` | `e151fef239580949f1c40dff9bbe97e4d2916289d50f9cd33ad7127d92dc12c3` |

## 8. Decision

| | |
|---|---|
| Approved by | Project owner (GitHub `c1lc1l`) |
| Date | 2026-11-06 |
| Steps approved | Cloud update, steps 1 to 5b. Lab PCs (row 6) are not covered and need ICTC |
| Operator | Step 1: project owner, in the Supabase SQL editor. Steps 2 to 5a: Claude Code, under the owner's approval |

## 9. Deployment record

| Step | Time (UTC, 2026-11-06) | Result |
|---|---|---|
| 1 Migration 012 | Before 05:16 | New columns present; `stations.last_seen_at` has no default and is not required |
| 2 `runa_policy_handler` | 05:17:58 | Live code matches the zip; 401 with no key; read-only calls with the shared key answered |
| 3 `runa_audit_handler` | 05:18:34 | Live code matches the zip; 401 with no key |
| 4 `runa_approvals_handler` | 05:18:57 | Live code matches the zip; 401 with no key |
| 5a `runa-ai-task` | 05:19:03 | Live code matches the zip; 401 with no key; a short test prompt was answered |
| 5b `RUNA_TOKEN_SECRET` | **Held** | Until now every assistant caller is treated as a student, which is the safe side |
| Check 1 | 05:20:08 | 0 FAIL, 0 WARN: [evidence](../evidence/deployment/2026-11-06_live_readiness.md) |

No student was mid-session at any step: no open attendance rows, and no student events in the 7 minutes before each one. Logs showed no errors. Real heartbeats from `CL10-02` were written through the new audit Lambda at 05:19, with `client_op_id` set.

`CL10-01`, `CL10-02` and `Jeebitot` kept checking in after step 2, but none reported a policy version, so all three are on builds older than rc.2. Students cannot sign in on them until rc.2 is installed.
