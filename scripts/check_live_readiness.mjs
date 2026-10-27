/**
 * Read-only check of RUNA's live AWS configuration before field testing (sprint task T-03).
 *
 *   aws login --profile Marika                       (first, if the login session has expired)
 *   node scripts/check_live_readiness.mjs [--profile Marika] [--region ap-southeast-1]
 *
 * Every AWS call is a read (get / list / describe). Nothing is invoked or changed. Environment
 * variables are read as NAMES ONLY (`keys(...)` in the query), so no secret value is ever fetched into
 * the output. The deployed code of each function is downloaded through its temporary link and compared
 * with the repository file it should have been built from; the link itself is never printed.
 *
 * Writes docs/evidence/deployment/<date>_live_readiness.md. Exits 1 when a check fails, 3 when AWS
 * cannot be reached with the profile (nothing is written then).
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** What each deployed function should look like (handoff of 2026-10-15 and the handlers' own code). */
export const EXPECTED = {
  runa_audit_handler: {
    source: "aws/lambda/runa_audit_handler.py",
    timeout: 12,
    required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RUNA_API_KEY", "RUNA_TOKEN_SECRET"],
  },
  runa_policy_handler: {
    source: "aws/lambda/runa_policy_handler.py",
    timeout: 12,
    required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RUNA_API_KEY", "RUNA_TOKEN_SECRET", "RUNA_ADMIN_PASSPHRASE", "RUNA_BOOTSTRAP_ADMINS"],
  },
  runa_approvals_handler: {
    source: "aws/lambda/runa_approvals_handler.py",
    timeout: 12,
    required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RUNA_API_KEY", "RUNA_TOKEN_SECRET"],
  },
  "runa-ai-task": {
    source: "aws/lambda/runa_ai_task_handler.py",
    timeout: 18,
    required: ["RUNA_API_KEY", "GROQ_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
  },
};
export const MEMORY_MB = 256;
export const RUNTIME = "python3.12";
/** Present at all = an unauthenticated or extra-key back door is configured. */
export const FORBIDDEN_ENV = ["RUNA_ALLOW_UNAUTHENTICATED"];
export const WARN_ENV = ["DEMO_SHARED_TOKEN"];

/** Pure: grades one function's configuration. Exported for its test. */
export function assessFunction(name, cfg, codeMatches) {
  const exp = EXPECTED[name];
  const out = [];
  const add = (check, status, detail) => out.push({ check, status, detail });
  if (!cfg) {
    add("function exists", "FAIL", "not found or not readable");
    return out;
  }
  add("state", cfg.State === "Active" && cfg.LastUpdateStatus === "Successful" ? "PASS" : "FAIL", `${cfg.State} / ${cfg.LastUpdateStatus}`);
  add("runtime", cfg.Runtime === RUNTIME ? "PASS" : "WARN", String(cfg.Runtime));
  add("timeout (s)", cfg.Timeout === exp.timeout ? "PASS" : "WARN", `${cfg.Timeout} (expected ${exp.timeout})`);
  add("memory (MB)", cfg.MemorySize === MEMORY_MB ? "PASS" : "WARN", `${cfg.MemorySize} (expected ${MEMORY_MB})`);
  const keys = new Set(cfg.EnvKeys ?? []);
  const missing = exp.required.filter((k) => !keys.has(k));
  add("required settings present (names only)", missing.length ? "FAIL" : "PASS", missing.length ? `missing: ${missing.join(", ")}` : exp.required.join(", "));
  const forbidden = FORBIDDEN_ENV.filter((k) => keys.has(k));
  add("no unauthenticated mode", forbidden.length ? "FAIL" : "PASS", forbidden.length ? `set: ${forbidden.join(", ")}` : "RUNA_ALLOW_UNAUTHENTICATED absent");
  const extra = WARN_ENV.filter((k) => keys.has(k));
  if (extra.length) add("extra shared token", "WARN", `set: ${extra.join(", ")} (accepted in addition to RUNA_API_KEY)`);
  add("deployed code = repository file", codeMatches === true ? "PASS" : codeMatches === false ? "FAIL" : "WARN",
    codeMatches === true ? `matches ${exp.source}` : codeMatches === false ? `differs from ${exp.source} at this commit` : "could not compare");
  return out;
}

function aws(args, profile, region) {
  const r = spawnSync("aws", [...args, "--profile", profile, "--region", region, "--no-cli-pager", "--output", "json"], {
    encoding: "utf8",
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error) return { ok: false, err: r.error.message };
  if (r.status !== 0) return { ok: false, err: (r.stderr || r.stdout).trim().split(/\r?\n/).pop() };
  try {
    return { ok: true, value: JSON.parse(r.stdout || "null") };
  } catch {
    return { ok: true, value: r.stdout.trim() };
  }
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function deployedCodeMatches(fn, profile, region) {
  const loc = aws(["lambda", "get-function", "--function-name", fn, "--query", "Code.Location"], profile, region);
  if (!loc.ok || typeof loc.value !== "string") return null;
  const res = await fetch(loc.value);
  if (!res.ok) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-lambda-"));
  try {
    const zip = path.join(dir, "code.zip");
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    const py = spawnSync("python", ["-c", "import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read('lambda_function.py'))", zip], { maxBuffer: 16 * 1024 * 1024 });
    if (py.status !== 0) return null;
    return sha256(py.stdout) === sha256(readFileSync(path.join(ROOT, EXPECTED[fn].source)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function metricSum(fn, metric, stat, profile, region) {
  const end = new Date();
  const start = new Date(end.getTime() - 7 * 86_400_000);
  const r = aws(["cloudwatch", "get-metric-statistics", "--namespace", "AWS/Lambda", "--metric-name", metric,
    "--dimensions", `Name=FunctionName,Value=${fn}`, "--start-time", start.toISOString(), "--end-time", end.toISOString(),
    "--period", "604800", "--statistics", stat, "--query", `Datapoints[0].${stat}`], profile, region);
  return r.ok ? r.value ?? 0 : `unavailable (${r.err})`;
}

async function main() {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
  };
  const profile = arg("--profile", "Marika");
  const region = arg("--region", "ap-southeast-1");

  const who = aws(["sts", "get-caller-identity", "--query", "Account"], profile, region);
  if (!who.ok) {
    console.error(`Cannot reach AWS with profile "${profile}": ${who.err}`);
    console.error(`Run: aws login --profile ${profile}   then run this script again. Nothing was written.`);
    process.exitCode = 3;
    return;
  }
  const account = String(who.value);
  const rows = [];
  const add = (scope, check, status, detail) => rows.push({ scope, check, status, detail });

  const settings = aws(["lambda", "get-account-settings", "--query", "AccountLimit.{limit:ConcurrentExecutions,unreserved:UnreservedConcurrentExecutions}"], profile, region);
  if (settings.ok) {
    const limit = settings.value?.limit;
    add("account", "Lambda concurrent executions", limit >= 100 ? "PASS" : "WARN",
      `${limit} (unreserved ${settings.value?.unreserved}); 10-20 PCs need the quota raise or the documented 10-limit fallback`);
  } else add("account", "Lambda concurrent executions", "FAIL", settings.err);
  const quota = aws(["service-quotas", "list-requested-service-quota-change-history-by-quota", "--service-code", "lambda", "--quota-code", "L-B99A9384",
    "--query", "RequestedQuotas[].{status:Status,desired:DesiredValue,created:Created}"], profile, region);
  add("account", "quota increase requests (L-B99A9384)", "INFO", quota.ok ? (quota.value?.length ? JSON.stringify(quota.value) : "none requested") : quota.err);

  for (const fn of Object.keys(EXPECTED)) {
    const cfg = aws(["lambda", "get-function-configuration", "--function-name", fn, "--query",
      "{Runtime:Runtime,MemorySize:MemorySize,Timeout:Timeout,State:State,LastUpdateStatus:LastUpdateStatus,LastModified:LastModified,EnvKeys:keys(Environment.Variables || `{}`)}"], profile, region);
    const matches = cfg.ok ? await deployedCodeMatches(fn, profile, region) : null;
    for (const r of assessFunction(fn, cfg.ok ? cfg.value : null, matches)) add(fn, r.check, r.status, r.detail);
    if (cfg.ok) add(fn, "last modified", "INFO", String(cfg.value.LastModified));
    const url = aws(["lambda", "get-function-url-config", "--function-name", fn, "--query", "{auth:AuthType,mode:InvokeMode}"], profile, region);
    add(fn, "function URL", "INFO", url.ok ? `auth ${url.value.auth}, ${url.value.mode}` : url.err);
    const reserved = aws(["lambda", "get-function-concurrency", "--function-name", fn, "--query", "ReservedConcurrentExecutions"], profile, region);
    add(fn, "reserved concurrency", "INFO", reserved.ok ? String(reserved.value ?? "none") : reserved.err);
    add(fn, "last 7 days: invocations / errors / throttles", "INFO",
      ["Invocations", "Errors", "Throttles"].map((m) => metricSum(fn, m, "Sum", profile, region)).join(" / "));
  }

  const rule = aws(["events", "describe-rule", "--name", "runa-supabase-keepalive", "--query", "{state:State,schedule:ScheduleExpression}"], profile, region);
  add("keep-alive", "EventBridge rule runa-supabase-keepalive", rule.ok && rule.value.state === "ENABLED" ? "PASS" : "WARN", rule.ok ? `${rule.value.state}, ${rule.value.schedule}` : rule.err);

  const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const failed = rows.filter((r) => r.status === "FAIL").length;
  const warned = rows.filter((r) => r.status === "WARN").length;
  const dir = path.join(ROOT, "docs", "evidence", "deployment");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${date}_live_readiness.md`);
  writeFileSync(file, [
    "# Live infrastructure readiness (read-only check)",
    "",
    "| Field | Value |",
    "|---|---|",
    "| Evidence class | offline (configuration of the deployed cloud services; no service was invoked) |",
    `| Checked | ${now.toISOString()} |`,
    `| Repository commit compared | \`${sha}\` |`,
    `| AWS account | ending ...${account.slice(-4)} (profile \`${profile}\`, region ${region}) |`,
    "",
    `**Result:** ${failed} FAIL, ${warned} WARN. Only read operations were used; settings are listed by name, never by value.`,
    "",
    "| Scope | Check | Status | Detail |",
    "|---|---|---|---|",
    ...rows.map((r) => `| ${r.scope} | ${r.check} | ${r.status} | ${String(r.detail).replace(/\|/g, "/")} |`),
    "",
    "Not covered here (needs the Supabase SQL editor): `select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;` must show `true` for every table.",
    "",
  ].join("\n"), "utf8");
  console.log(`wrote ${path.relative(ROOT, file)}: ${failed} FAIL, ${warned} WARN`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}
