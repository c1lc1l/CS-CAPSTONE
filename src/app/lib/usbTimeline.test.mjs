/**
 *   node --no-warnings src/app/lib/usbTimeline.test.mjs
 */

import assert from "node:assert/strict";
import { inLab, latestStudentUsb } from "./usbTimeline.ts";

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
const ago = (s) => NOW - s * 1000;
const labels = { "LAB08-PC05": "PC-05", "LAB08-PC06": "PC-06" };
const label = (h) => labels[h];
const scan = (s, host, threats = 0, lab = "08") => ({
  createdAt: ago(s),
  eventType: threats ? "usb_auto_scan_threat" : "usb_auto_scan_complete",
  actorUserId: "ana@pcu.edu.ph",
  workstationId: `${host}@${lab}`,
  detail: JSON.stringify({ roots: ["E:"], filesScanned: 12, threats: Array.from({ length: threats }, () => ({ kind: "eicar" })) }),
});
const proposed = (s, host, id = "req-1") => ({
  createdAt: ago(s), eventType: "action_proposed", actorUserId: "ana@pcu.edu.ph", workstationId: `${host}@08`,
  detail: JSON.stringify({ approvalId: id, actionType: "quarantine_usb", targetPc: label(host) }),
});
const executed = (s, host, ok = true) => ({
  createdAt: ago(s), eventType: ok ? "action_executed" : "action_hard_failed", actorUserId: "ana@pcu.edu.ph", workstationId: `${host}@08`,
  detail: JSON.stringify({ approvalId: "req-1", actionType: "quarantine_usb", message: ok ? "USB drive ejected: E:" : "Could not eject E:" }),
});

console.log("usbTimeline");

test("a threat found on a student PC, sent to IT, then ejected there", () => {
  const t = latestStudentUsb([scan(120, "LAB08-PC05", 1), proposed(115, "LAB08-PC05"), executed(30, "LAB08-PC05")], "08", label, NOW);
  assert.equal(t.pcLabel, "PC-05");
  assert.equal(t.threats, 1);
  assert.deepEqual(t.roots, ["E:"]);
  assert.equal(t.proposal.approvalId, "req-1");
  assert.deepEqual([t.outcome.ok, t.outcome.message], [true, "USB drive ejected: E:"]);
});

test("waiting for approval: proposed, no outcome yet", () => {
  const t = latestStudentUsb([scan(60, "LAB08-PC05", 1), proposed(55, "LAB08-PC05")], "08", label, NOW);
  assert.ok(t.proposal);
  assert.equal(t.outcome, null);
});

test("a clean drive outside an exam is only logged", () => {
  const t = latestStudentUsb([scan(60, "LAB08-PC06")], "08", label, NOW);
  assert.equal(t.threats, 0);
  assert.equal(t.proposal, null);
});

test("other labs, other PCs' actions and old events are ignored", () => {
  assert.equal(latestStudentUsb([scan(60, "LAB09-PC01", 1, "09")], "08", label, NOW), null);
  assert.equal(latestStudentUsb([scan(3 * 3600, "LAB08-PC05", 1)], "08", label, NOW), null);
  const t = latestStudentUsb([scan(60, "LAB08-PC05", 1), proposed(50, "LAB08-PC06"), executed(40, "LAB08-PC06")], "08", label, NOW);
  assert.equal(t.proposal, null, "PC-06's request is not PC-05's");
  assert.equal(t.outcome, null);
});

test("the newest scan wins and a failed eject is reported as failed", () => {
  const t = latestStudentUsb([scan(600, "LAB08-PC06", 1), scan(60, "LAB08-PC05", 1), proposed(55, "LAB08-PC05"), executed(20, "LAB08-PC05", false)], "08", label, NOW);
  assert.equal(t.pcLabel, "PC-05");
  assert.equal(t.outcome.ok, false);
});

test("an unknown host is shown by its hostname; lab matching is exact", () => {
  const t = latestStudentUsb([scan(60, "NEWPC")], "08", label, NOW);
  assert.equal(t.pcLabel, "NEWPC");
  assert.equal(inLab({ workstationId: "X@108" }, "08"), false);
  assert.equal(inLab({ workstationId: "X@08" }, "08"), true);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
