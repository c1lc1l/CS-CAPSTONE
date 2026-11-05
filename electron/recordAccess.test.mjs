/**
 * Who may read locally held records (release blocker B-3). The handlers themselves are exercised in
 * electron/integration/records.test.mjs.
 *
 *   npm run build:electron && node --no-warnings electron/recordAccess.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { recordViewer, visibleAuditRows, visibleCachedClasses, visibleQueueRows, mayMergeLocalAttendance } = require("../dist-electron/electron/recordAccess.js");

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

const NOW = 1_762_380_000_000;
const session = (over = {}) => ({ userId: "a@pcu.edu.ph", role: "student", expiresAt: NOW + 60_000, ...over });

test("a current session gives a viewer with only its identity and role", () => {
  assert.deepEqual(recordViewer(session({ token: "x", displayName: "A" }), NOW), { userId: "a@pcu.edu.ph", role: "student" });
});

test("no session, or a malformed one, gives no viewer", () => {
  for (const s of [null, undefined, {}, "admin", 7, session({ userId: "" }), session({ userId: "  " }), session({ userId: 5 }), session({ role: "root" }), session({ role: undefined }), session({ expiresAt: undefined }), session({ expiresAt: "soon" })]) {
    assert.equal(recordViewer(s, NOW), null, JSON.stringify(s));
  }
});

test("an expired session gives no viewer, from the exact moment it expires", () => {
  assert.equal(recordViewer(session({ expiresAt: NOW }), NOW), null);
  assert.equal(recordViewer(session({ expiresAt: NOW - 1 }), NOW), null);
  assert.ok(recordViewer(session({ expiresAt: NOW + 1 }), NOW));
});

const audit = [{ actorUserId: "A@pcu.edu.ph", id: 1 }, { actorUserId: "b@pcu.edu.ph", id: 2 }, { id: 3 }];
const student = { userId: "a@pcu.edu.ph", role: "student" };
const professor = { userId: "p@pcu.edu.ph", role: "professor" };
const admin = { userId: "it@pcu.edu.ph", role: "admin" };

test("audit rows: administrators all, students their own in any letter case, faculty none", () => {
  assert.equal(visibleAuditRows(admin, audit).length, 3);
  assert.deepEqual(visibleAuditRows(student, audit).map((r) => r.id), [1]);
  assert.deepEqual(visibleAuditRows(professor, audit), []);
});

const queue = [{ requesterId: "a@pcu.edu.ph", id: 1 }, { requesterId: "P@pcu.edu.ph", id: 2 }, { requesterId: "b@pcu.edu.ph", id: 3 }, { id: 4 }];

test("approval requests: administrators all, everyone else only their own", () => {
  assert.equal(visibleQueueRows(admin, queue).length, 4);
  assert.deepEqual(visibleQueueRows(student, queue).map((r) => r.id), [1]);
  assert.deepEqual(visibleQueueRows(professor, queue).map((r) => r.id), [2]);
});

test("local attendance: administrators always, a professor only once the cloud proved ownership, students never", () => {
  assert.equal(mayMergeLocalAttendance(admin, false), true);
  assert.equal(mayMergeLocalAttendance(admin, true), true);
  assert.equal(mayMergeLocalAttendance(professor, false), false);
  assert.equal(mayMergeLocalAttendance(professor, true), true);
  assert.equal(mayMergeLocalAttendance(student, true), false);
});

test("an administrator's cached class listing is not shown to anyone else offline", () => {
  const rows = [{ id: 1, comlabId: "08", professorEmail: "a@x.ph" }, { id: 2, comlabId: "09", professorEmail: "b@x.ph" }];
  const ids = (who) => visibleCachedClasses(who, rows, "08").map((r) => r.id);
  assert.deepEqual(ids({ userId: "s@x.ph", role: "student" }), [1]);
  assert.deepEqual(ids({ userId: "B@X.PH", role: "professor" }), [2]);
  assert.deepEqual(ids({ userId: "stranger@x.ph", role: "professor" }), []);
  assert.deepEqual(ids({ userId: "it@x.ph", role: "admin" }), [1, 2]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
