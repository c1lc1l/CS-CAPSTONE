/**
 *   node --no-warnings src/app/lib/ipcError.test.mjs
 */

import assert from "node:assert/strict";
import { errorText } from "./ipcError.ts";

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

test("Electron's prefix is removed, leaving the main process's message", () => {
  assert.equal(errorText(new Error("Error invoking remote method 'station:set': Error: The Runa server is busy."), "x"), "The Runa server is busy.");
  assert.equal(errorText(new Error("Error invoking remote method 'classes:upsert': lab_not_assigned"), "x"), "lab_not_assigned");
});

test("other errors pass through; nothing usable gives the fallback", () => {
  assert.equal(errorText(new Error("plain"), "x"), "plain");
  assert.equal(errorText("not an error", "fallback"), "fallback");
  assert.equal(errorText(new Error(""), "fallback"), "fallback");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
