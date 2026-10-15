/**
 *   node --no-warnings electron/auditPaging.test.mjs
 */

import assert from "node:assert/strict";
import { pageBackInTime } from "./auditPaging.ts";

let passed = 0;
let failed = 0;
const pending = [];
function test(name, fn) {
  pending.push(
    Promise.resolve()
      .then(fn)
      .then(
        () => {
          console.log(`  PASS  ${name}`);
          passed += 1;
        },
        (err) => {
          console.log(`  FAIL  ${name}`);
          console.log(`        ${err.message}`);
          failed += 1;
        },
      ),
  );
}

/** A fake cloud: rows newest first, at most `size` per call, inclusive `before` cursor. */
function cloud(rows, size) {
  const sorted = [...rows].sort((a, b) => b.createdAt - a.createdAt);
  const calls = [];
  return {
    calls,
    fetch: async (before) => {
      calls.push(before);
      return sorted.filter((r) => before === null || r.createdAt <= before).slice(0, size);
    },
  };
}
const rows = (n, start = 1000, step = 10) => Array.from({ length: n }, (_, i) => ({ id: i + 1, createdAt: start + i * step }));

console.log("auditPaging");

test("pages back past the per-call limit until the start of the window", async () => {
  const all = rows(2500);
  const c = cloud(all, 1000);
  const { rows: got, complete } = await pageBackInTime(c.fetch, { since: 0, pageSize: 1000, maxPages: 10 });
  assert.equal(got.length, 2500);
  assert.equal(complete, true);
  assert.equal(new Set(got.map((r) => r.id)).size, 2500, "no duplicates from the overlapping pages");
  assert.ok(got[0].createdAt >= got[got.length - 1].createdAt, "newest first");
});

test("stops at `since` and leaves older rows out", async () => {
  const all = rows(2500);
  const since = 1000 + 1500 * 10;
  const c = cloud(all, 1000);
  const { rows: got } = await pageBackInTime(c.fetch, { since, pageSize: 1000, maxPages: 10 });
  assert.equal(got.length, 1000);
  assert.ok(got.every((r) => r.createdAt >= since));
  assert.ok(c.calls.length <= 2);
});

test("rows sharing the boundary timestamp are not lost between pages", async () => {
  const all = [...rows(999, 5000), { id: 9001, createdAt: 4000 }, { id: 9002, createdAt: 4000 }, { id: 9003, createdAt: 3000 }];
  const { rows: got } = await pageBackInTime(cloud(all, 1000).fetch, { since: 0, pageSize: 1000, maxPages: 10 });
  assert.deepEqual(new Set(got.map((r) => r.id)).has(9002), true);
  assert.equal(got.length, 1002);
});

test("a page of identical timestamps cannot loop forever", async () => {
  const same = Array.from({ length: 1500 }, (_, i) => ({ id: i, createdAt: 7 }));
  const c = cloud(same, 1000);
  const { complete } = await pageBackInTime(c.fetch, { since: 0, pageSize: 1000, maxPages: 50 });
  assert.equal(complete, true);
  assert.ok(c.calls.length <= 2);
});

test("reports an incomplete read when the page limit stops it", async () => {
  const { rows: got, complete } = await pageBackInTime(cloud(rows(5000), 1000).fetch, { since: 0, pageSize: 1000, maxPages: 2 });
  assert.equal(complete, false);
  assert.ok(got.length < 5000);
});

await Promise.all(pending);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
