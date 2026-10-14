/**
 *   node --no-warnings src/app/auth/loginMessages.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeSignInError, describeSessionEnd, knownSignInErrors } from "./loginMessages.ts";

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

const read = (rel) => readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

console.log("loginMessages");

test("cancelling is silent; everything else gets a sentence", () => {
  assert.equal(describeSignInError("cancelled"), null);
  assert.match(describeSignInError("wrong_domain"), /@pcu\.edu\.ph/);
  assert.match(describeSignInError("unassigned_pc"), /assigned/);
});

test("an unknown code still produces a usable message, with the detail", () => {
  assert.match(describeSignInError("brand_new_error", "HTTP 500"), /Try again.*|did not work/);
  assert.match(describeSignInError("brand_new_error", "HTTP 500"), /HTTP 500/);
});

test("every sign-in error the desktop can return has a message", () => {
  const src = read("electron/auth/googleSignIn.ts");
  const union = src.match(/export type SignInError =([\s\S]*?);/)[1];
  const codes = [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(codes.length >= 8);
  const known = new Set(knownSignInErrors());
  for (const c of codes) if (c !== "cancelled") assert.ok(known.has(c), `desktop code "${c}" has no message`);
  // codes main.ts returns itself
  const main = read("electron/main.ts");
  for (const c of ["in_progress", "cloud_unreachable", "unassigned_pc"]) {
    assert.ok(main.includes(`"${c}"`), `main.ts no longer returns ${c}`);
    assert.ok(known.has(c), `${c} has no message`);
  }
});

test("every sign-in error the cloud can return has a message", () => {
  const src = read("aws/lambda/runa_policy_handler.py");
  const slice = (name) => {
    const start = src.indexOf(`def ${name}(`);
    assert.ok(start >= 0, name);
    const end = src.indexOf("\n\n\n", start);
    return src.slice(start, end);
  };
  const body = ["_check_google_claims", "_op_auth_google", "_op_auth_code", "_op_auth_class_code", "_op_auth_admin"].map(slice).join("\n");
  const codes = new Set([
    ...[...body.matchAll(/return "([a-z_]+)"/g)].map((m) => m[1]),
    ...[...body.matchAll(/"error": "([a-z_]+)"/g)].map((m) => m[1]),
  ]);
  assert.ok(codes.size >= 12, `found only ${codes.size} cloud codes`);
  const known = new Set(knownSignInErrors());
  for (const c of codes) assert.ok(known.has(c), `cloud code "${c}" has no message`);
});

test("forced sign-outs explain themselves", () => {
  assert.match(describeSessionEnd("idle"), /idle/);
  assert.match(describeSessionEnd("expired"), /expired/);
  assert.match(describeSessionEnd("rejected"), /no longer valid/);
  assert.equal(describeSessionEnd("signed_out"), null);
  assert.equal(describeSessionEnd(undefined), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
