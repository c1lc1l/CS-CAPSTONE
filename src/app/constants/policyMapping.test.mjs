/**
 * Tests for the behavior -> policy mapping.
 *
 *   node --no-warnings src/app/constants/policyMapping.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  POLICY_BASIS,
  BEHAVIOR_IDS,
  FEATURE_BEHAVIOR,
  behaviorForEvent,
  behaviorForFeatures,
  describePolicyBasis,
} from "./policyMapping.ts";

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

console.log("policyMapping");

test("every behavior has a policy, a status, and at least one standard", () => {
  for (const id of BEHAVIOR_IDS) {
    const p = POLICY_BASIS[id];
    assert.equal(p.id, id);
    assert.ok(p.pcuPolicy.length > 10, `${id} policy`);
    assert.ok(["confirmed", "proposed-baseline"].includes(p.pcuPolicyStatus), `${id} status`);
    assert.ok(p.standards.length >= 1, `${id} standards`);
    for (const s of p.standards) assert.ok(s.framework && s.control && s.title, `${id} standard fields`);
  }
});

test("FEATURE_BEHAVIOR covers exactly the model's FEATURE_NAMES in features.py", () => {
  const src = readFileSync(fileURLToPath(new URL("../../../ml/behavioral/features.py", import.meta.url)), "utf8");
  const block = src.match(/FEATURE_NAMES\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(block, "FEATURE_NAMES not found in features.py");
  const names = [...block[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(names.length > 10);
  assert.deepEqual([...names].sort(), Object.keys(FEATURE_BEHAVIOR).sort());
});

test("every mapped feature points at a known behavior", () => {
  for (const [feature, b] of Object.entries(FEATURE_BEHAVIOR)) {
    if (b !== null) assert.ok(POLICY_BASIS[b], `${feature} -> ${b}`);
  }
});

test("each archetype in simulate.py is claimed by a behavior", () => {
  const src = readFileSync(fileURLToPath(new URL("../../../ml/behavioral/simulate.py", import.meta.url)), "utf8");
  const block = src.match(/ARCHETYPES\s*=\s*\[([^\]]*)\]/);
  assert.ok(block, "ARCHETYPES not found in simulate.py");
  const archetypes = [...block[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  const claimed = new Set(BEHAVIOR_IDS.map((id) => POLICY_BASIS[id].archetype).filter(Boolean));
  for (const a of archetypes) assert.ok(claimed.has(a), `archetype ${a} has no behavior`);
});

test("behaviorForFeatures picks the most important mapped feature and skips context features", () => {
  assert.equal(
    behaviorForFeatures([
      { feature: "is_guest_account", importance: 0.9 },
      { feature: "blocked_url_count", importance: 0.5 },
      { feature: "usb_insert_count", importance: 0.2 },
    ]),
    "risky_url",
  );
  assert.equal(behaviorForFeatures([{ feature: "is_guest_account", importance: 1 }]), null);
  assert.equal(behaviorForFeatures([]), null);
  assert.equal(behaviorForFeatures([{ feature: "made_up_feature", importance: 1 }]), null);
});

test("behaviorForEvent tags the audit events the app emits", () => {
  assert.equal(behaviorForEvent("url_blocked"), "risky_url");
  assert.equal(behaviorForEvent("browser_policy_enforcement"), "risky_url");
  assert.equal(behaviorForEvent("usb_inserted"), "usb_insertion");
  assert.equal(behaviorForEvent("usb_auto_scan_threat"), "usb_insertion");
  assert.equal(behaviorForEvent("exam_clipboard_blocked"), "exam_clipboard");
  assert.equal(behaviorForEvent("presence_heartbeat"), null);
  assert.equal(behaviorForEvent("login"), null);
});

test("no entry claims institutional confirmation without a written policy", () => {
  for (const id of BEHAVIOR_IDS) assert.equal(POLICY_BASIS[id].pcuPolicyStatus, "proposed-baseline", id);
});

test("a recorded institutional adoption removes the proposed-baseline note", () => {
  assert.match(describePolicyBasis("usb_insertion"), /proposed baseline/);
  assert.match(describePolicyBasis("usb_insertion", "proposed-baseline"), /proposed baseline/);
  assert.doesNotMatch(describePolicyBasis("usb_insertion", "confirmed"), /proposed baseline/);
  assert.match(describePolicyBasis("usb_insertion", "confirmed"), /A\.7\.10/);
});

test("describePolicyBasis cites standards and flags unconfirmed policies", () => {
  const usb = describePolicyBasis("usb_insertion");
  assert.match(usb, /ISO\/IEC 27001:2022 A\.7\.10/);
  assert.match(usb, /proposed baseline/);
  assert.match(describePolicyBasis("credential_sharing"), /ISO\/IEC 27001:2022 A\.5\.17/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
