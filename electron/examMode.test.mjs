/**
 * Tests for exam mode (clipboard lock) logic.
 *
 * Runs against the COMPILED module (dist-electron/electron/enforcement/examMode.js).
 *
 *   npm run build:electron && node electron/examMode.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createExamModeController, isExamActive, formatKinds } = require("../dist-electron/electron/enforcement/examMode.js");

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

/** Controller wired to fakes. `clock.t` is the fake epoch ms. */
function setup({ state, formats = [] } = {}) {
  const clock = { t: 1_000_000 };
  const log = [];
  const tray = [];
  const lock = { value: false, calls: [] };
  const active = { calls: [] };
  const clip = { formats: [...formats], clears: 0 };
  let current = state ?? null;
  const flags = { failLookup: false };
  const ctl = createExamModeController({
    getComlabId: () => "08",
    getState: async () => {
      if (flags.failLookup) throw new Error("cloud unreachable");
      return current;
    },
    getSession: () => ({ userId: "stu@x.ph" }),
    clipboard: {
      availableFormats: () => clip.formats,
      clear: () => {
        clip.clears += 1;
        clip.formats = [];
      },
    },
    logStructured: (row) => log.push(row),
    notifyTray: (title, body) => tray.push({ title, body }),
    setQuitLocked: (v) => {
      lock.value = v;
      lock.calls.push(v);
    },
    onActiveChange: (v) => active.calls.push(v),
    now: () => clock.t,
    auditEveryMs: 60_000,
    autoStart: false,
  });
  return { ctl, clock, log, tray, lock, clip, flags, active, setState: (s) => (current = s) };
}

const examOn = (clockT, minutes = 30) => ({
  comlabId: "08",
  enabled: true,
  startedBy: "anciro@runa.edu.ph",
  startedAt: clockT,
  endsAt: clockT + minutes * 60_000,
  classId: 7,
});

console.log("examMode");

await test("isExamActive needs enabled, matching lab, and an unexpired end", () => {
  const s = examOn(1000);
  assert.equal(isExamActive(s, "08", 1001), true);
  assert.equal(isExamActive(s, "09", 1001), false);
  assert.equal(isExamActive({ ...s, enabled: false }, "08", 1001), false);
  assert.equal(isExamActive(s, "08", s.endsAt), false);
  assert.equal(isExamActive(null, "08", 1001), false);
});

await test("formatKinds reports kinds, never contents", () => {
  assert.deepEqual(formatKinds(["text/plain", "text/html", "image/png", "text/uri-list", "application/x-weird"]), [
    "files",
    "html",
    "image",
    "other",
    "text",
  ]);
});

await test("starting exam mode locks quit, notifies, and logs once", async () => {
  const t = setup();
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  await t.ctl.refresh();
  assert.equal(t.ctl.isActive(), true);
  assert.equal(t.lock.value, true);
  assert.equal(t.log.filter((r) => r.eventType === "exam_mode_started").length, 1);
  assert.equal(t.tray.length, 1);
});

await test("tick clears a non-empty clipboard and leaves an empty one alone", async () => {
  const t = setup({ formats: ["text/plain"] });
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  t.ctl.tick();
  assert.equal(t.clip.clears, 1);
  t.ctl.tick(); // clipboard now empty
  assert.equal(t.clip.clears, 1);
});

await test("tick does nothing when exam mode is off", async () => {
  const t = setup({ formats: ["text/plain"] });
  await t.ctl.refresh();
  t.ctl.tick();
  assert.equal(t.clip.clears, 0);
});

await test("an asynchronous clipboard (Electron 44) is cleared the same way, one question at a time", async () => {
  const t = setup({ formats: ["text/plain"] });
  let asked = 0;
  // Swap in an async answer: the controller only knows the ClipboardLike interface.
  const asyncClip = { formats: ["text/plain"], clears: 0 };
  const ctl = createExamModeController({
    getComlabId: () => "08",
    getState: async () => examOn(t.clock.t),
    getSession: () => ({ userId: "stu@x.ph" }),
    clipboard: {
      availableFormats: async () => {
        asked += 1;
        return asyncClip.formats;
      },
      clear: () => {
        asyncClip.clears += 1;
        asyncClip.formats = [];
      },
    },
    logStructured: () => {},
    notifyTray: () => {},
    setQuitLocked: () => {},
    now: () => t.clock.t,
    auditEveryMs: 60_000,
    autoStart: false,
  });
  await ctl.refresh();
  const before = asked;
  ctl.tick();
  ctl.tick(); // still waiting for the answer to the first tick: not asked again
  assert.equal(asked - before, 1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asyncClip.clears, 1, "the filled clipboard was cleared");
  asyncClip.formats = ["image/png"]; // the student copies again
  ctl.tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asyncClip.clears, 2, "cleared again");
  ctl.tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asyncClip.clears, 2, "an empty clipboard is left alone");
  ctl.stop();
});

