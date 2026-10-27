/**
 * The evidence report must count tests exactly as the run printed them and never report a failed
 * suite as passed.
 *
 *   node --no-warnings scripts/evidence_report.test.mjs
 */

import assert from "node:assert/strict";
import { functionalAreas, parseTestLog, runMerged, securityCases } from "./evidence_report.mjs";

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

const GREEN = `
> tsc -p tsconfig.electron.json

=== audit hash chain ===
auditChain
  PASS  a
14 passed, 0 failed

=== sql bundle is current ===
bundle is current

=== lambda handlers ===
test_x (__main__.T.test_x) ... ok
----------------------------------------------------------------------
Ran 168 tests in 1.425s

OK

============================================================
All 3 suites passed in 23.2s.
`;

const RED = `
=== exam mode ===
  FAIL  something
12 passed, 2 failed

=== lambda handlers ===
Ran 10 tests in 0.1s

FAILED (failures=1, errors=2)

=== sql bundle is current ===
stale bundle

============================================================
3 of 3 suites FAILED in 5.0s:
  - exam mode
  - lambda handlers
  - sql bundle is current
`;

console.log("evidence report parser");

test("a green run is read suite by suite with exact counts", () => {
  const r = parseTestLog(GREEN);
  assert.equal(r.allPassed, true);
  assert.equal(r.seconds, 23.2);
  assert.deepEqual(r.suites, [
    { name: "audit hash chain", kind: "JavaScript", total: 14, failed: 0, status: "PASS", cases: [{ group: "audit hash chain", name: "a", result: "PASS" }] },
    { name: "sql bundle is current", kind: "check", total: null, failed: null, status: "PASS", cases: [] },
    { name: "lambda handlers", kind: "Python unittest", total: 168, failed: 0, status: "PASS", cases: [{ group: "T", name: "test_x", result: "PASS" }] },
  ]);
});

test("failures are counted and every failed suite is reported as FAIL", () => {
  const r = parseTestLog(RED);
  assert.equal(r.allPassed, false);
  assert.equal(r.seconds, 5.0);
  assert.deepEqual(r.suites.map((s) => [s.name, s.total, s.failed, s.status]), [
    ["exam mode", 14, 2, "FAIL"],
    ["lambda handlers", 10, 3, "FAIL"],
    ["sql bundle is current", null, null, "FAIL"],
  ]);
});

test("Windows line endings parse the same", () => {
  assert.deepEqual(parseTestLog(GREEN.replace(/\n/g, "\r\n")), parseTestLog(GREEN));
});

test("stdout and stderr are captured in the order they were written (unittest reports on stderr)", () => {
  const script = "process.stdout.write('=== a ===\\n'); process.stderr.write('Ran 2 tests in 0.1s\\n'); process.stdout.write('=== b ===\\n'); process.stderr.write('Ran 3 tests in 0.1s\\n')";
  const r = runMerged(`node -e "${script}"`);
  assert.equal(r.status, 0);
  assert.deepEqual(parseTestLog(r.out).suites.map((s) => [s.name, s.total]), [["a", 2], ["b", 3]]);
});

test("security cases are listed by name with their result, from JS suites and Lambda auth classes only", () => {
  const log = `
=== approval authorization ===
  PASS  a student cannot approve
  FAIL  agent:approve checks the administrator first

=== exam mode ===
  PASS  not a security case

=== lambda handlers ===
test_forged_role_ignored (__main__.AuthBlockTests.test_forged_role_ignored) ... ok
test_student_cannot_decide (__main__.ApprovalTests.test_student_cannot_decide) ... FAIL
test_paging (__main__.AuditPagingAndLateInsertTests.test_paging) ... ok
test_erasure_rewrites_approvals (__main__.AuditFlowTests.test_erasure_rewrites_approvals) ... ok
test_attendance_rules (__main__.AuditFlowTests.test_attendance_rules) ... ok
Ran 5 tests in 0.1s
`;
  assert.deepEqual(securityCases(parseTestLog(log)), [
    { group: "approval authorization", name: "a student cannot approve", result: "PASS" },
    { group: "approval authorization", name: "agent:approve checks the administrator first", result: "FAIL" },
    { group: "lambda: AuthBlockTests", name: "test_forged_role_ignored", result: "PASS" },
    { group: "lambda: ApprovalTests", name: "test_student_cannot_decide", result: "FAIL" },
    { group: "lambda: privacy lifecycle", name: "test_erasure_rewrites_approvals", result: "PASS" },
  ]);
});

test("a unittest case whose result follows its own log output is still listed", () => {
  const log = `
=== sidecar local token ===
test_a (__main__.LocalTokenTests.test_a) ... ok
test_b (__main__.LocalTokenTests.test_b) ... [service] USB backend unavailable - using stub USB list
ok
test_c (__main__.LocalTokenTests.test_c) ... ok
Ran 3 tests in 0.1s
`;
  assert.deepEqual(parseTestLog(log).suites[0].cases.map((c) => [c.name, c.result]), [["test_a", "PASS"], ["test_b", "PASS"], ["test_c", "PASS"]]);
});

test("suites are grouped by functional area with summed counts; an unlisted suite shows as Other", () => {
  const log = `
=== exam mode ===
12 passed, 2 failed

=== clipboard history ===
6 passed, 0 failed

=== a brand new suite ===
3 passed, 0 failed
`;
  assert.deepEqual(functionalAreas(parseTestLog(log)), [
    { area: "Exam mode", suites: ["exam mode", "clipboard history"], tests: 20, failed: 2, status: "FAIL" },
    { area: "Other", suites: ["a brand new suite"], tests: 3, failed: 0, status: "PASS" },
  ]);
});

test("a run that never reached the suites is not a pass", () => {
  const r = parseTestLog("error TS2304: Cannot find name 'x'.\n");
  assert.equal(r.allPassed, false);
  assert.deepEqual(r.suites, []);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
