/**
 * The live-readiness check grades configuration correctly and treats a back door or a missing
 * secret as a failure, never a warning.
 *
 *   node --no-warnings scripts/check_live_readiness.test.mjs
 */

import assert from "node:assert/strict";
import { assessFunction, EXPECTED } from "./check_live_readiness.mjs";

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

const good = (name, over = {}) => ({
  Runtime: "python3.12",
  MemorySize: 256,
  Timeout: EXPECTED[name].timeout,
  State: "Active",
  LastUpdateStatus: "Successful",
  EnvKeys: [...EXPECTED[name].required],
  ...over,
});
const statusOf = (rows, check) => rows.find((r) => r.check === check)?.status;

console.log("live readiness assessment");

test("a function deployed as expected passes every check", () => {
  for (const name of Object.keys(EXPECTED)) {
    const rows = assessFunction(name, good(name), true);
    assert.deepEqual(rows.filter((r) => r.status !== "PASS"), [], name);
  }
});

test("a missing secret setting is a failure that names it", () => {
  const rows = assessFunction("runa_policy_handler", good("runa_policy_handler", { EnvKeys: ["SUPABASE_URL", "RUNA_API_KEY"] }), true);
  const r = rows.find((x) => x.check.startsWith("required settings"));
  assert.equal(r.status, "FAIL");
  assert.match(r.detail, /RUNA_TOKEN_SECRET/);
  assert.match(r.detail, /RUNA_ADMIN_PASSPHRASE/);
});

test("an unauthenticated-mode flag is a failure even when everything else is right", () => {
  const cfg = good("runa_audit_handler", { EnvKeys: [...EXPECTED.runa_audit_handler.required, "RUNA_ALLOW_UNAUTHENTICATED"] });
  assert.equal(statusOf(assessFunction("runa_audit_handler", cfg, true), "no unauthenticated mode"), "FAIL");
});

test("deployed code that differs from the repository is a failure; an impossible comparison is a warning", () => {
  assert.equal(statusOf(assessFunction("runa-ai-task", good("runa-ai-task"), false), "deployed code = repository file"), "FAIL");
  assert.equal(statusOf(assessFunction("runa-ai-task", good("runa-ai-task"), null), "deployed code = repository file"), "WARN");
});

test("size and timing drift is a warning, a failed update is a failure, a missing function fails", () => {
  const rows = assessFunction("runa_approvals_handler", good("runa_approvals_handler", { Timeout: 30, MemorySize: 128, LastUpdateStatus: "Failed" }), true);
  assert.equal(statusOf(rows, "timeout (s)"), "WARN");
  assert.equal(statusOf(rows, "memory (MB)"), "WARN");
  assert.equal(statusOf(rows, "state"), "FAIL");
  assert.equal(statusOf(assessFunction("runa_approvals_handler", null, null), "function exists"), "FAIL");
});

test("the extra demo token is flagged", () => {
  const cfg = good("runa-ai-task", { EnvKeys: [...EXPECTED["runa-ai-task"].required, "DEMO_SHARED_TOKEN"] });
  assert.equal(statusOf(assessFunction("runa-ai-task", cfg, true), "extra shared token"), "WARN");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
