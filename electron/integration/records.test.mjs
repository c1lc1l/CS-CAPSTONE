/**
 * B-3: record listings on a shared PC. Mocked integration: real compiled IPC handlers, fake cloud that
 * refuses what the Lambdas refuse (see README.md).
 *
 *   npm run build:electron && node --no-warnings electron/integration/records.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(path.join(os.tmpdir(), "runa-records-"));
const proc = spawnSync(process.execPath, ["--no-warnings", path.join(here, "records.scenarios.cjs"), dir], { encoding: "utf8", timeout: 90_000 });
rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
const line = (proc.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
if (!line) {
  console.log(`  FAIL  scenario produced no result: ${(proc.stderr || "").slice(0, 400)}`);
  process.exit(1);
}
const r = JSON.parse(line.slice(7));
if (r.harnessError) {
  console.log(`  FAIL  ${r.harnessError}`);
  process.exit(1);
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

const SIGN_IN = "Sign in to view these records.";
const NOT_PERMITTED = "You do not have permission to view these records.";
const allRefused = (sweep, message) => {
  for (const [channel, v] of Object.entries(sweep)) {
    assert.equal(v.error, message, channel);
    assert.equal(v.mentionsAlice, false, channel);
    assert.equal(v.items, null, channel);
  }
};

test("1 and 7. with no session, right after logout, every listing is refused with a safe message", () => {
  assert.equal(r.afterLogoutStoreStillHoldsAlice, true, "the records are still on the PC, so this proves the guard");
  allRefused(r.noSession, SIGN_IN);
});

test("2. an expired or malformed session is refused the same way", () => {
  allRefused(r.expired, SIGN_IN);
  allRefused(r.invalidRole, SIGN_IN);
});

test("3. a student keeps their own audit rows and requests", () => {
  assert.ok(r.aliceOwn["audit:list"].items > 0);
  assert.equal(r.aliceOwn["audit:list"].mentionsBob, false);
  assert.equal(r.aliceOwn["agent:list-all"].items, 1);
  assert.equal(r.aliceOwn["agent:list-pending"].items, 1);
});

test("3. a student has no attendance listing, USB log or integrity check", () => {
  for (const c of ["attendance:list", "security:list-quarantined-usb", "audit:verify-integrity"]) {
    assert.equal(r.otherStudent[c].error, NOT_PERMITTED, c);
    assert.equal(r.otherStudent[c].mentionsAlice, false, c);
  }
});

test("9. records another user left on this PC are not shown to the next student", () => {
  assert.equal(r.otherStudent["audit:list"].mentionsAlice, false);
  assert.ok(r.otherStudent["audit:list"].items > 0, "their own rows are still there");
  assert.equal(r.otherStudent["agent:list-all"].mentionsAlice, false);
  assert.equal(r.otherStudent["agent:list-all"].items, 0);
  assert.equal(r.otherStudent["agent:list-pending"].items, 0);
  assert.equal(r.otherStudent["agent:list-history"].items, 0);
});

test("8. spoofed viewer or role arguments change nothing", () => {
  assert.equal(r.spoofed.auditList.mentionsAlice, false);
  assert.equal(r.spoofed.attendanceList.error, NOT_PERMITTED);
  assert.equal(r.spoofed.attendanceList.mentionsAlice, false);
  assert.equal(r.spoofed.agentList.mentionsAlice, false);
  assert.equal(r.spoofed.agentList.items, 0);
});

test("4. a professor can read their own class", () => {
  assert.equal(r.professor.ownClass.error, null);
  assert.equal(r.professor.ownClass.items, 1, "the cloud confirmed ownership, so this PC's row for that class is included");
});

test("6. a professor cannot read another class or a whole lab, even from the PC's cache", () => {
  assert.equal(r.professor.otherClass.error, NOT_PERMITTED);
  assert.equal(r.professor.otherClass.mentionsAlice, false);
  assert.equal(r.professor.noClass.error, NOT_PERMITTED);
  assert.equal(r.professor.noClass.mentionsAlice, false);
});

test("attendance is written only for the signed-in student, and tokens never reach the page", () => {
  assert.equal(r.attendance.refusedWithoutSession, false);
  assert.equal(r.attendance.nothingStored, true);
  assert.equal(r.attendance.storedForTheSession, true);
  assert.equal(r.attendance.keptItsToken, true, "an offline row keeps the session that can replay it");
  assert.equal(r.attendance.refusedCheckInKept, true, "a check-in refused with ok:false stays queued (R-20)");
  assert.equal(r.attendance.replayTried, true);
  assert.equal(r.attendance.refusedReplayKept, true, "a replay refused with ok:false stays queued (R-20)");
  assert.equal(r.attendance.pageSeesNoToken, true);
  assert.equal(r.attendance.listingHidesTokens, true);
});

test("6. with the cloud unreachable a professor gets an error, not the PC's cache", () => {
  assert.equal(r.professor.offline.error, "Could not load attendance from the server.");
  assert.equal(r.professor.offline.mentionsAlice, false);
});

test("4. a professor gets no raw audit rows, other people's requests, USB log or integrity check", () => {
  assert.equal(r.professor.auditList.items, 0);
  assert.equal(r.professor.queue.items, 0);
  assert.equal(r.professor.usb.error, NOT_PERMITTED);
  assert.equal(r.professor.verify.error, NOT_PERMITTED);
});

test("5. an administrator keeps every view", () => {
  for (const [channel, v] of Object.entries(r.admin)) assert.equal(v.error, null, channel);
  assert.equal(r.admin["audit:list"].mentionsAlice, true);
  assert.equal(r.admin["attendance:list"].mentionsAlice, true);
  assert.equal(r.admin["agent:list-all"].mentionsAlice, true);
  assert.equal(r.admin["agent:list-pending"].items, 1);
});

test("5. an administrator keeps the local fallback when the cloud is unreachable", () => {
  assert.equal(r.adminOffline.attendance.mentionsAlice, true);
  assert.equal(r.adminOffline.audit.mentionsAlice, true);
  assert.equal(r.adminOffline.queue.error, null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
