/**
 * B-2 on the real Electron binary with the real compiled main.js, real window and real electron-store.
 * The cloud is unreachable by construction (realElectronEntry.cjs). Opens a normal window for about ten
 * seconds, so it is not part of `npm test`.
 *
 *   npm run build:electron && npm run test:electron
 *
 * This is not a packaged test: the installed package is checked by scripts/validate_packaged.mjs.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const electronExe = require("electron");
const entry = path.join(here, "realElectronEntry.cjs");
const dir = mkdtempSync(path.join(os.tmpdir(), "runa-real-electron-"));
mkdirSync(path.join(dir, "userData"));

const launch = (role) => {
  const env = { ...process.env, RUNA_IT_DIR: dir, RUNA_IT_ROLE: role };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_ENV;
  const child = spawn(electronExe, [entry], { env, stdio: "ignore" });
  return new Promise((resolve) => child.on("exit", (code) => resolve(code)));
};
const until = async (file, ms) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (existsSync(path.join(dir, file))) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

const primary = launch("primary");
assert.ok(await until("primary-ready", 30_000), "the first instance did not start");
const before = readFileSync(path.join(dir, "userData", "config.json"), "utf8");
const secondCode = await launch("second");
const afterSecond = readFileSync(path.join(dir, "userData", "config.json"), "utf8");
const primaryCode = await primary;
const r = JSON.parse(readFileSync(path.join(dir, "primary.json"), "utf8"));
const final = JSON.parse(readFileSync(path.join(dir, "userData", "config.json"), "utf8"));
const survived = existsSync(path.join(dir, "second-survived-the-lock"));
const started = existsSync(path.join(dir, "second-started"));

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

test("the second process really ran and stopped at the lock, exit code 0", () => {
  assert.equal(started, true);
  assert.equal(survived, false);
  assert.equal(secondCode, 0);
});
test("the second launch left the session, attendance and audit trail as they were", () => {
  const session = (s) => JSON.parse(s).session;
  assert.deepEqual(session(afterSecond), session(before));
  assert.deepEqual(JSON.parse(afterSecond).attendanceSessions, JSON.parse(before).attendanceSessions);
  // The restored window sends a presence heartbeat (any visibility change does); that row is the first
  // instance working normally, so only other rows count.
  const types = (s) => (JSON.parse(s).auditLog ?? []).map((a) => a.eventType).filter((t) => t !== "presence_heartbeat");
  assert.deepEqual(types(afterSecond), types(before));
});
test("the first instance got the second-instance event and restored its minimized window", () => {
  assert.equal(r.minimizedBefore, true);
  assert.equal(r.secondInstanceEvents, 1);
  assert.equal(r.minimizedAfter, false);
  assert.equal(r.visibleAfter, true);
  assert.equal(r.sessionAfter, "gina@pcu.edu.ph");
});
test("really quitting the first instance signs out and closes attendance", () => {
  assert.equal(primaryCode, 0);
  assert.equal(final.session, null);
  assert.ok(final.attendanceSessions[0].timeOut, "attendance row closed");
  assert.ok(final.auditLog.some((a) => a.eventType === "logout"));
});

rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
