/**
 * Regression tests for the blocklist false-success defect (pilot audit, issue B).
 *
 * The defect: an approved block updated the admin PC's cache, fired the cloud write without waiting,
 * and reported "Blocklist enforced" even when the write failed, so no student PC ever enforced it.
 * persistBlockedDomain must report success only when the cloud accepted the write; the source checks
 * pin main.ts to waiting for it before saying anything.
 *
 *   npm run build:electron && node --no-warnings electron/blocklistPersist.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { persistBlockedDomain } = require("../dist-electron/electron/blocklistPersist.js");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

await test("a write the cloud accepts is persisted", async () => {
  const seen = [];
  const r = await persistBlockedDomain("example.org", async (d) => (seen.push(d), { ok: true }));
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(seen, ["example.org"]);
});

await test("an empty 2xx answer counts as accepted (the Lambda's success body)", async () => {
  assert.deepEqual(await persistBlockedDomain("example.org", async () => ({})), { ok: true });
});

await test("a refusal answered as ok:false is a failure, with the reason", async () => {
  const r = await persistBlockedDomain("example.org", async () => ({ ok: false, error: "invalid_domain" }));
  assert.deepEqual(r, { ok: false, error: "invalid_domain" });
});

await test("a throttled call that ran out of retries (server_busy) is a failure", async () => {
  const r = await persistBlockedDomain("example.org", async () => {
    throw new Error("server_busy");
  });
  assert.deepEqual(r, { ok: false, error: "server_busy" });
});

await test("a timeout or network error is a failure, never success", async () => {
  const r = await persistBlockedDomain("example.org", async () => {
    throw new Error("The operation was aborted due to timeout");
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /timeout/);
});

await test("a refusal without a reason still fails", async () => {
  assert.deepEqual(await persistBlockedDomain("example.org", async () => ({ ok: false })), { ok: false, error: "refused" });
});

// Source checks: main.ts must wait for the cloud before reporting or caching the block.
const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
const branch = main.slice(main.indexOf('if (action.type === "enforce_blocklist")'), main.indexOf('if (action.type === "enforce_blocklist")') + 1600);

await test("main.ts awaits persistBlockedDomain in the enforce_blocklist branch", async () => {
  assert.match(branch, /await persistBlockedDomain\(/);
});

await test("main.ts no longer fires the blocklist write without waiting", async () => {
  assert.doesNotMatch(main, /void upsertBlockedDomainRemote/);
});

await test("the local cache is written only after the cloud accepted the write", async () => {
  const persistAt = branch.indexOf("await persistBlockedDomain(");
  const cacheAt = branch.indexOf('store.set("blockedDomains"');
  const failAt = branch.indexOf("if (!saved.ok)");
  assert.ok(persistAt >= 0 && failAt > persistAt && cacheAt > failAt, "order must be: persist, check, then cache");
});

await test("a failed write is reported as hard_failed, not executed", async () => {
  const failBlock = branch.slice(branch.indexOf("if (!saved.ok)"), branch.indexOf("const current"));
  assert.match(failBlock, /ok: false/);
  assert.match(failBlock, /hard_failed/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
