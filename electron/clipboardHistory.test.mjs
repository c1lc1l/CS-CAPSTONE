/**
 *   npm run build:electron && node electron/clipboardHistory.test.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseRegQuery, readBackup, disableClipboardHistory, restoreClipboardHistory } = require(
  "../dist-electron/electron/enforcement/clipboardHistory.js",
);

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

/** A fake reg.exe over a one-value registry. `current` is a number or undefined (absent). */
function fakeReg(current, { failWrites = false } = {}) {
  const state = { value: current, calls: [] };
  const exec = async (args) => {
    state.calls.push(args.join(" "));
    const [cmd] = args;
    if (cmd === "query") {
      return state.value === undefined
        ? { ok: false, stdout: "ERROR: The system was unable to find the specified registry key or value." }
        : { ok: true, stdout: `\nHKEY_CURRENT_USER\Software\Microsoft\Clipboard\n    EnableClipboardHistory    REG_DWORD    0x${state.value.toString(16)}\n` };
    }
    if (failWrites) return { ok: false, stdout: "" };
    if (cmd === "add") state.value = Number(args[args.indexOf("/d") + 1]);
    if (cmd === "delete") state.value = undefined;
    return { ok: true, stdout: "" };
  };
  return { state, exec };
}

console.log("clipboardHistory");

await test("parseRegQuery reads the DWORD and returns null when absent", () => {
  assert.equal(parseRegQuery("    EnableClipboardHistory    REG_DWORD    0x1"), 1);
  assert.equal(parseRegQuery("    EnableClipboardHistory    REG_DWORD    0x0"), 0);
  assert.equal(parseRegQuery("ERROR: not found"), null);
});

await test("history that was ON is turned off, then restored to ON", async () => {
  const { state, exec } = fakeReg(1);
  const { backup, result } = await disableClipboardHistory(exec);
  assert.deepEqual(backup, { hadValue: true, value: 1 });
  assert.equal(result.ok, true);
  assert.equal(state.value, 0);
  assert.equal((await restoreClipboardHistory(exec, backup)).ok, true);
  assert.equal(state.value, 1);
});

await test("history that the user had turned OFF stays off after restore", async () => {
  const { state, exec } = fakeReg(0);
  const { backup } = await disableClipboardHistory(exec);
  await restoreClipboardHistory(exec, backup);
  assert.equal(state.value, 0);
});

await test("a value that never existed is deleted again, not left as 0", async () => {
  const { state, exec } = fakeReg(undefined);
  const { backup } = await disableClipboardHistory(exec);
  assert.deepEqual(backup, { hadValue: false, value: 1 });
  assert.equal(state.value, 0);
  await restoreClipboardHistory(exec, backup);
  assert.equal(state.value, undefined);
});

await test("a failed write is reported, never claimed as success", async () => {
  const { exec } = fakeReg(1, { failWrites: true });
  const { result } = await disableClipboardHistory(exec);
  assert.equal(result.ok, false);
  assert.match(result.detail, /Win\+V may still work/);
  assert.equal((await restoreClipboardHistory(exec, { hadValue: true, value: 1 })).ok, false);
});

await test("readBackup treats an unreadable key as absent", async () => {
  const exec = async () => ({ ok: false, stdout: "" });
  assert.deepEqual(await readBackup(exec), { hadValue: false, value: 1 });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
