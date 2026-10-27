/**
 * Regression tests for offline approval synchronization (sprint task T-18, decision D-6).
 *
 * The defect: an approval made while the cloud was unreachable was saved on that PC only, the action
 * ran there, and the next cloud read put the request back to "pending", so it could be approved and
 * run again. These tests drive decideInCloud against a simulated cloud that can go offline, refuse or
 * silently ignore writes, fail the confirmation read, or receive another administrator's decision at
 * the worst moment. `approveAndRun` mirrors the agent:approve handler's policy (execute only on a
 * confirmed decision, at most once per PC); the source checks at the end pin main.ts to that policy.
 *
 *   npm run build:electron && node --no-warnings electron/approvalDecision.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { decideInCloud, sameDecision, sameLatestComment, DECISION_MESSAGES } = require("../dist-electron/electron/approvalDecision.js");
const { approverOf, reviewerOf, ADMIN_ONLY, NOT_PENDING, SELF_APPROVAL } = require("../dist-electron/electron/approvalAuth.js");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const admin = { userId: "it.admin@pcu.edu.ph", role: "admin" };
const admin2 = { userId: "second.admin@pcu.edu.ph", role: "admin" };
const student = { userId: "juan@pcu.edu.ph", role: "student" };
const pendingRow = (id = "r1", over = {}) => ({ id, status: "pending", requesterId: student.userId, requesterRole: "student", action: { type: "lock_cluster" }, ...over });

/**
 * A simulated approvals Lambda. `conditional` behaves like the patched Lambda (a decision only
 * applies to a still-pending row, otherwise it is reported as a conflict); without it, writes
 * overwrite, as the deployed Lambda does today.
 */
function fakeCloud(rows, opts = {}) {
  const state = {
    online: true,
    rows: new Map(rows.map((r) => [r.id, clone(r)])),
    writes: [],
    reads: 0,
    refuse: false,
    ignore: false,
    failReadAfterWrite: false,
    conditional: false,
    beforeApply: null,
    afterApply: null,
    ...opts,
  };
  return {
    state,
    async read() {
      state.reads += 1;
      if (!state.online || (state.failReadAfterWrite && state.writes.length > 0)) throw new Error("network unreachable");
      await Promise.resolve();
      return [...state.rows.values()].map(clone);
    },
    async write(row) {
      if (!state.online) throw new Error("network unreachable");
      if (state.refuse) throw new Error("forbidden");
      state.writes.push(clone(row));
      await Promise.resolve();
      state.beforeApply?.(state);
      if (state.ignore) return { conflicts: [] };
      const stored = state.rows.get(row.id);
      if (state.conditional && stored && stored.status !== "pending") return { conflicts: [row.id] };
      state.rows.set(row.id, clone(row));
      state.afterApply?.(state);
      return { conflicts: [] };
    },
  };
}

let clock = 1_760_000_000_000;
const approval = (session, id = "r1") => ({
  id,
  decider: reviewerOf(session),
  allow: (row) => {
    const c = approverOf(session, row);
    return c.ok ? null : c.error;
  },
  apply: (row, by) => ({ ...row, status: "approved", decision: { decidedAt: ++clock, decidedByUserId: by } }),
  confirmed: sameDecision,
});

/** The agent:approve policy: run only a confirmed decision, and at most once on this PC. */
async function approveAndRun(cloud, pc, session, id = "r1") {
  const outcome = await decideInCloud(cloud, pc.inFlight, approval(session, id));
  if (!outcome.ok) return outcome;
  if (pc.executed.has(id)) return { ...outcome, ran: false };
  pc.executed.add(id);
  pc.runs += 1;
  return { ...outcome, ran: true };
}
const newPc = () => ({ inFlight: new Set(), executed: new Set(), runs: 0 });

console.log("approval decisions (offline and duplicate safety)");

await test("an approval is saved, confirmed by the cloud, and only then reported; only that row is written", async () => {
  const cloud = fakeCloud([pendingRow("r1"), pendingRow("r2")]);
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.ok, true);
  assert.equal(out.request.status, "approved");
  assert.equal(out.request.decision.decidedByUserId, admin.userId);
  assert.equal(pc.runs, 1);
  assert.deepEqual(cloud.state.writes.map((w) => w.id), ["r1"], "exactly one row written");
  assert.equal(cloud.state.rows.get("r2").status, "pending", "the other request is untouched");
});

