/**
 *   node --no-warnings src/app/agentic/sessionFeatures.test.mjs
 */

import assert from "node:assert/strict";
import { buildSessionRecord } from "./sessionFeatures.ts";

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

const T0 = 1_760_000_000_000;
const min = (n) => T0 + n * 60_000;
const row = (n, eventType, workstationId, extra = {}) => ({
  createdAt: min(n),
  eventType,
  actorUserId: "a@x.ph",
  workstationId,
  ...extra,
});

console.log("sessionFeatures");

test("distinct_workstations counts machines that wrote rows for the account", () => {
  const rec = buildSessionRecord(
    [
      row(0, "login", "PC-05@08"),
      row(5, "presence_heartbeat", "PC-05@08"),
      row(6, "login", "PC-17@08"),
      row(10, "presence_heartbeat", "PC-05@08"),
      row(11, "presence_heartbeat", "PC-17@08"),
    ],
    "a@x.ph",
    min(15),
  );
  assert.equal(rec.distinct_workstations, 2);
});

test("a single machine reports 1", () => {
  const rec = buildSessionRecord([row(0, "login", "PC-05@08"), row(5, "presence_heartbeat", "PC-05@08")], "a@x.ph", min(10));
  assert.equal(rec.distinct_workstations, 1);
});

test("legacy rows with no workstationId still report 1, not 0", () => {
  const rec = buildSessionRecord([row(0, "login", undefined), row(5, "presence_heartbeat", undefined)], "a@x.ph", min(10));
  assert.equal(rec.distinct_workstations, 1);
});

test("other users' rows do not count", () => {
  const rec = buildSessionRecord(
    [row(0, "login", "PC-05@08"), { ...row(2, "presence_heartbeat", "PC-09@08"), actorUserId: "b@x.ph" }],
    "a@x.ph",
    min(10),
  );
  assert.equal(rec.distinct_workstations, 1);
});

test("returns null when the user has no rows", () => {
  assert.equal(buildSessionRecord([row(0, "login", "PC-05@08")], "nobody@x.ph", min(10)), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
