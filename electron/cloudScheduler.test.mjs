/** Reads are shared, limited and backed off; writes are not this module's business. */
import assert from "node:assert/strict";
import { BUSY_BASE_MS, BUSY_MAX_MS, MAX_CONCURRENT_READS, READ_CACHE_MS, READ_OPS, busyDelayMs, createCloudScheduler } from "./cloudScheduler.ts";

const later = () => {
  let done;
  const promise = new Promise((r) => (done = r));
  return { promise, done };
};
const settle = () => new Promise((r) => setImmediate(r));

// Identical reads in flight become one request.
{
  const s = createCloudScheduler();
  const gate = later();
  let sent = 0;
  const send = () => (sent++, gate.promise);
  const a = s.read("k", send);
  const b = s.read("k", send);
  await settle();
  gate.done("answer");
  assert.deepEqual(await Promise.all([a, b]), ["answer", "answer"]);
  assert.equal(sent, 1);
}

// An answer is reused briefly, then fetched again.
{
  let t = 1000;
  const s = createCloudScheduler(() => t);
  let sent = 0;
  await s.read("k", async () => ++sent);
  assert.equal(await s.read("k", async () => ++sent), 1);
  t += READ_CACHE_MS;
  assert.equal(await s.read("k", async () => ++sent), 2);
}

// A write forgets remembered answers, and a read that overlapped the write is not remembered.
{
  const s = createCloudScheduler();
  let sent = 0;
  await s.read("k", async () => ++sent);
  s.wrote();
  assert.equal(await s.read("k", async () => ++sent), 2);
  const gate = later();
  const slow = s.read("x", () => gate.promise);
  await settle();
  s.wrote();
  gate.done("old");
  await slow;
  assert.equal(await s.read("x", async () => "new"), "new");
}

// A failure is not remembered, and frees its place.
{
  const s = createCloudScheduler();
  await assert.rejects(s.read("k", async () => { throw new Error("no"); }));
  assert.equal(await s.read("k", async () => "ok"), "ok");
}

// No more than the limit run at once, and the rest all finish.
{
  const s = createCloudScheduler();
  const gates = Array.from({ length: 8 }, later);
  let running = 0;
  let peak = 0;
  const jobs = gates.map((g, i) => s.read(`k${i}`, async () => {
    peak = Math.max(peak, ++running);
    await g.promise;
    running -= 1;
    return i;
  }));
  await settle();
  assert.equal(peak, MAX_CONCURRENT_READS);
  gates.forEach((g) => g.done());
  assert.deepEqual(await Promise.all(jobs), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(peak, MAX_CONCURRENT_READS);
}

// Backing off grows, is capped, and ends as soon as the cloud answers.
{
  assert.equal(busyDelayMs(1, () => 0), BUSY_BASE_MS);
  assert.equal(busyDelayMs(2, () => 0), BUSY_BASE_MS * 2);
  assert.equal(busyDelayMs(50, () => 0), BUSY_MAX_MS);
  assert.equal(busyDelayMs(1, () => 1), BUSY_BASE_MS * 1.25, "PCs do not come back in step");
  let t = 0;
  const s = createCloudScheduler(() => t, () => 0);
  s.throttled();
  assert.equal(s.coolingDown(), true);
  t += BUSY_BASE_MS;
  assert.equal(s.coolingDown(), false);
  s.throttled();
  s.throttled();
  assert.equal(s.coolingDown(), true);
  s.answered();
  assert.equal(s.coolingDown(), false);
}

// Sign-in and anything that writes is never classed as a read.
for (const op of ["auth_class_code", "auth_admin", "attendance_check_in", "attendance_check_out", "attendance_replay", "attendance_touch", "insert", "insert_late", "upsert", "upsert_blocked_domain", "delete_blocked_domain", "station_set", "station_register"]) {
  assert.equal(READ_OPS.has(op), false, op);
}
console.log("cloud scheduler: all passed");
