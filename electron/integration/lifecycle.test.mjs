/**
 * B-2: a second launch must not end the running student's session or attendance.
 * Mocked integration: the real compiled main process in a fake shell (see README.md). Real Electron and
 * the installed package are covered by realElectron.test.mjs and the packaged validation.
 *
 *   npm run build:electron && node --no-warnings electron/integration/lifecycle.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
let failed = 0;

function run(name) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-lifecycle-"));
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(here, "lifecycle.scenarios.cjs"), name, dir], { encoding: "utf8", timeout: 60_000 });
  const line = (r.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
  const survived = existsSync(path.join(dir, "second-process-survived-the-lock"));
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  if (!line) throw new Error(`no result from ${name}: ${(r.stderr || "").slice(0, 300)}`);
  const out = JSON.parse(line.slice(7));
  if (out.harnessError) throw new Error(out.harnessError);
  return { ...out, survived };
}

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

test("1. first launch starts normally and has no session", () => {
  const r = run("first-launch");
  assert.equal(r.window, true);
  assert.equal(r.handlers, true);
  assert.equal(r.session, null);
  assert.equal(r.stored, true);
});

test("2. a second launch while a student is signed in changes nothing", () => {
  const r = run("second-launch-signed-in");
  assert.equal(r.code, 0);
  assert.equal(r.survived, false, "the second process must stop at the lock");
  assert.equal(r.before.session, "gina@pcu.edu.ph");
  assert.equal(r.before.openAttendance, 1);
  assert.deepEqual(r.after, r.before, "session, attendance and audit rows are untouched");
  assert.equal(r.storeUnchanged, true, "the store file is byte-for-byte the same");
});

test("3. a second launch with nobody signed in changes nothing", () => {
  const r = run("second-launch-no-session");
  assert.equal(r.code, 0);
  assert.equal(r.survived, false);
  assert.equal(r.session, null);
  assert.equal(r.storeUnchanged, true);
});

test("4. a second launch restores and focuses a minimized window, keeping the session", () => {
  const r = run("second-launch-minimized");
  assert.equal(r.code, 0);
  assert.equal(r.minimized, false);
  assert.deepEqual(r.calls, ["restore", "focus"]);
  assert.equal(r.session, "gina@pcu.edu.ph");
});

test("5. signing out still ends the session and checks the student out", () => {
  const r = run("normal-sign-out");
  assert.equal(r.session, null);
  assert.equal(r.openAttendance, 0);
  assert.equal(r.checkOut, true);
});

test("6. really quitting the first instance still signs out and closes attendance", () => {
  const r = run("normal-exit");
  assert.equal(r.prevented, false);
  assert.equal(r.session, null);
  assert.equal(r.openAttendance, 0);
  assert.equal(r.checkOut, true);
  assert.deepEqual(r.reason, ['{"reason":"app_quit"}']);
});

test("7. rapid repeated launches change nothing and all exit cleanly", () => {
  const r = run("rapid-launches");
  assert.deepEqual(r.codes, [0, 0, 0, 0, 0]);
  assert.equal(r.survived, false);
  assert.equal(r.after.session, "gina@pcu.edu.ph");
  assert.equal(r.after.openAttendance, 1);
  assert.equal(r.storeUnchanged, true);
});

const main = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
test("source: the lock is taken before the environment, the store or any handler", () => {
  const lock = main.indexOf("app.requestSingleInstanceLock()");
  assert.ok(lock > 0);
  for (const later of ["loadRootEnvFile();", "const store = new Store(", 'app.on("before-quit"', "app.whenReady()"]) {
    assert.ok(main.indexOf(later) > lock, `${later} must come after the lock`);
  }
  assert.match(main, /if \(!isPrimaryInstance\) app\.exit\(0\);/);
  assert.equal(main.match(/requestSingleInstanceLock/g).length, 1);
});

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
test("packaging: a per-user install with no elevation, so a launch runs the app directly", () => {
  // The portable wrapper unpacked about 700 MB on every launch and crashed on simultaneous launches
  // (0xC0000094) before Electron's lock was reached. An installed exe has no such stage.
  assert.equal(pkg.build.win.target, "nsis");
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.equal(pkg.build.nsis.allowElevation, false);
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
});

test("a packaged build refuses switches before anything else, and trusts no .env or development mode", () => {
  const guard = main.indexOf("refusedLaunchArgs(");
  assert.ok(guard > 0 && guard < main.indexOf("requestSingleInstanceLock"), "refused before the lock");
  assert.match(main, /if \(refusedArgs\.length > 0\) app\.exit\(1\);/);
  assert.match(main, /const IS_DEV = !app\.isPackaged && /);
  assert.match(main, /function loadRootEnvFile\(\): void \{\s+if \(app\.isPackaged\) return;/);
  assert.match(main, /!app\.isPackaged && process\.env\.RUNA_ALLOW_UNASSIGNED/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
