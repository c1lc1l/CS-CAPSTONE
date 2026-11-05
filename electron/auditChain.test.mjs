/**
 * Tests for the audit hash chain.
 *
 * Runs against the COMPILED module (dist-electron/electron/auditChain.js) so
 * these exercise the same code the app loads, not a reimplementation.
 *
 *   npm run build:electron && node electron/auditChain.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { sealRow, verifyAuditChain, GENESIS_HASH } = require("../dist-electron/electron/auditChain.js");

let passed = 0;
let failed = 0;

const pending = [];
function test(name, fn) {
  const report = (err) => {
    if (!err) {
      console.log(`  PASS  ${name}`);
      passed += 1;
    } else {
      console.log(`  FAIL  ${name}`);
      console.log(`        ${err.message}`);
      failed += 1;
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === "function") pending.push(out.then(() => report(null), report));
    else report(null);
  } catch (err) {
    report(err);
  }
}

function makeRow(id, overrides = {}) {
  return {
    id,
    createdAt: 1_700_000_000_000 + id * 1000,
    eventType: "login",
    actorUserId: `student${id}@runa.edu.ph`,
    actorRole: "student",
    detail: `event ${id}`,
    riskTier: "low",
    ...overrides,
  };
}

function buildChain(n) {
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push(sealRow(makeRow(i), rows[rows.length - 1]));
  }
  return rows;
}

console.log("audit chain");

test("an untampered chain verifies", () => {
  const report = verifyAuditChain(buildChain(20));
  assert.equal(report.ok, true, report.reason ?? "");
  assert.equal(report.rowsChecked, 20);
});

test("first row anchors to genesis", () => {
  const rows = buildChain(3);
  assert.equal(rows[0].prevHash, GENESIS_HASH);
});

test("each row links to its predecessor", () => {
  const rows = buildChain(5);
  for (let i = 1; i < rows.length; i++) {
    assert.equal(rows[i].prevHash, rows[i - 1].rowHash);
  }
});

test("MODIFIED row content is detected", () => {
  const rows = buildChain(10);
  rows[4].detail = "quietly rewritten";
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
  assert.equal(report.brokenRowId, 5);
  assert.match(report.reason, /modified after it was written/);
});

test("changing the actor on a row is detected", () => {
  const rows = buildChain(8);
  rows[2].actorUserId = "someone.else@runa.edu.ph";
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
  assert.equal(report.brokenRowId, 3);
});

test("DELETED row is detected", () => {
  const rows = buildChain(10);
  rows.splice(5, 1); // remove row id 6
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
  assert.match(report.reason, /altered, removed, or reordered/);
});

test("REORDERED rows are detected", () => {
  const rows = buildChain(10);
  [rows[3], rows[7]] = [rows[7], rows[3]];
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
});

test("re-sealing a tampered row still breaks the chain (cannot be patched locally)", () => {
  const rows = buildChain(10);
  rows[4].detail = "rewritten";
  // Attacker recomputes just that row's hash to hide the edit.
  sealRow(rows[4], rows[3]);
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false, "row 6 should no longer link to the new hash of row 5");
  assert.equal(report.brokenRowId, 6);
});

test("truncated window still verifies (retention cap does not false-positive)", () => {
  const rows = buildChain(50).slice(-20); // simulate AUDIT_LIMIT trimming
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, true, report.reason ?? "");
  assert.equal(report.rowsChecked, 20);
});

// Release blocker B-4: a row without a valid hash used to re-anchor the chain instead of failing it.
test("MISSING rowHash is detected", () => {
  const rows = buildChain(10);
  delete rows[4].rowHash;
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
  assert.equal(report.brokenRowId, 5);
  assert.match(report.reason, /no valid hash/);
});

test("a MODIFIED row with its hash removed is detected", () => {
  const rows = buildChain(10);
  rows[4].detail = "quietly rewritten";
  delete rows[4].rowHash;
  assert.equal(verifyAuditChain(rows).ok, false);
});

test("a modified row with both hash fields removed is detected", () => {
  const rows = buildChain(10);
  rows[4].detail = "quietly rewritten";
  delete rows[4].rowHash;
  delete rows[4].prevHash;
  assert.equal(verifyAuditChain(rows).ok, false);
});

test("a DELETED interior row hidden by stripping the next row's hash is detected", () => {
  const rows = buildChain(10);
  rows.splice(5, 1);
  delete rows[5].rowHash;
  assert.equal(verifyAuditChain(rows).ok, false);
});

test("the first row cannot be stripped either", () => {
  const rows = buildChain(5);
  rows[0].detail = "rewritten";
  delete rows[0].rowHash;
  delete rows[0].prevHash;
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, false);
  assert.equal(report.brokenAtIndex, 0);
});

test("MALFORMED chain metadata is detected", () => {
  for (const bad of [
    (r) => { r.rowHash = "abc"; },
    (r) => { r.rowHash = r.rowHash.toUpperCase(); },
    (r) => { r.rowHash = 12345; },
    (r) => { r.rowHash = ""; },
    (r) => { r.prevHash = "not-a-hash"; },
    (r) => { r.prevHash = null; },
    (r) => { delete r.prevHash; },
  ]) {
    const rows = buildChain(6);
    bad(rows[3]);
    const report = verifyAuditChain(rows);
    assert.equal(report.ok, false, bad.toString());
    assert.equal(report.brokenAtIndex, 3, bad.toString());
  }
});

test("a row that is not a record at all is detected", () => {
  for (const junk of [null, "row", 7]) {
    const rows = buildChain(4);
    rows[2] = junk;
    const report = verifyAuditChain(rows);
    assert.equal(report.ok, false);
    assert.equal(report.brokenRowId, null);
  }
});

test("LEGACY rows are not part of a protected chain: an unsealed row fails, with a plain reason", () => {
  // Pre-chain logs are moved to auditLogLegacy at upgrade (see the migration case in
  // electron/integration/audit.test.mjs), so such a row in the live log is never legitimate.
  const report = verifyAuditChain([makeRow(1), makeRow(2)]);
  assert.equal(report.ok, false);
  assert.match(report.reason, /no valid hash/);
});

test("RETENTION: a full retained window that does not begin at genesis verifies", () => {
  const rows = buildChain(60).slice(-50);
  assert.equal(verifyAuditChain(rows, { retentionLimit: 50 }).ok, true);
});

test("RETENTION: a log still under the limit that begins at genesis verifies", () => {
  assert.equal(verifyAuditChain(buildChain(30), { retentionLimit: 50 }).ok, true);
});

test("RETENTION: oldest rows removed from a log too short for retention to have done it are detected", () => {
  const report = verifyAuditChain(buildChain(30).slice(5), { retentionLimit: 50 });
  assert.equal(report.ok, false);
  assert.match(report.reason, /oldest rows are missing/);
});

test("RETENTION: one row removed from a full window is detected", () => {
  const rows = buildChain(60).slice(-50).slice(1);
  assert.equal(verifyAuditChain(rows, { retentionLimit: 50 }).ok, false);
});

// Stated so nobody reads more into a pass than it means. A change that fixes these needs a key or an
// external anchor; see docs/demo-preflight/RUNA_RELEASE_GATE_REPORT.md.
test("KNOWN LIMIT: a complete rewrite with recomputed hashes still verifies", () => {
  const rows = buildChain(10);
  rows[4].detail = "rewritten";
  for (let i = 4; i < rows.length; i++) sealRow(rows[i], rows[i - 1]);
  assert.equal(verifyAuditChain(rows, { retentionLimit: 50 }).ok, true);
});

test("KNOWN LIMIT: rows cut from the end of an unanchored log still verify", () => {
  assert.equal(verifyAuditChain(buildChain(10).slice(0, 7), { retentionLimit: 50 }).ok, true);
});

test("empty log verifies", () => {
  assert.equal(verifyAuditChain([]).ok, true);
});

test("rows without workstationId hash exactly as they did before the field existed", async () => {
  const { createHash } = await import("node:crypto");
  const base = makeRow(1);
  const row = sealRow({ ...base }, undefined);
  // The pre-workstationId serialization, written out independently of auditChain.ts.
  const legacy = createHash("sha256")
    .update(
      JSON.stringify([
        base.id,
        base.createdAt,
        base.eventType,
        "",
        "",
        base.actorUserId,
        base.actorRole,
        base.detail,
        "",
        "",
        base.riskTier,
        "",
        GENESIS_HASH,
      ]),
    )
    .digest("hex");
  assert.equal(row.rowHash, legacy, "legacy rows must keep verifying");
  const withField = sealRow({ ...base, workstationId: "LAB-PC-05@08" }, undefined);
  assert.notEqual(withField.rowHash, legacy, "workstationId must be covered by the hash");
});

test("changing a row's workstationId breaks the chain", () => {
  const rows = buildChain(5).map((r, i) => (i === 2 ? { ...r, workstationId: "LAB-PC-05@08" } : r));
  const sealed = [];
  for (const r of rows) sealed.push(sealRow({ ...r, workstationId: r.workstationId }, sealed[sealed.length - 1]));
  assert.equal(verifyAuditChain(sealed).ok, true);
  sealed[2] = { ...sealed[2], workstationId: "OTHER-PC@08" };
  const report = verifyAuditChain(sealed);
  assert.equal(report.ok, false);
  assert.equal(report.brokenAtIndex, 2);
});

await Promise.all(pending);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
