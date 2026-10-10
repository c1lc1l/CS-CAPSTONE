/**
 * Tests for station designation rules.
 *
 *   npm run build:electron && node electron/stationDesignation.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { validateDesignation, findLabelConflict, resolveProfile, stationProblems, normalizePcLabel } = require(
  "../dist-electron/electron/enforcement/stationDesignation.js",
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

const rec = (hostname, comlabId, label, assignedAt = 1000) => ({
  hostname,
  comlabId,
  workstationLabel: label,
  assignedBy: "admin@runa.edu.ph",
  assignedAt,
  lastSeenAt: 2000,
});

console.log("stationDesignation");

test("accepts a valid comlab and PC label and normalizes case/whitespace", () => {
  const r = validateDesignation({ comlabId: " 08 ", workstationLabel: " pc-05 " });
  assert.equal(r.ok, true);
  assert.deepEqual(r.profile, { comlabId: "08", workstationLabel: "PC-05" });
  assert.equal(normalizePcLabel("pc-12"), "PC-12");
});

test("rejects unknown comlabs", () => {
  for (const c of ["", "07", "13", "8", "abc", undefined, null]) {
    assert.equal(validateDesignation({ comlabId: c, workstationLabel: "PC-01" }).ok, false, String(c));
  }
});

test("rejects malformed PC labels", () => {
  for (const l of ["", "PC-1", "PC-00", "PC-100", "PC01", "Desk 4", "PC-0a", "PC-01; DROP", undefined]) {
    assert.equal(validateDesignation({ comlabId: "08", workstationLabel: l }).ok, false, String(l));
  }
  for (const l of ["PC-01", "PC-09", "PC-10", "PC-30", "PC-99"]) {
    assert.equal(validateDesignation({ comlabId: "08", workstationLabel: l }).ok, true, l);
  }
});

test("a label held by another machine in the same lab is a conflict", () => {
  const all = [rec("LAB-A", "08", "PC-05"), rec("LAB-B", "09", "PC-05")];
  const c = findLabelConflict(all, "LAB-C", { comlabId: "08", workstationLabel: "PC-05" });
  assert.equal(c?.hostname, "LAB-A");
});

test("the same label in another lab, or on the same machine, is not a conflict", () => {
  const all = [rec("LAB-A", "08", "PC-05")];
  assert.equal(findLabelConflict(all, "LAB-C", { comlabId: "09", workstationLabel: "PC-05" }), null);
  assert.equal(findLabelConflict(all, "lab-a", { comlabId: "08", workstationLabel: "PC-05" }), null, "hostname compare ignores case");
});

test("registered-but-unassigned machines do not hold a label", () => {
  const all = [rec("LAB-A", "08", "PC-01", 0)];
  assert.equal(findLabelConflict(all, "LAB-B", { comlabId: "08", workstationLabel: "PC-01" }), null);
});

test("a valid central assignment overrides the local profile and marks it managed", () => {
  const local = { comlabId: "08", workstationLabel: "PC-01" };
  const r = resolveProfile(local, rec("LAB-A", "10", "pc-07"));
  assert.deepEqual(r, { profile: { comlabId: "10", workstationLabel: "PC-07" }, managed: true });
});

test("no assignment, an unassigned record, or an invalid record keeps the local profile", () => {
  const local = { comlabId: "09", workstationLabel: "PC-02" };
  assert.deepEqual(resolveProfile(local, null), { profile: local, managed: false });
  assert.deepEqual(resolveProfile(local, rec("LAB-A", "10", "PC-07", 0)), { profile: local, managed: false });
  assert.deepEqual(resolveProfile(local, rec("LAB-A", "99", "garbage")), { profile: local, managed: false });
});

test("stationProblems lists unassigned machines and duplicate labels", () => {
  const all = [
    rec("A", "08", "PC-01"),
    rec("B", "08", "PC-01"),
    rec("C", "08", "PC-02"),
    rec("D", "09", "PC-01", 0),
  ];
  const p = stationProblems(all);
  assert.deepEqual(p.unassigned.map((r) => r.hostname), ["D"]);
  assert.equal(p.duplicates.length, 1);
  assert.deepEqual(p.duplicates[0].map((r) => r.hostname).sort(), ["A", "B"]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
