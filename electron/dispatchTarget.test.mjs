/**
 *   npm run build:electron && node electron/dispatchTarget.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { dispatchTargetFor, isTargetMine, describeDispatchTarget, CONTAINMENT_ACTIONS } = require(
  "../dist-electron/electron/enforcement/dispatchTarget.js",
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

const req = (type, payload = {}, over = {}) => ({
  requesterId: "admin@runa.edu.ph",
  requesterRole: "admin",
  action: { type, payload },
  ...over,
});

console.log("dispatchTarget");

test("a lock aimed at one PC routes to that station, not the whole lab", () => {
  const t = dispatchTargetFor(req("lock_cluster", { labId: "08", targetPc: "PC-05", targetHostname: "LAB08-PC05" }));
  assert.deepEqual(t, { kind: "station", hostname: "LAB08-PC05", label: "PC-05" });
});

test("a named student wins over a named PC, which wins over the lab", () => {
  assert.deepEqual(
    dispatchTargetFor(req("force_logout", { targetUserId: "a@x.ph", targetHostname: "H", labId: "09" })),
    { kind: "user", userId: "a@x.ph" },
  );
  assert.equal(dispatchTargetFor(req("lock_cluster", { targetHostname: "H", labId: "09" })).kind, "station");
  assert.deepEqual(dispatchTargetFor(req("lock_cluster", { labId: "09" })), { kind: "lab", comlabId: "09" });
});

test("an unaddressed containment action falls back to lab 08, as before", () => {
  assert.deepEqual(dispatchTargetFor(req("wipe_terminal")), { kind: "lab", comlabId: "08" });
});

test("blank targets are ignored rather than treated as addresses", () => {
  assert.deepEqual(dispatchTargetFor(req("lock_cluster", { targetHostname: "   ", targetUserId: "", labId: "10" })), { kind: "lab", comlabId: "10" });
});

test("a missing PC label falls back to the hostname for display", () => {
  const t = dispatchTargetFor(req("lock_cluster", { targetHostname: "LAB-X" }));
  assert.equal(t.label, "LAB-X");
});

test("actions that are not containment run where approved, except a student's own vault request", () => {
  assert.equal(dispatchTargetFor(req("quarantine_usb")), null);
  assert.equal(dispatchTargetFor(req("enforce_blocklist")), null);
  assert.deepEqual(
    dispatchTargetFor(req("runa_write_file", {}, { requesterId: "s@x.ph", requesterRole: "student" })),
    { kind: "user", userId: "s@x.ph" },
  );
  assert.equal(dispatchTargetFor(req("runa_write_file", {}, { requesterRole: "admin" })), null);
});

test("only the addressed machine claims a station-targeted action", () => {
  const t = { kind: "station", hostname: "LAB08-PC05", label: "PC-05" };
  const me = (hostname) => ({ userId: "s@x.ph", hostname, comlabId: "08" });
  assert.equal(isTargetMine(t, me("lab08-pc05")), true, "hostname compare ignores case");
  assert.equal(isTargetMine(t, me("LAB08-PC06")), false);
});

test("user and lab targets are matched as before", () => {
  const me = { userId: "S@x.ph", hostname: "H", comlabId: "08" };
  assert.equal(isTargetMine({ kind: "user", userId: "s@X.ph" }, me), true);
  assert.equal(isTargetMine({ kind: "user", userId: "other@x.ph" }, me), false);
  assert.equal(isTargetMine({ kind: "lab", comlabId: "08" }, me), true);
  assert.equal(isTargetMine({ kind: "lab", comlabId: "09" }, me), false);
});

test("descriptions name the PC and the machine", () => {
  assert.equal(describeDispatchTarget({ kind: "station", hostname: "H1", label: "PC-05" }), "PC-05 (H1)");
  assert.match(describeDispatchTarget({ kind: "lab", comlabId: "08" }), /COMLAB 08/);
  assert.ok(CONTAINMENT_ACTIONS.has("lock_cluster") && !CONTAINMENT_ACTIONS.has("quarantine_usb"));
});

test("a USB quarantine raised by a student PC is sent back to that PC; an unaddressed one stays put", () => {
  const fromStudentPc = {
    requesterId: "ana@pcu.edu.ph",
    requesterRole: "student",
    action: { type: "quarantine_usb", payload: { targetHostname: "LAB08-PC05", targetPc: "PC-05", driveRoots: ["E:\\"] } },
  };
  assert.deepEqual(dispatchTargetFor(fromStudentPc), { kind: "station", hostname: "LAB08-PC05", label: "PC-05" });
  const adminsOwnPort = { requesterId: "admin@pcu.edu.ph", requesterRole: "admin", action: { type: "quarantine_usb", payload: { device: "Kingston" } } };
  assert.equal(dispatchTargetFor(adminsOwnPort), null, "never falls back to the whole lab");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
