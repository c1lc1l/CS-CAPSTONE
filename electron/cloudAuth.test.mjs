/**
 * Contract test between the desktop's request headers and the Lambdas' authorization.
 *
 *   npm run build:electron && node electron/cloudAuth.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { buildCloudHeaders, isSessionRejected, HEADER_KEY, HEADER_TOKEN, isThrottled, retryDelayMs, THROTTLE_RETRIES, clockOffsetFromDate } = require("../dist-electron/electron/cloudAuth.js");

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

const root = fileURLToPath(new URL("..", import.meta.url));

console.log("cloudAuth");

test("headers carry the app key and, when signed in, the session token", () => {
  const h = buildCloudHeaders("  secret  ", "  v1.abc.def ");
  assert.equal(h[HEADER_KEY], "secret");
  assert.equal(h[HEADER_TOKEN], "v1.abc.def");
});

test("before sign-in there is no token header at all", () => {
  for (const none of [null, undefined, "", "   "]) {
    const h = buildCloudHeaders("secret", none);
    assert.equal(HEADER_TOKEN in h, false);
  }
});

test("the desktop never states a role or a user itself", () => {
  const h = buildCloudHeaders("secret", "v1.abc.def");
  assert.deepEqual(Object.keys(h).sort(), ["content-type", HEADER_KEY, HEADER_TOKEN].sort());
});

test("a missing key fails loudly with a fix, instead of sending a request that will be refused", () => {
  assert.throws(() => buildCloudHeaders("   ", "tok"), /RUNA_API_KEY is not set/);
});

test("only a 401 with a session error means 'sign in again'", () => {
  assert.equal(isSessionRejected(401, "session_expired"), true);
  assert.equal(isSessionRejected(401, "unauthorized"), true);
  assert.equal(isSessionRejected(403, "forbidden"), false, "forbidden is about permission, not the session");
  assert.equal(isSessionRejected(500, "session_expired"), false);
  assert.equal(isSessionRejected(401, undefined), false);
});

test("the header names are exactly the ones every Lambda reads", () => {
  for (const f of ["runa_audit_handler.py", "runa_policy_handler.py", "runa_approvals_handler.py"]) {
    const src = readFileSync(`${root}aws/lambda/${f}`, "utf8");
    for (const name of [HEADER_KEY, HEADER_TOKEN]) {
      assert.ok(src.includes(`"${name}"`), `${f} does not read ${name}`);
    }
  }
});

test("headers built by the desktop are accepted by the real Lambda, and the token decides the role", () => {
  const script = `
import importlib.util, json, os, sys
os.environ["RUNA_API_KEY"] = "shared-secret-xyz"
os.environ["RUNA_TOKEN_SECRET"] = "token-secret-abc"
spec = importlib.util.spec_from_file_location("m", r"${root}aws/lambda/runa_policy_handler.py")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
token = m._sign_token({"sub": "Admin@PCU.edu.ph", "role": "admin", "name": "A", "exp": 9999999999}, "token-secret-abc")
headers = json.loads(sys.argv[1].replace("__TOKEN__", token))
ok, err = m._authorize({"headers": headers}, "station_list", m.OP_ROLES)
nokey, err2 = m._authorize({"headers": {**headers, "x-runa-key": "wrong"}}, "station_list", m.OP_ROLES)
machine, err3 = m._authorize({"headers": {k: v for k, v in headers.items() if k != "x-runa-token"}}, "station_list", m.OP_ROLES)
print(json.dumps({"role": (ok or {}).get("role"), "user": (ok or {}).get("user"), "badKey": err2[0] if err2 else None, "machineOnly": err3[0] if err3 else None}))
`;
  const h = buildCloudHeaders("shared-secret-xyz", "__TOKEN__");
  const r = spawnSync("python", ["-c", script, JSON.stringify(h)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { role: "admin", user: "admin@pcu.edu.ph", badKey: 401, machineOnly: 403 });
});

test("only a throttle (429) is retried, with growing, jittered waits", () => {
  assert.equal(isThrottled(429), true);
  for (const st of [200, 400, 401, 403, 500, 502, 503]) assert.equal(isThrottled(st), false, String(st));
  assert.equal(retryDelayMs(0, () => 0), 500);
  assert.equal(retryDelayMs(1, () => 0), 1000);
  assert.equal(retryDelayMs(2, () => 0.999), 2000 + 399);
  assert.ok(THROTTLE_RETRIES >= 2 && THROTTLE_RETRIES <= 4);
});

test("the server's clock offset comes from the Date header and the round trip", () => {
  const sent = Date.parse("2026-10-15T02:00:00.000Z");
  // The server says 02:05:00 (somewhere in 02:05:00-02:05:01); the request took 200 ms.
  const off = clockOffsetFromDate("Thu, 15 Oct 2026 02:05:00 GMT", sent, sent + 200);
  assert.equal(off, 5 * 60_000 + 500 - 100);
  assert.equal(clockOffsetFromDate(null, sent, sent), null);
  assert.equal(clockOffsetFromDate("not a date", sent, sent), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
