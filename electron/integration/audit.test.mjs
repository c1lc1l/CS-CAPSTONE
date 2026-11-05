/**
 * B-4 through the real handler and real stored rows. Mocked integration (see README.md).
 *
 *   npm run build:electron && node --no-warnings electron/integration/audit.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function run(name) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-audit-"));
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(here, "audit.scenarios.cjs"), name, dir], { encoding: "utf8", timeout: 120_000 });
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  const line = (r.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
  if (!line) throw new Error(`no result from ${name}: ${(r.stderr || "").slice(0, 300)}`);
  const out = JSON.parse(line.slice(7));
  if (out.harnessError) throw new Error(out.harnessError);
  return out;
}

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

test("a pre-chain log is set aside untouched, and the new chain verifies", () => {
  const r = run("legacy-migration");
  assert.equal(r.keptAside, 3);
  assert.equal(r.legacyUntouched, true, "nothing is rewritten or destroyed");
  assert.equal(r.version, 2);
  assert.equal(r.firstNewEvent, "audit_chain_restarted");
  assert.equal(r.liveHasOldRows, false);
  assert.equal(r.report.ok, true, r.report.reason ?? "");
});

test("a normal log written by the real logEvent path verifies", () => {
  const r = run("second-start-keeps-chain");
  assert.ok(r.rows >= 3);
  assert.equal(r.report.ok, true, r.report.reason ?? "");
});

test("tampering with stored rows is reported by the real handler", () => {
  const r = run("tamper");
  assert.equal(r.clean, true);
  for (const k of ["edited", "hashStripped", "editedAndStripped", "interiorDeletedAndStripped", "oldestDeleted", "reordered"]) {
    assert.equal(r[k].ok, false, k);
    assert.ok(r[k].reason, k);
  }
  assert.match(r.oldestDeleted.reason, /oldest rows are missing/);
});

test("the real 500-row retention window does not raise a false alarm", () => {
  const r = run("retention");
  assert.equal(r.rows, 500);
  assert.equal(r.beginsAtGenesis, false, "the oldest rows really were trimmed");
  assert.equal(r.report.ok, true, r.report.reason ?? "");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
