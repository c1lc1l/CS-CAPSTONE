/**
 *   node --no-warnings electron/auditUpload.test.mjs
 */

import assert from "node:assert/strict";
import { enqueue, isPermanentRefusal, PENDING_LIMIT, TOKEN_MARGIN_MS, uploadPlan } from "./auditUpload.ts";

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

const NOW = 1_760_000_000_000;
console.log("auditUpload");

test("a row written with nobody signed in goes up as the machine's own row", () => {
  assert.deepEqual(uploadPlan({ id: 1, token: null, exp: 0 }, NOW), { op: "insert", token: null });
});

test("a row whose session is still valid goes up with that session's token, not whoever is signed in now", () => {
  assert.deepEqual(uploadPlan({ id: 1, token: "A", exp: NOW + 3_600_000 }, NOW), { op: "insert", token: "A" });
});

test("a row whose session ended (or is about to) goes up as a late insert carrying its own token", () => {
  assert.deepEqual(uploadPlan({ id: 1, token: "A", exp: NOW - 1 }, NOW), { op: "insert_late", token: "A" });
  assert.deepEqual(uploadPlan({ id: 1, token: "A", exp: NOW + TOKEN_MARGIN_MS - 1 }, NOW), { op: "insert_late", token: "A" });
});

test("only refusals of the row itself are permanent; network and server errors are retried", () => {
  for (const m of ["forbidden", "invalid_request", "unsupported_op", " forbidden "]) assert.equal(isPermanentRefusal(m), true, m);
  for (const m of ["fetch failed", "HTTP 502", "The operation was aborted", "server_not_configured", "session_expired", ""]) {
    assert.equal(isPermanentRefusal(m), false, m);
  }
});

test("the queue keeps one entry per row and drops the oldest past the limit", () => {
  let q = [];
  q = enqueue(q, { id: 1, token: null, exp: 0 });
  q = enqueue(q, { id: 1, token: "A", exp: 5 });
  assert.deepEqual(q, [{ id: 1, token: "A", exp: 5 }]);
  q = [];
  for (let i = 0; i < 6; i++) q = enqueue(q, { id: i, token: null, exp: 0 }, 4);
  assert.deepEqual(q.map((e) => e.id), [2, 3, 4, 5]);
  assert.ok(PENDING_LIMIT >= 1000);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