await test("disconnected: nothing is decided, written or run", async () => {
  const cloud = fakeCloud([pendingRow()], { online: false });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.deepEqual(out, { ok: false, code: "offline", error: DECISION_MESSAGES.offline });
  assert.equal(cloud.state.writes.length, 0);
  assert.equal(pc.runs, 0);
});

await test("connection lost after reading: the write fails, nothing runs, the request stays pending", async () => {
  const cloud = fakeCloud([pendingRow()]);
  cloud.read = (orig => async () => {
    const rows = await orig();
    cloud.state.online = false;
    return rows;
  })(cloud.read.bind(cloud));
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_saved");
  assert.equal(pc.runs, 0);
  assert.equal(cloud.state.rows.get("r1").status, "pending");
});

await test("cloud rejection: a write the cloud refuses runs nothing", async () => {
  const cloud = fakeCloud([pendingRow()], { refuse: true });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_saved");
  assert.equal(pc.runs, 0);
});

await test("cloud rejection: a write accepted but not applied (a non-administrator token) is caught by the confirmation read", async () => {
  const cloud = fakeCloud([pendingRow()], { ignore: true });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_confirmed");
  assert.equal(pc.runs, 0);
  assert.equal(cloud.state.rows.get("r1").status, "pending");
});

await test("the confirmation read fails: nothing runs on this PC (the cloud keeps the decision)", async () => {
  const cloud = fakeCloud([pendingRow()], { failReadAfterWrite: true });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_confirmed");
  assert.equal(pc.runs, 0);
  assert.equal(cloud.state.rows.get("r1").status, "approved");
});

await test("reconnect: an approval refused while offline can be made once after reconnecting, and only once", async () => {
  const cloud = fakeCloud([pendingRow()], { online: false });
  const pc = newPc();
  assert.equal((await approveAndRun(cloud, pc, admin)).code, "offline");
  cloud.state.online = true;
  assert.equal((await approveAndRun(cloud, pc, admin)).ok, true);
  const again = await approveAndRun(cloud, pc, admin);
  assert.deepEqual([again.code, again.error], ["not_pending", NOT_PENDING]);
  assert.equal(pc.runs, 1);
  assert.equal(cloud.state.writes.length, 1);
});

await test("repeated decisions at once on one PC: the second is refused while the first is in flight", async () => {
  const cloud = fakeCloud([pendingRow()]);
  const pc = newPc();
  const [a, b] = await Promise.all([approveAndRun(cloud, pc, admin), approveAndRun(cloud, pc, admin)]);
  assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
  assert.equal([a, b].find((o) => !o.ok).code, "busy");
  assert.equal(pc.runs, 1);
  assert.equal(cloud.state.writes.length, 1);
});

await test("a request another administrator already decided cannot be decided again", async () => {
  const cloud = fakeCloud([pendingRow("r1", { status: "approved", decision: { decidedAt: 1, decidedByUserId: admin2.userId } })]);
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_pending");
  assert.equal(cloud.state.writes.length, 0);
  assert.equal(pc.runs, 0);
});

await test("another administrator decides between our read and our write: the patched Lambda reports a conflict", async () => {
  const cloud = fakeCloud([pendingRow()], {
    conditional: true,
    beforeApply: (s) => s.rows.set("r1", { ...s.rows.get("r1"), status: "approved", decision: { decidedAt: 5, decidedByUserId: admin2.userId } }),
  });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "conflict");
  assert.equal(pc.runs, 0);
  assert.equal(cloud.state.rows.get("r1").decision.decidedByUserId, admin2.userId, "the first decision stands");
});

await test("another administrator overwrites our decision before we confirm it (deployed Lambda): nothing runs here", async () => {
  const cloud = fakeCloud([pendingRow()], {
    afterApply: (s) => s.rows.set("r1", { ...s.rows.get("r1"), decision: { decidedAt: 9, decidedByUserId: admin2.userId } }),
  });
  const pc = newPc();
  const out = await approveAndRun(cloud, pc, admin);
  assert.equal(out.code, "not_confirmed");
  assert.equal(pc.runs, 0);
});

