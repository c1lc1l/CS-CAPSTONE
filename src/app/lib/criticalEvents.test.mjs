/**
 *   node --no-warnings src/app/lib/criticalEvents.test.mjs
 */

import assert from "node:assert/strict";
import { isCriticalEvent } from "./criticalEvents.ts";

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

console.log("criticalEvents");

test("policy hits are critical, including browser enforcement", () => {
  for (const eventType of ["url_blocked", "browser_policy_enforcement", "containment_requested", "action_hard_failed"]) {
    assert.equal(isCriticalEvent({ eventType }), true, eventType);
  }
});

test("exam copy-paste attempts and failed logins are noise, not incidents", () => {
  assert.equal(isCriticalEvent({ eventType: "exam_clipboard_blocked", threatLevel: "high" }), false);
  assert.equal(isCriticalEvent({ eventType: "login_failed", threatLevel: "high" }), false);
  assert.equal(isCriticalEvent({ eventType: "presence_heartbeat" }), false);
});

test("an unknown event is critical only when its writer rated it high", () => {
  assert.equal(isCriticalEvent({ eventType: "something_new", threatLevel: "high" }), true);
  assert.equal(isCriticalEvent({ eventType: "something_new", threatLevel: "low" }), false);
  assert.equal(isCriticalEvent({ eventType: "something_new" }), false);
});

test("ordinary approvals and sign-ins are not critical", () => {
  for (const eventType of ["action_approved", "login", "tool_invoked", "usb_scan_complete"]) {
    assert.equal(isCriticalEvent({ eventType }), false, eventType);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