await test("blocked-clipboard audit rows are rate limited and counted", async () => {
  const t = setup();
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();

  const copy = (kind) => {
    t.clip.formats = [kind];
    t.ctl.tick();
  };
  copy("text/plain"); // first block logs immediately
  const blockedRows = () => t.log.filter((r) => r.eventType === "exam_clipboard_blocked");
  assert.equal(blockedRows().length, 1);

  t.clock.t += 5_000;
  copy("text/plain");
  copy("image/png");
  t.clock.t += 10_000;
  copy("text/plain");
  assert.equal(blockedRows().length, 1, "no new row inside the rate-limit window");

  t.clock.t += 60_000;
  copy("text/plain");
  assert.equal(blockedRows().length, 2);
  const second = JSON.parse(blockedRows()[1].detail);
  assert.equal(second.count, 4);
  assert.deepEqual(second.kinds, ["image", "text"]);
});

await test("audit rows never contain clipboard contents", async () => {
  const t = setup({ formats: ["text/plain"] });
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  t.ctl.tick();
  for (const row of t.log) {
    assert.doesNotMatch(JSON.stringify(row), /secret|password/i);
  }
});

await test("exam mode ends when the cloud turns it off, flushing pending blocks", async () => {
  const t = setup();
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  t.clip.formats = ["text/plain"];
  t.ctl.tick();
  t.clock.t += 1_000;
  t.clip.formats = ["text/plain"];
  t.ctl.tick(); // counted but inside the window
  t.setState({ ...examOn(t.clock.t), enabled: false });
  await t.ctl.refresh();
  assert.equal(t.ctl.isActive(), false);
  assert.equal(t.lock.value, false);
  const blocked = t.log.filter((r) => r.eventType === "exam_clipboard_blocked");
  assert.equal(blocked.length, 2, "pending count flushed on end");
  assert.equal(t.log.at(-1).eventType, "exam_mode_ended");
});

await test("an expired end time unlocks even if the cloud is unreachable", async () => {
  const t = setup({ formats: ["text/plain"] });
  const state = examOn(t.clock.t, 10);
  t.setState(state);
  await t.ctl.refresh();
  assert.equal(t.ctl.isActive(), true);
  t.flags.failLookup = true;
  t.clock.t = state.endsAt + 1;
  t.ctl.tick();
  assert.equal(t.ctl.isActive(), false);
  assert.equal(t.lock.value, false);
  assert.equal(t.clip.clears, 0, "does not clear after expiry");
});

await test("a failing lookup keeps the lock until the last known end time", async () => {
  const t = setup({ formats: ["text/plain"] });
  const state = examOn(t.clock.t, 10);
  t.setState(state);
  await t.ctl.refresh();
  t.flags.failLookup = true;
  t.clock.t += 5 * 60_000; // still before endsAt
  await t.ctl.refresh();
  assert.equal(t.ctl.isActive(), true);
  t.ctl.tick();
  assert.equal(t.clip.clears, 1);
});

await test("stop() releases the quit lock", async () => {
  const t = setup();
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  assert.equal(t.lock.value, true);
  t.ctl.stop();
  assert.equal(t.lock.value, false);
});

await test("onActiveChange fires once on start and once on end, and on stop()", async () => {
  const t = setup();
  t.setState(examOn(t.clock.t));
  await t.ctl.refresh();
  await t.ctl.refresh();
  assert.deepEqual(t.active.calls, [true]);
  t.setState({ ...examOn(t.clock.t), enabled: false });
  await t.ctl.refresh();
  assert.deepEqual(t.active.calls, [true, false]);

  const u = setup();
  u.setState(examOn(u.clock.t));
  await u.ctl.refresh();
  u.ctl.stop();
  assert.deepEqual(u.active.calls, [true, false], "stopping mid-exam restores outside state");
});

await test("exam mode for another lab does not affect this machine", async () => {
  const t = setup({ formats: ["text/plain"] });
  t.setState({ ...examOn(t.clock.t), comlabId: "09" });
  await t.ctl.refresh();
  t.ctl.tick();
  assert.equal(t.ctl.isActive(), false);
  assert.equal(t.clip.clears, 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
