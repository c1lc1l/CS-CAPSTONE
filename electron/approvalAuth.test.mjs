/**
 * Regression tests for the local approval authorization defect (sprint task T-01).
 *
 * Before the fix, the main process took the approver's identity from the renderer and never checked
 * the signed-in role, so code in a student's renderer could approve a queued action and have it run
 * on that PC. These tests pin the rules (pure guard) and that every approval handler applies them
 * before it writes or executes anything (source checks, as in integrity.test.mjs).
 *
 *   npm run build:electron && node --no-warnings electron/approvalAuth.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { approverOf, reviewerOf, proposerOf, ADMIN_ONLY, NOT_SIGNED_IN, NOT_PENDING, SELF_APPROVAL } = require(
  "../dist-electron/electron/approvalAuth.js",
);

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

const admin = { userId: "it.admin@pcu.edu.ph", role: "admin" };
const student = { userId: "juan.delacruz@pcu.edu.ph", role: "student" };
const professor = { userId: "prof.santos@pcu.edu.ph", role: "professor" };
const pending = (over = {}) => ({ status: "pending", requesterId: student.userId, requesterRole: "student", ...over });

console.log("approval authorization");

test("a student cannot approve, even a pending request", () => {
  assert.deepEqual(approverOf(student, pending()), { ok: false, error: ADMIN_ONLY });
});

test("a professor cannot approve", () => {
  assert.deepEqual(approverOf(professor, pending()), { ok: false, error: ADMIN_ONLY });
});

test("nobody signed in cannot approve", () => {
  assert.deepEqual(approverOf(null, pending()), { ok: false, error: NOT_SIGNED_IN });
  assert.deepEqual(approverOf(undefined, pending()), { ok: false, error: NOT_SIGNED_IN });
  assert.deepEqual(approverOf({ userId: "  ", role: "admin" }, pending()), { ok: false, error: NOT_SIGNED_IN });
});

test("an administrator approves a student's request in the administrator's own name", () => {
  assert.deepEqual(approverOf(admin, pending()), { ok: true, value: admin.userId });
});

test("a non-administrator learns nothing about the request: the role is checked first", () => {
  assert.deepEqual(approverOf(student, null), { ok: false, error: ADMIN_ONLY });
  assert.deepEqual(approverOf(student, pending({ status: "approved" })), { ok: false, error: ADMIN_ONLY });
});

test("a decided or missing request cannot be approved", () => {
  assert.deepEqual(approverOf(admin, null), { ok: false, error: NOT_PENDING });
  assert.deepEqual(approverOf(admin, pending({ status: "approved" })), { ok: false, error: NOT_PENDING });
  assert.deepEqual(approverOf(admin, pending({ status: "rejected" })), { ok: false, error: NOT_PENDING });
});

test("a request raised under a non-admin role cannot be approved by the same person (any letter case)", () => {
  const own = pending({ requesterId: "IT.Admin@pcu.edu.ph", requesterRole: "student" });
  assert.deepEqual(approverOf(admin, own), { ok: false, error: SELF_APPROVAL });
});

test("an administrator's own administrator request may still be approved by them (rule unchanged)", () => {
  assert.deepEqual(approverOf(admin, pending({ requesterId: admin.userId, requesterRole: "admin" })), { ok: true, value: admin.userId });
});

test("only an administrator may reject or ask for more information", () => {
  assert.deepEqual(reviewerOf(admin), { ok: true, value: admin.userId });
  assert.deepEqual(reviewerOf(student), { ok: false, error: ADMIN_ONLY });
  assert.deepEqual(reviewerOf(professor), { ok: false, error: ADMIN_ONLY });
  assert.deepEqual(reviewerOf(null), { ok: false, error: NOT_SIGNED_IN });
});

test("the requester of a proposal is the person signed in, never a role the renderer claims", () => {
  assert.deepEqual(proposerOf(student), { ok: true, value: student });
  assert.deepEqual(proposerOf(professor), { ok: true, value: professor });
  assert.deepEqual(proposerOf(admin), { ok: true, value: admin });
  assert.deepEqual(proposerOf(null), { ok: false, error: NOT_SIGNED_IN });
  assert.deepEqual(proposerOf({ userId: "x@pcu.edu.ph", role: "system" }), { ok: false, error: NOT_SIGNED_IN });
});

// ── The handlers apply the guard before writing or executing ──────────────

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const handler = (channel) => {
  const start = main.indexOf(`"${channel}",`) >= 0 ? main.indexOf(`"${channel}",`) : main.indexOf(`"${channel}"`);
  assert.ok(start > 0, `handler ${channel} not found`);
  const end = main.indexOf("ipcMain.handle(", start);
  return main.slice(start, end > start ? end : undefined);
};
const before = (body, first, second) => {
  const a = body.indexOf(first);
  const b = body.indexOf(second);
  assert.ok(a >= 0, `${first} missing`);
  assert.ok(b >= 0, `${second} missing`);
  assert.ok(a < b, `${first} must come before ${second}`);
};

// Since T-18 every decision goes through decideInCloud (approvalDecision.ts), which checks the
// decider before it reads anything; approvalDecision.test.mjs tests that behaviour directly.

test("agent:approve decides as the signed-in administrator, in the cloud, before it executes", () => {
  const body = handler("agent:approve");
  before(body, "const session = store.get(\"session\")", "decideInCloud<ApprovalRequest>(");
  assert.match(body, /decider: reviewerOf\(session\)/);
  assert.match(body, /approverOf\(session, row\)/);
  before(body, "if (!outcome.ok)", "executeAction(");
  assert.ok(!/args\.approverUserId/.test(body), "approver identity still taken from the renderer");
});

test("agent:reject and agent:request-info decide as the signed-in administrator, in the cloud", () => {
  for (const channel of ["agent:reject", "agent:request-info"]) {
    const body = handler(channel);
    assert.match(body, /decider: reviewerOf\(store\.get\("session"\)\)/, channel);
    before(body, "decideInCloud<ApprovalRequest>(", "if (!outcome.ok)");
    assert.ok(!/args\.(approverUserId|byUserId)/.test(body), `${channel} still takes identity from the renderer`);
  }
});

test("agent:propose takes the requester from the session before classifying or executing", () => {
  const body = handler("agent:propose");
  before(body, "proposerOf(store.get(\"session\")", "classifyAction(");
  before(body, "proposerOf(store.get(\"session\")", "queueApproval(");
  before(body, "proposerOf(store.get(\"session\")", "executeAction(");
  assert.ok(!/args\.requester(Id|Role)/.test(body), "requester identity still taken from the renderer");
  assert.ok(!/requesterId, requesterRole, evidence\s*}\s*=\s*args/.test(body), "requester destructured from args");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
