/**
 * The built-in config may carry only the shared key and URLs, and must be complete before a build.
 *
 *   node --no-warnings electron/packagedConfig.test.mjs
 */

import assert from "node:assert/strict";
import { applyPackagedConfig, parsePackagedConfig } from "./packagedConfig.ts";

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

const KEY = "a".repeat(32);
const ok = (obj) => parsePackagedConfig(JSON.stringify(obj));

console.log("packagedConfig");

test("a complete config is accepted", () => {
  const r = ok({ RUNA_API_KEY: KEY, AI_LAMBDA_URL: "https://x.lambda-url.ap-southeast-1.on.aws/" });
  assert.deepEqual(r.problems, []);
  assert.equal(r.values.RUNA_API_KEY, KEY);
});

test("the AI url is optional, the key is not", () => {
  assert.deepEqual(ok({ RUNA_API_KEY: KEY }).problems, []);
  assert.match(ok({ AI_LAMBDA_URL: "https://x" }).problems.join(" "), /RUNA_API_KEY.*required/);
  assert.match(ok({ RUNA_API_KEY: "   " }).problems.join(" "), /required/);
});

test("secrets that belong on the Lambdas are refused, by name", () => {
  for (const key of ["SUPABASE_SERVICE_ROLE_KEY", "RUNA_TOKEN_SECRET", "RUNA_ADMIN_PASSPHRASE", "GROQ_API_KEY", "GOOGLE_CLIENT_SECRET", "RUNA_BOOTSTRAP_ADMINS"]) {
    const r = ok({ RUNA_API_KEY: KEY, [key]: "x" });
    assert.ok(r.problems.some((p) => p.includes(`"${key}"`)), key);
    assert.equal(r.values[key], undefined, `${key} must not be read`);
  }
});

test("example and short keys are refused", () => {
  assert.match(ok({ RUNA_API_KEY: "generate_a_long_random_value_here" }).problems.join(" "), /example value/);
  assert.match(ok({ RUNA_API_KEY: "REPLACE_ME_REPLACE_ME_REPLACE" }).problems.join(" "), /example value/);
  assert.match(ok({ RUNA_API_KEY: "short" }).problems.join(" "), /too short/);
});

test("the app holds one key; the Lambda's comma-separated list is not copied into it", () => {
  assert.match(ok({ RUNA_API_KEY: `${KEY},${KEY}2` }).problems.join(" "), /single key/);
});

test("bad input is reported, not thrown", () => {
  assert.match(parsePackagedConfig("{not json").problems[0], /not valid JSON/);
  assert.match(parsePackagedConfig("[]").problems[0], /JSON object/);
  assert.match(parsePackagedConfig("null").problems[0], /JSON object/);
  assert.match(ok({ RUNA_API_KEY: 5 }).problems.join(" "), /must be a string/);
});

test("keys starting with an underscore are comments", () => {
  assert.deepEqual(ok({ _note: "built into the app", RUNA_API_KEY: KEY }).problems, []);
});

test("a real environment variable wins over the built-in value; blanks do not", () => {
  const env = { RUNA_API_KEY: "from-env", AI_LAMBDA_URL: "  " };
  const applied = applyPackagedConfig(env, { RUNA_API_KEY: KEY, AI_LAMBDA_URL: "https://x" });
  assert.equal(env.RUNA_API_KEY, "from-env");
  assert.equal(env.AI_LAMBDA_URL, "https://x");
  assert.deepEqual(applied, ["AI_LAMBDA_URL"]);
});

test("only whitelisted keys are ever written to the environment", () => {
  const env = {};
  applyPackagedConfig(env, { RUNA_API_KEY: KEY, SUPABASE_SERVICE_ROLE_KEY: "oops" });
  assert.deepEqual(Object.keys(env), ["RUNA_API_KEY"]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
