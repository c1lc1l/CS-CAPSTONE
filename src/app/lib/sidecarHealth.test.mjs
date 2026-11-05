/**
 * Regression: the badge said "Security service OK" when /health answered without its models.
 *
 *   node --no-warnings src/app/lib/sidecarHealth.test.mjs
 */

import assert from "node:assert/strict";
import { badgeState, serviceRowStatus } from "./sidecarHealth.ts";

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

const both = { status: "ok", models: { url: { loaded: true }, behavioral: { loaded: true } } };

test("OK only when the service answers with both models loaded", () => {
  assert.equal(badgeState(true, both), "ok");
});

test("an answer with a model missing is degraded, never OK", () => {
  assert.equal(badgeState(true, { status: "ok", models: { url: { loaded: false }, behavioral: { loaded: true } } }), "degraded");
  assert.equal(badgeState(true, { status: "ok", models: { url: { loaded: true }, behavioral: { loaded: false } } }), "degraded");
  assert.equal(badgeState(true, { status: "ok" }), "degraded", "an older service that does not report models");
});

test("no answer, or a non-ok answer, is offline; before the first check it is checking", () => {
  assert.equal(badgeState(false, null), "offline");
  assert.equal(badgeState(true, { status: "error" }), "offline");
  assert.equal(badgeState(true, null), "offline");
  assert.equal(badgeState(null, null), "checking");
});

test("the COMMAND row follows the same rule: never online without both models", () => {
  assert.equal(serviceRowStatus(true, both), "online");
  assert.equal(serviceRowStatus(true, { status: "ok", models: { url: { loaded: false }, behavioral: { loaded: true } } }), "degraded");
  assert.equal(serviceRowStatus(true, { status: "ok" }), "degraded");
  assert.equal(serviceRowStatus(false, null), "offline");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
