/**
 * What a lab PC is allowed to hold. The point of the cloud design is that a copied exe or a browsed
 * PC yields only the shared key, never the database key, the token secret or a sign-in code.
 *
 *   node --no-warnings electron/secretsOnPc.test.mjs
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGED_KEYS } from "./packagedConfig.ts";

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

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");
function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

console.log("secrets on the PC");

test("the only built-in settings are the shared key and the AI url", () => {
  assert.deepEqual([...PACKAGED_KEYS].sort(), ["AI_LAMBDA_URL", "RUNA_API_KEY"]);
});

test("the desktop's main process reads no environment variable that looks like a secret, except the shared key", () => {
  const used = new Set();
  for (const f of walk("electron").filter((x) => x.endsWith(".ts") && !x.endsWith(".d.ts"))) {
    for (const m of read(f).matchAll(/process\.env\.([A-Z_]+)/g)) used.add(m[1]);
  }
  const secretish = [...used].filter((k) => /SECRET|PASSPHRASE|SERVICE_ROLE|TOKEN|PASSWORD|PRIVATE|GOOGLE/.test(k));
  assert.deepEqual(secretish, [], `main process reads ${secretish.join(", ")}`);
  assert.ok(used.has("RUNA_API_KEY"));
});

test("the renderer never reads the environment", () => {
  for (const f of walk("src/app").filter((x) => /\.(ts|tsx)$/.test(x))) {
    const text = read(f);
    assert.ok(!/process\.env/.test(text), `${f} reads process.env`);
    assert.ok(!/import\.meta\.env\.[A-Z_]*(KEY|SECRET|TOKEN|PASS)/i.test(text), `${f} reads a secret-looking env value`);
  }
});

test("class sign-in codes are not written to the PC's class cache", () => {
  const main = read("electron/main.ts");
  const at = main.indexOf('store.set("classesCache"');
  assert.ok(at > 0);
  const before = main.slice(Math.max(0, at - 400), at);
  assert.match(before, /joinCode: ""/);
  assert.match(before, /facultyCode: ""/);
});

test("the build config holding the shared key is never committed", () => {
  assert.match(read(".gitignore"), /^runa\.config\.json$/m);
  assert.ok(!/RUNA_API_KEY"\s*:\s*"[A-Za-z0-9]{24,}/.test(read("runa.config.example.json")), "the example holds a real-looking key");
});

test("the Lambda that hands the PC its sign-in options never includes its own secrets", () => {
  const src = read("aws/lambda/runa_policy_handler.py");
  const start = src.indexOf("def _op_auth_config(");
  const body = src.slice(start, src.indexOf("\n\n\n", start));
  // Mentioning a secret is fine only as a yes/no ("is it set?"), never as a value in the answer.
  const withoutBooleans = body.replace(/bool\([^)]*\)/g, "");
  for (const secret of ["RUNA_TOKEN_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_PASSPHRASE", "RUNA_API_KEY"]) {
    assert.ok(!withoutBooleans.includes(secret), `${secret} appears in auth_config as more than a yes/no`);
  }
  assert.ok(!/"adminPassphrase"|"serviceKey"|"tokenSecret"/i.test(body));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
