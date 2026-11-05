/** A packaged Runa refuses every command-line switch; only the test harness build may use three of them. */
import assert from "node:assert/strict";
import { HARNESS_SWITCHES, refusedLaunchArgs, switchName } from "./launchGuard.ts";

const none = () => false;
const refused = (args, allowed = []) => refusedLaunchArgs(args, allowed, none);

// Every spelling Chromium accepts on Windows (the "/" and capitalised forms opened the port when measured).
for (const a of ["--remote-debugging-port=9222", "-remote-debugging-port=9222", "/remote-debugging-port=9222", "--REMOTE-DEBUGGING-PORT=9222", "--remote-debugging-pipe", "--inspect=9229", "--inspect-brk", "--proxy-server=http://x:1", "--user-data-dir=C:\\x", "--host-rules=MAP * 1.2.3.4", "--ignore-certificate-errors", "--disable-web-security", "--load-extension=C:\\x", "--some-future-switch"]) {
  assert.deepEqual(refused([a]), [a], a);
}

// An ordinary launch has no switches, and a plain path is not one.
assert.deepEqual(refused([]), []);
assert.deepEqual(refused(["C:\\Users\\lab\\file.txt"]), []);

// Chromium's parser is asked too, so a spelling this file misses still stops the launch.
assert.deepEqual(refusedLaunchArgs([], [], (n) => n === "remote-debugging-port"), ["remote-debugging-port"]);

// The harness may use exactly its three switches and nothing else.
assert.deepEqual(refused(["--user-data-dir=C:\\t", "--proxy-server=http://127.0.0.1:1", "--remote-debugging-port=19000"], HARNESS_SWITCHES), []);
assert.deepEqual(refused(["--remote-debugging-pipe"], HARNESS_SWITCHES), ["--remote-debugging-pipe"]);
assert.deepEqual(refusedLaunchArgs([], HARNESS_SWITCHES, (n) => n === "remote-debugging-port"), []);

assert.equal(switchName("/Remote-Debugging-Port=1"), "remote-debugging-port");
assert.equal(switchName("C:\\x"), null);
console.log("launch guard: all passed");