await test("an approval runs at most once on a PC even if the cloud later shows the request pending again", async () => {
  const cloud = fakeCloud([pendingRow()]);
  const pc = newPc();
  assert.equal((await approveAndRun(cloud, pc, admin)).ran, true);
  cloud.state.rows.set("r1", pendingRow()); // e.g. a stale copy written back by an old client
  const again = await approveAndRun(cloud, pc, admin);
  assert.equal(again.ok, true);
  assert.equal(again.ran, false);
  assert.equal(pc.runs, 1);
});

await test("a non-administrator is refused before the cloud is contacted", async () => {
  const cloud = fakeCloud([pendingRow()]);
  const out = await decideInCloud(cloud, new Set(), approval(student));
  assert.deepEqual(out, { ok: false, code: "unauthorized", error: ADMIN_ONLY });
  assert.equal(cloud.state.reads, 0);
  assert.equal(cloud.state.writes.length, 0);
});

await test("self-approval of a non-admin request is refused without writing", async () => {
  const cloud = fakeCloud([pendingRow("r1", { requesterId: admin.userId, requesterRole: "student" })]);
  const out = await decideInCloud(cloud, new Set(), approval(admin));
  assert.deepEqual(out, { ok: false, code: "refused", error: SELF_APPROVAL });
  assert.equal(cloud.state.writes.length, 0);
});

await test("a rejection is also confirmed in the cloud before it counts", async () => {
  const cloud = fakeCloud([pendingRow()], { ignore: true });
  const reject = {
    id: "r1",
    decider: reviewerOf(admin),
    allow: (row) => (row && row.status === "pending" ? null : NOT_PENDING),
    apply: (row, by) => ({ ...row, status: "rejected", decision: { decidedAt: ++clock, decidedByUserId: by } }),
    confirmed: sameDecision,
  };
  assert.equal((await decideInCloud(cloud, new Set(), reject)).code, "not_confirmed");
  cloud.state.ignore = false;
  assert.equal((await decideInCloud(cloud, new Set(), reject)).request.status, "rejected");
});

await test("a request for information is confirmed by its latest comment", async () => {
  const cloud = fakeCloud([pendingRow()]);
  const info = {
    id: "r1",
    decider: reviewerOf(admin),
    allow: (row) => (row && row.status === "pending" ? null : NOT_PENDING),
    apply: (row, by) => ({ ...row, status: "info_requested", comments: [...(row.comments ?? []), { at: ++clock, byUserId: by, text: "Which drive?" }] }),
    confirmed: sameLatestComment,
  };
  const out = await decideInCloud(cloud, new Set(), info);
  assert.equal(out.ok, true);
  assert.equal(out.request.comments.at(-1).text, "Which drive?");
});

// ── main.ts follows the same policy ──────────────────────────────────────────

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const handler = (channel) => {
  const start = main.indexOf(`"${channel}",`);
  assert.ok(start > 0, `handler ${channel} not found`);
  return main.slice(start, main.indexOf("ipcMain.handle(", start));
};

await test("decision handlers never use this PC's cache and never write the whole queue", () => {
  assert.ok(!/function writeQueueShared/.test(main), "whole-queue writer still exists");
  for (const channel of ["agent:approve", "agent:reject", "agent:request-info"]) {
    const body = handler(channel);
    assert.match(body, /decideInCloud<ApprovalRequest>\(approvalsCloud, decisionsInFlight,/, channel);
    assert.ok(!/readQueueShared\(|writeQueueShared\(|upsertApprovalsRemote\(/.test(body), `${channel} bypasses decideInCloud`);
    assert.match(body, /if \(!outcome\.ok\) \{\s*logDecisionFailure\(/, `${channel} must log and stop on failure`);
  }
});

await test("agent:approve runs an approval at most once on this PC, and only after a confirmed decision", () => {
  const body = handler("agent:approve");
  const ok = body.indexOf("if (!outcome.ok)");
  const once = body.indexOf("getExecutedDispatchIds().includes(req.id)");
  const mark = body.indexOf("markDispatchExecuted(req.id)");
  const run = body.indexOf("executeAction(");
  assert.ok(ok > 0 && ok < once && once < mark && mark < run, "order: confirmed -> not yet run here -> mark -> run");
});

await test("a new request is sent as that one row, never as the whole cached queue", () => {
  const start = main.indexOf("async function queueApproval(");
  const body = main.slice(start, main.indexOf("\n}\n", start));
  assert.match(body, /approvalsCloud\.write\(request\)/);
  assert.ok(!/readQueueShared\(|upsertApprovalsRemote\(/.test(body));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
