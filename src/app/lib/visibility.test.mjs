/** Polling never overlaps, keeps going after a failure, skips hidden pages and stops when told. */
import assert from "node:assert/strict";
import { pollWhileVisible } from "./visibility.ts";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A slow run is never overlapped by the next one.
{
  let running = 0;
  let peak = 0;
  let runs = 0;
  const stop = pollWhileVisible(async () => {
    peak = Math.max(peak, ++running);
    runs += 1;
    await sleep(30);
    running -= 1;
  }, 5);
  await sleep(150);
  stop();
  assert.equal(peak, 1);
  assert.ok(runs >= 2, `ran ${runs} times`);
}

// A failing run does not end polling, and stopping does.
{
  let runs = 0;
  const stop = pollWhileVisible(() => { runs += 1; throw new Error("cloud"); }, 5);
  await sleep(60);
  assert.ok(runs >= 2);
  stop();
  const after = runs;
  await sleep(40);
  assert.equal(runs, after);
}

// Waits vary, so panels that start together do not stay together.
{
  const waits = [];
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => (waits.push(ms), real(() => {}, 0));
  const a = pollWhileVisible(() => {}, 1000, () => 0);
  const b = pollWhileVisible(() => {}, 1000, () => 1);
  globalThis.setTimeout = real;
  a();
  b();
  assert.deepEqual(waits, [900, 1100]);
}

// Nothing is sent while the page is hidden.
{
  let runs = 0;
  globalThis.document = { hidden: true, visibilityState: "hidden" };
  const stop = pollWhileVisible(() => { runs += 1; }, 5);
  await sleep(40);
  stop();
  delete globalThis.document;
  assert.equal(runs, 0);
}
console.log("polling: all passed");
