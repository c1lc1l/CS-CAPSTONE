/**
 * H1, H2, H3, H6, H8, H9. Mocked integration: real compiled main process, fake shell and cloud, and for
 * history and startup the real Python sidecar against a throwaway profile (see README.md).
 *
 *   npm run build:electron && node --no-warnings electron/integration/behaviour.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function run(name) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-behaviour-"));
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(here, "behaviour.scenarios.cjs"), name, dir], { encoding: "utf8", timeout: 120_000 });
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const line = (r.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
  if (!line) throw new Error(`no result from ${name}: ${(r.stderr || "").slice(0, 300)}`);
  const out = JSON.parse(line.slice(7));
  if (out.harnessError) throw new Error(out.harnessError);
  return out;
}

let passed = 0;
let failed = 0;
let skipped = 0;
function test(name, fn) {
  try {
    const note = fn();
    if (note === "skip") {
      console.log(`  SKIP  ${name}`);
      skipped += 1;
      return;
    }
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

test("H2: the gate locks, resists minimise, close and quit, fails open once, relocks, and drops on sign-in", () => {
  const r = run("gate");
  assert.deepEqual(r.atStart.slice(0, 4), ["setKiosk(true)", "setAlwaysOnTop(true)", "show", "focus"]);
  assert.deepEqual(r.titleBar, { minimized: false, closePrevented: true });
  assert.equal(r.quitPrevented, true);
  assert.notEqual(r.restoredMs, null, "an externally minimised gate comes back");
  assert.notEqual(r.openedMs, null, "it fails open after 3 minutes offline");
  assert.equal(r.failOpenRows, 1, "exactly one gate_fail_open row");
  assert.notEqual(r.relockedMs, null);
  assert.deepEqual(r.afterSignIn, ["setAlwaysOnTop(false)", "setKiosk(false)", "minimize"]);
});

test("H1: a blocklist write that fails is never reported or cached as a success", () => {
  const r = run("blocklist");
  for (const mode of ["429", "refused", "neterr"]) {
    assert.equal(r[mode].ok, false, mode);
    assert.equal(r[mode].status, "hard_failed", mode);
    assert.equal(r[mode].inCloud, false, mode);
    assert.equal(r[mode].cached, false, mode);
    assert.equal(r[mode].lastEvent, "action_hard_failed", mode);
    assert.match(r[mode].message, /NOT saved to the cloud/, mode);
  }
  assert.equal(r.success.ok, true);
  assert.equal(r.success.status, "executed");
  assert.equal(r.success.inCloud, true);
  assert.equal(r.success.cached, true);
  assert.equal(r.success.lastEvent, "action_executed");
});

test("H3: kiosk, start-up and gate settings cannot be changed from the PC", () => {
  const r = run("settings");
  for (const k of ["kioskMode", "autoStart", "lockUntilSignIn"]) assert.equal(r.after[k], r.before[k], k);
});

test("H9: station, class and roster operations give a readable message when the server is busy", () => {
  const r = run("messages");
  for (const [channel, message] of Object.entries(r)) {
    assert.match(message ?? "", /server is busy/, channel);
    assert.doesNotMatch(message, /server_busy/, channel);
  }
  assert.equal(Object.keys(r).length, 8);
});

test("H8: the startup log has every stage, a real sidecar result, and no personal data", () => {
  const r = run("startup");
  for (const stage of ["main_loaded", "app_ready", "window_created", "renderer_loaded", "cloud_first_answer", "station_synced"]) {
    assert.ok(r.stages.includes(stage), stage);
  }
  assert.ok(r.stages.some((s) => /^sidecar_/.test(s)));
  assert.equal(r.stages.filter((s) => s === "main_loaded").length, 1);
  assert.doesNotMatch(r.raw, new RegExp(os.hostname(), "i"));
  assert.doesNotMatch(r.raw, /@/);
});

test("H6: with the real sidecar, enforcement follows the session and catches repeat visits", () => {
  const r = run("history");
  if (r.skipped) {
    console.log(`        ${r.skipped}`);
    return "skip";
  }
  assert.deepEqual(r.preSignIn, { kills: 0, rows: 0 }, "a visit before sign-in is not the student's");
  assert.equal(r.first.kills, 1);
  assert.deepEqual(r.first.killArgs, ["/IM", "chrome.exe", "/F", "/T"]);
  assert.equal(r.first.rows, 1);
  assert.equal(r.sameVisit.kills, 1, "the same visit is acted on once");
  assert.equal(r.repeat.kills, 2, "a new visit to the same site is caught");
  assert.equal(r.repeat.rows, 2);
  assert.equal(r.row.actor, "carol@pcu.edu.ph");
  assert.doesNotMatch(r.row.detail, /first|second|https?:/, "the audit row holds the host only");
  assert.equal(r.nextStudent.newKills, 0, "the next student is not blamed");
});

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed > 0) process.exit(1);
