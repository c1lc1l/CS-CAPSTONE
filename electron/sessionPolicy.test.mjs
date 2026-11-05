/**
 *   npm run build:electron && node electron/sessionPolicy.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isExpired, shouldEndSession, END_BEFORE_EXPIRY_MS, idleDecision, idleLimitFor, gateState, failOpenStarted, STUDENT_IDLE_LIMIT_SEC, STAFF_IDLE_LIMIT_SEC, IDLE_WARNING_SEC, GATE_FAIL_OPEN_MS } = require(
  "../dist-electron/electron/auth/sessionPolicy.js",
);
import { readFileSync } from "node:fs";
const { parseMachineGuid } = require("../dist-electron/electron/enforcement/machineId.js");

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

console.log("sessionPolicy");

test("a session is expired at and after its expiry, never before; no session is never expired", () => {
  assert.equal(isExpired({ expiresAt: 1000 }, 999), false);
  assert.equal(isExpired({ expiresAt: 1000 }, 1000), true);
  assert.equal(isExpired({ expiresAt: 1000 }, 5000), true);
  assert.equal(isExpired(null, 5000), false);
  assert.equal(isExpired(undefined, 5000), false);
  // The watchdog ends a session a minute before the token dies, so the check-out still has a valid token.
  assert.equal(END_BEFORE_EXPIRY_MS, 60_000);
  assert.equal(shouldEndSession({ expiresAt: 100_000 }, 100_000 - 60_001), false);
  assert.equal(shouldEndSession({ expiresAt: 100_000 }, 100_000 - 60_000), true);
  assert.equal(shouldEndSession(null, 100_000), false);
});

test("a student is warned, then signed out, as they sit idle", () => {
  const limit = STUDENT_IDLE_LIMIT_SEC;
  const d = (idleSec) => idleDecision({ role: "student", idleSec, examActive: false });
  assert.equal(d(0), "ok");
  assert.equal(d(limit - IDLE_WARNING_SEC - 1), "ok");
  assert.equal(d(limit - IDLE_WARNING_SEC), "warn");
  assert.equal(d(limit - 1), "warn");
  assert.equal(d(limit), "logout");
  assert.equal(d(limit * 3), "logout");
});

test("staff on an unassigned PC (office, instructor desk) are not signed out for being idle", () => {
  for (const role of ["admin", "professor"]) {
    assert.equal(idleDecision({ role, idleSec: 99_999, examActive: false }), "ok", role);
    assert.equal(idleDecision({ role, idleSec: 99_999, examActive: false, managedPc: false }), "ok", role);
  }
});

test("staff left idle on an assigned lab PC are signed out after an hour, so the next student cannot inherit them", () => {
  assert.equal(STAFF_IDLE_LIMIT_SEC, 3600);
  for (const role of ["admin", "professor"]) {
    const d = (idleSec) => idleDecision({ role, idleSec, examActive: false, managedPc: true });
    assert.equal(d(STUDENT_IDLE_LIMIT_SEC), "ok", `${role}: the student limit does not apply`);
    assert.equal(d(STAFF_IDLE_LIMIT_SEC - IDLE_WARNING_SEC), "warn", role);
    assert.equal(d(STAFF_IDLE_LIMIT_SEC), "logout", role);
    assert.equal(idleLimitFor(role), STAFF_IDLE_LIMIT_SEC);
  }
  assert.equal(idleLimitFor("student"), STUDENT_IDLE_LIMIT_SEC);
  // Students are timed out on any PC.
  assert.equal(idleDecision({ role: "student", idleSec: STUDENT_IDLE_LIMIT_SEC, examActive: false, managedPc: false }), "logout");
});

test("no idle sign-out while an exam is running on this PC", () => {
  assert.equal(idleDecision({ role: "student", idleSec: 99_999, examActive: true }), "ok");
});

test("custom limits are honoured", () => {
  assert.equal(idleDecision({ role: "student", idleSec: 60, examActive: false, limitSec: 60, warnSec: 10 }), "logout");
  assert.equal(idleDecision({ role: "student", idleSec: 50, examActive: false, limitSec: 60, warnSec: 10 }), "warn");
  assert.equal(idleDecision({ role: "student", idleSec: 49, examActive: false, limitSec: 60, warnSec: 10 }), "ok");
});

test("the sign-in gate is up only when enabled, nobody is signed in, and the cloud is reachable", () => {
  const g = (o) => gateState({ lockUntilSignIn: true, signedIn: false, cloudUnreachableMs: 0, ...o });
  assert.equal(g({}), "locked");
  assert.equal(g({ lockUntilSignIn: false }), "open");
  assert.equal(g({ signedIn: true }), "open");
});

test("the gate opens by itself if the cloud has been unreachable too long, so a class is never stranded", () => {
  const g = (ms) => gateState({ lockUntilSignIn: true, signedIn: false, cloudUnreachableMs: ms });
  assert.equal(g(GATE_FAIL_OPEN_MS - 1), "locked");
  assert.equal(g(GATE_FAIL_OPEN_MS), "fail_open");
  assert.equal(g(GATE_FAIL_OPEN_MS * 10), "fail_open");
});

// Regression (pilot audit, issue A): the usual path locked -> fail_open was never audited.
test("a fail-open is logged once on entry, from locked or open, never while it lasts", () => {
  assert.equal(failOpenStarted("locked", "fail_open"), true, "the usual path: locked, then 3 min offline");
  assert.equal(failOpenStarted("open", "fail_open"), true, "signed out while already offline");
  assert.equal(failOpenStarted("fail_open", "fail_open"), false, "no repeat every 5 s tick");
  assert.equal(failOpenStarted("fail_open", "locked"), false);
  assert.equal(failOpenStarted("locked", "open"), false);
});

const mainSrc = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
const applyGateSrc = mainSrc.slice(mainSrc.indexOf("function applyGate(): void"), mainSrc.indexOf("let lastGateState"));

test("applyGate audits the fail-open before the unchanged-lock early return", () => {
  const logAt = applyGateSrc.indexOf("failOpenStarted(lastGateState, state)");
  const earlyReturnAt = applyGateSrc.indexOf("if (locked === gateLocked)");
  assert.ok(logAt >= 0 && earlyReturnAt > logAt, "the log must not live inside the unchanged-state branch only");
});

test("a minimised or hidden locked gate is shown again by the 5 s tick", () => {
  const unchanged = applyGateSrc.slice(applyGateSrc.indexOf("if (locked === gateLocked)"), applyGateSrc.indexOf("gateLocked = locked;"));
  assert.match(unchanged, /isMinimized\(\)/);
  assert.match(unchanged, /win\.restore\(\)/);
});

test("the title-bar minimise and close cannot hide a locked gate", () => {
  const minimize = mainSrc.slice(mainSrc.indexOf('ipcMain.handle("window:minimize"'), mainSrc.indexOf('ipcMain.handle("window:maximize"'));
  assert.match(minimize, /if \(!gateLocked\)/);
  const close = mainSrc.slice(mainSrc.indexOf('win.on("close"'), mainSrc.indexOf('win.on("session-end"'));
  assert.match(close, /if \(!gateLocked && !win\.isDestroyed\(\)\) win\.minimize\(\)/);
});

test("MachineGuid is read from reg output and lower-cased; garbage gives empty", () => {
  const out = "\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\n    MachineGuid    REG_SZ    4F8A1C2E-9B3D-4E6F-A7C1-0D2B5E8F9A31\n";
  assert.equal(parseMachineGuid(out), "4f8a1c2e-9b3d-4e6f-a7c1-0d2b5e8f9a31");
  assert.equal(parseMachineGuid("ERROR: access denied"), "");
  assert.equal(parseMachineGuid(""), "");
  assert.equal(parseMachineGuid("MachineGuid    REG_SZ    zz"), "");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
