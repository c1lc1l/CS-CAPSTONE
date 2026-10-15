/**
 * Guards for three failures found on the real exe:
 *  - the audit chain was broken because viewing the audit log saved the merged cloud copy over it;
 *  - a session survived quitting Runa or restarting the PC, so the next person landed in it;
 *  - a stopped sidecar (USB scans, blocked sites, models, assistant) was never restarted.
 *
 *   npm run build:electron && node --no-warnings electron/integrity.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { sealRow, verifyAuditChain } = require("../dist-electron/electron/auditChain.js");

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

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const handler = (channel) => {
  const start = main.indexOf(`ipcMain.handle("${channel}"`);
  assert.ok(start > 0, channel);
  return main.slice(start, main.indexOf("\n  });", start));
};
const fn = (name) => {
  const start = main.indexOf(`function ${name}(`);
  assert.ok(start > 0, name);
  return main.slice(start, main.indexOf("\n}\n", start));
};

console.log("integrity");

test("reading the audit log never saves the merged cloud copy over this PC's chain", () => {
  assert.ok(!/setAuditRows\(/.test(handler("audit:list")), "audit:list writes the local log");
});

test("a chain built the way logEvent builds it verifies, and survives being displayed merged", () => {
  const rows = [];
  for (let i = 1; i <= 50; i++) {
    const row = { id: i, createdAt: 1_760_000_000_000 + i, eventType: "x", actorUserId: "a", actorRole: "student", detail: "{}" };
    sealRow(row, rows[rows.length - 1]);
    rows.push(row);
  }
  const display = [...rows].reverse().map(({ prevHash, rowHash, ...r }) => r); // what the UI gets: newest first, no hashes
  assert.equal(display.length, 50);
  const report = verifyAuditChain(rows);
  assert.equal(report.ok, true);
  assert.equal(report.rowsChecked, 50);
  // Tampering is caught.
  const tampered = rows.map((r) => ({ ...r }));
  tampered[10].detail = '{"edited":true}';
  assert.equal(verifyAuditChain(tampered).ok, false);
});

test("a log broken by the old bug is set aside once and a fresh chain starts", () => {
  const body = fn("upgradeAuditChain");
  assert.match(body, /auditLogLegacy/);
  assert.match(body, /setAuditRows\(\[\]\)/);
  assert.match(body, /audit_chain_restarted/);
  const ready = main.slice(main.indexOf("app.whenReady().then("));
  assert.ok(ready.indexOf("upgradeAuditChain()") < ready.indexOf("registerIpcHandlers()"), "upgrade runs before anything can log");
});

test("quitting Runa ends the session", () => {
  const quit = main.slice(main.indexOf('app.on("before-quit"'));
  assert.match(quit.slice(0, quit.indexOf("\n});")), /store\.set\("session", null\)/);
});

test("a session left from before a restart is ended before any window opens", () => {
  const body = fn("endLeftoverSession");
  assert.match(body, /store\.set\("session", null\)/);
  assert.match(body, /closeLocalOpenAttendanceSession/);
  const ready = main.slice(main.indexOf("app.whenReady().then("));
  assert.ok(ready.indexOf("endLeftoverSession()") >= 0 && ready.indexOf("endLeftoverSession()") < ready.indexOf("createMainWindow()"));
});

test("a sidecar that stops is restarted, reported, and not restarted when Runa itself stops it", () => {
  const start = fn("startPythonService");
  assert.match(start, /sidecar_stopped/);
  assert.match(start, /startPythonService\(\)/);
  assert.match(start, /if \(sidecarStopping\) return;/);
  assert.match(fn("stopPythonService"), /sidecarStopping = true/);
});

test("the sign-in form's file area belongs to the person signed in", () => {
  assert.match(fn("completeSignIn"), /setVaultUser\(user\.email\)/);
  assert.match(main.slice(main.indexOf("async function endSession(")), /setVaultUser\(null\)/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
