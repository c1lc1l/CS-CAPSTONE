/**
 * Startup timing log (pilot audit, issue D): first occurrence only, ms since process start, no user
 * data, and a failing write never breaks startup. The source checks pin each stage in main.ts.
 *
 *   npm run build:electron && node --no-warnings electron/startupTimings.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createStartupTimer } = require("../dist-electron/electron/startupTimings.js");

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

const START = Date.UTC(2026, 10, 6, 0, 0, 0);

test("each stage is written once, with elapsed ms since process start", () => {
  const lines = [];
  let t = START + 1_250;
  const mark = createStartupTimer(START, (l) => lines.push(l), () => t);
  mark("app_ready");
  t += 500;
  mark("app_ready");
  mark("window_created");
  assert.deepEqual(lines, [
    "2026-11-06T00:00:01.250Z app_ready +1250ms\n",
    "2026-11-06T00:00:01.750Z window_created +1750ms\n",
  ]);
});

test("a note is appended after the elapsed time", () => {
  const lines = [];
  createStartupTimer(START, (l) => lines.push(l), () => START + 9_000)("sidecar_ready", "url_model=true behavioral_model=false");
  assert.equal(lines[0], "2026-11-06T00:00:09.000Z sidecar_ready +9000ms url_model=true behavioral_model=false\n");
});

test("a failing write (disk full, no permission) is swallowed", () => {
  const mark = createStartupTimer(START, () => {
    throw new Error("EACCES");
  });
  assert.doesNotThrow(() => mark("app_ready"));
});

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
test("main.ts marks every stage the pilot measures", () => {
  for (const stage of ["main_loaded", "app_ready", "window_created", "renderer_loaded", "sidecar_ready", "cloud_first_answer", "station_synced"]) {
    assert.ok(main.includes(`startupMark("${stage}"`), `missing stage ${stage}`);
  }
});

test("the timing log is local (userData) and carries no hostname or user identity", () => {
  const calls = main.match(/startupMark\([^)]*\)/g) ?? [];
  assert.ok(calls.length >= 7);
  for (const c of calls) assert.doesNotMatch(c, /hostname|userId|email|session/i, c);
  assert.match(main, /app\.getPath\("userData"\), "startup-timings\.log"/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
