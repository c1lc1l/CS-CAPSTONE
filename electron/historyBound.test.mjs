/**
 * Browser-history enforcement is bounded to the current student session (pilot audit, issue B).
 *
 * Defects fixed: history from before sign-in (possibly another person on the shared Windows profile)
 * killed the signed-in student's browser and was audited under their name; and a second visit to the
 * same blocked site in one session was never acted on, because hits were de-duplicated by host.
 *
 *   npm run build:electron && node --no-warnings electron/historyBound.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { nextHistorySince } = require("../dist-electron/electron/enforcement/studentRuntimeEnforcement.js");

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

const SIGN_IN = 1_762_380_000_000;

test("the bound moves just past the newest visit acted on", () => {
  assert.equal(nextHistorySince(SIGN_IN, [{ visitedAtMs: SIGN_IN + 5_000 }, { visitedAtMs: SIGN_IN + 9_000 }], SIGN_IN + 20_000), SIGN_IN + 9_001);
});

test("the bound never moves backwards", () => {
  assert.equal(nextHistorySince(SIGN_IN + 50_000, [{ visitedAtMs: SIGN_IN + 1_000 }], SIGN_IN + 60_000), SIGN_IN + 50_000);
});

test("a violation without a visit time moves the bound to now, so it is not repeated every 15 s", () => {
  assert.equal(nextHistorySince(SIGN_IN, [{}], SIGN_IN + 30_000), SIGN_IN + 30_001);
  assert.equal(nextHistorySince(SIGN_IN, [{ visitedAtMs: 0 }], SIGN_IN + 30_000), SIGN_IN + 30_001);
});

test("no violations leaves the bound alone", () => {
  assert.equal(nextHistorySince(SIGN_IN, [], SIGN_IN + 30_000), SIGN_IN);
});

const src = readFileSync(new URL("./enforcement/studentRuntimeEnforcement.ts", import.meta.url), "utf8");

test("the controller starts its bound at creation (one controller per sign-in) and sends it", () => {
  assert.match(src, /let historySince = Date\.now\(\);/);
  assert.match(src, /blockedDomains: blocked, sinceMs: historySince/);
});

test("hits are no longer de-duplicated by host for the whole session", () => {
  assert.doesNotMatch(src, /lastChromeKeys/);
});

const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
test("main.ts recreates the controller on each sign-in, so the bound is per session", () => {
  const sync = main.slice(main.indexOf("function syncStudentRuntimeEnforcement(): void"), main.indexOf("function syncStudentRuntimeEnforcement(): void") + 600);
  assert.match(sync, /stopStudentEnforcement\(\);/);
  assert.match(sync, /createStudentRuntimeEnforcement\(/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
