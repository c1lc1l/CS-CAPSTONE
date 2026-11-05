/**
 * The release itself, installed on this PC and attacked. It accepts no switches, so it cannot be isolated
 * the way the test build is:
 *
 *   node --no-warnings scripts/validate_production.mjs "release/rc-<version>/PCU Lab Portal Setup <version>.exe"
 *
 *  - it installs per-user into a throwaway folder and uninstalls afterwards;
 *  - this PC's real %APPDATA%\pcu-lab-portal\config.json is backed up first and restored byte for byte;
 *  - the ordinary launch runs with a placeholder RUNA_API_KEY, so the cloud refuses every request at the
 *    key check, before any data is read or written. Those refusals are the only contact with AWS, and
 *    they prove nothing about the live cloud: this is not a live test.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { check, cleanEnv, killTree, launch, mainProcesses, processesUnder, results, sleep, summary, until } from "./packaged_driver.mjs";

const require = createRequire(import.meta.url);
const installer = path.resolve(process.argv[2] ?? "");
if (!existsSync(installer)) throw new Error("usage: validate_production.mjs <installer exe>");
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const work = mkdtempSync(path.join(os.tmpdir(), "runa-prod-"));
const installDir = path.join(work, "installed");
const exe = path.join(installDir, "PCU Lab Portal.exe");
const realData = path.join(process.env.APPDATA ?? "", "pcu-lab-portal");
const realConfig = path.join(realData, "config.json");
const timings = path.join(realData, "startup-timings.log");
const backup = path.join(work, "config.backup.json");
const hadConfig = existsSync(realConfig);
const configHash = hadConfig ? sha256(realConfig) : null;
const timingsSize = () => (existsSync(timings) ? statSync(timings).size : 0);

const isOpen = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: "127.0.0.1" });
  s.setTimeout(120);
  s.on("connect", () => { s.destroy(); resolve(true); });
  s.on("error", () => resolve(false));
  s.on("timeout", () => { s.destroy(); resolve(false); });
});

/** Runs one launch with hostile arguments, watching the port the whole time. */
async function attempt(args, port, env = cleanEnv({ RUNA_API_KEY: "placeholder-not-a-real-key" })) {
  const before = hadConfig ? statSync(realConfig).mtimeMs : 0;
  const run = launch(exe, args, env, work);
  let opened = false;
  let done = null;
  void run.done.then((r) => { done = r; });
  const t = Date.now();
  while (!done && Date.now() - t < 8_000) {
    if (port && (await isOpen(port))) opened = true;
    else await sleep(20);
  }
  if (!done) killTree(run.child.pid);
  for (let i = 0; i < 25 && port; i++) if (await isOpen(port)) opened = true;
  return { opened, exited: !!done, code: done?.code, ms: done?.ms, untouched: !hadConfig || statSync(realConfig).mtimeMs === before };
}

async function main() {
  // ── install ──
  if (mainProcesses(path.join(process.env.LOCALAPPDATA ?? "", "Programs")).length > 0) throw new Error("close any running PCU Lab Portal first");
  if (hadConfig) copyFileSync(realConfig, backup);
  const elevated = (() => { try { execFileSync("net", ["session"], { stdio: "ignore" }); return true; } catch { return false; } })();
  console.log(`  installer: ${path.basename(installer)}  sha256 ${sha256(installer)}  (shell elevated: ${elevated})`);
  const t0 = Date.now();
  execFileSync(installer, ["/S", `/D=${installDir}`], { stdio: "ignore", env: cleanEnv() });
  const installed = await until(() => existsSync(exe) && existsSync(path.join(installDir, `Uninstall PCU Lab Portal.exe`)), 180_000, 500);
  check("install", "installs per-user with no elevation", !!installed && !elevated, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (!installed) return;

  const { getCurrentFuseWire, FuseV1Options } = require("@electron/fuses");
  const wire = await getCurrentFuseWire(exe);
  const fuse = (n) => wire[FuseV1Options[n]] === 49; // the byte "1"
  check("fuses", "run-as-Node, NODE_OPTIONS and --inspect are off", !fuse("RunAsNode") && !fuse("EnableNodeOptionsEnvironmentVariable") && !fuse("EnableNodeCliInspectArguments"));
  check("fuses", "only the integrity-checked app.asar loads", fuse("EnableEmbeddedAsarIntegrityValidation") && fuse("OnlyLoadAppFromAsar"));

  // ── R-16: every spelling, on the real exe ──
  const port = 29500 + (process.pid % 200);
  const hostile = [
    [`--remote-debugging-port=${port}`, port], [`-remote-debugging-port=${port + 1}`, port + 1], [`/remote-debugging-port=${port + 2}`, port + 2],
    [`--REMOTE-DEBUGGING-PORT=${port + 3}`, port + 3], ["--remote-debugging-port=0", null], ["--remote-debugging-pipe", null],
    [`--inspect=${port + 4}`, port + 4], [`--inspect-brk=${port + 5}`, port + 5], [`--user-data-dir=${path.join(work, "second")}`, null],
    ["--proxy-server=http://127.0.0.1:9", null], ["--host-rules=MAP * 127.0.0.1", null], ["--disable-web-security", null], ["--no-sandbox", null],
  ];
  for (const [arg, p] of hostile) {
    const r = await attempt([arg], p);
    check("debugging refused", arg.split("=")[0], r.exited && r.code === 1 && !r.opened && r.untouched, `exit ${r.code} in ${r.ms} ms, port ${p ?? "n/a"} ${r.opened ? "OPENED" : "never open"}`);
  }
  // Chromium makes the empty folder before main.js runs; what matters is that the app never used it.
  check("debugging refused", "no second app session was created", !existsSync(path.join(work, "second", "config.json")));
  const marker = path.join(work, "ran-as-node");
  const asNode = await attempt(["-e", `require('fs').writeFileSync(${JSON.stringify(marker)},'x')`], null, { ...cleanEnv(), ELECTRON_RUN_AS_NODE: "1" });
  check("debugging refused", "ELECTRON_RUN_AS_NODE does not run code", !existsSync(marker), `exit ${asNode.code}`);

  // The obvious way round the guard: unpack the archive, add the test build's marker, pack it again.
  const asar = require("@electron/asar");
  const asarPath = path.join(installDir, "resources", "app.asar");
  const asarCopy = path.join(work, "app.asar.original");
  const unpacked = path.join(work, "unpacked-asar");
  copyFileSync(asarPath, asarCopy);
  asar.extractAll(asarPath, unpacked);
  const packageJson = path.join(unpacked, "package.json");
  writeFileSync(packageJson, JSON.stringify({ ...JSON.parse(readFileSync(packageJson, "utf8")), runaTestHarness: true }));
  await asar.createPackage(unpacked, asarPath);
  const tampered = await attempt([`--remote-debugging-port=${port + 8}`], port + 8);
  copyFileSync(asarCopy, asarPath);
  check("integrity", "an app.asar repacked with the test marker does not start", tampered.exited && tampered.code !== 0 && !tampered.opened, `exit ${tampered.code}, port ${tampered.opened ? "OPENED" : "never open"}`);

  // ── an ordinary launch, with hostile environment settings that must do nothing ──
  writeFileSync(path.join(installDir, ".env"), "NODE_ENV=development\nRUNA_ALLOW_UNASSIGNED=1\n");
  const inspectPort = port + 6;
  const mark = timingsSize();
  const app = launch(exe, [], cleanEnv({ RUNA_API_KEY: "placeholder-not-a-real-key", NODE_OPTIONS: `--inspect=${inspectPort}`, NODE_ENV: "development" }), work);
  const log = () => (existsSync(timings) ? readFileSync(timings).subarray(mark).toString("utf8") : "");
  const ready = await until(() => /sidecar_ready/.test(log()) && /signin_interactive/.test(log()), 120_000, 500);
  check("ordinary launch", "starts, shows the sign-in screen and the sidecar comes up", !!ready);
  const text = log();
  check("ordinary launch", "both models report loaded", /url_model=true behavioral_model=true/.test(text));
  const built = JSON.parse(readFileSync(path.join(installDir, "resources", "python-service", "service", "BUILD_INFO.json"), "utf8"));
  check("ordinary launch", "the running sidecar is the packaged build", text.includes(`build=${built.sourceFingerprint.slice(0, 12)}`));
  const answer = await until(() => /cloud_first_answer \+\d+ms status=(\d+)/.exec(log())?.[1], 30_000, 500);
  check("ordinary launch", "the cloud refused the placeholder key, so nothing was read or written", answer === "401", `status ${answer}`);
  check("ordinary launch", "NODE_OPTIONS opened no inspector", !(await isOpen(inspectPort)));
  const pids = processesUnder(installDir).filter((p) => p.name === "PCU Lab Portal.exe").map((p) => p.pid);
  const listening = execFileSync("powershell", ["-NoProfile", "-Command", `Get-NetTCPConnection -State Listen -OwningProcess ${pids.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalPort }; exit 0`], { encoding: "utf8" }).trim();
  check("ordinary launch", "the app listens on no port at all", listening === "", listening);
  check("ordinary launch", "one main process", mainProcesses(installDir).length === 1);
  console.log(`\n  startup log (development PC, not a lab result):\n${text.trim().split("\n").map((l) => `    ${l}`).join("\n")}\n`);

  // ── launches against the real exe while it runs ──
  const primary = mainProcesses(installDir)[0]?.pid;
  for (const [label, args] of [["a hostile launch", [`--remote-debugging-port=${port + 7}`]], ["a plain second launch", []]]) {
    const r = launch(exe, args, cleanEnv({ RUNA_API_KEY: "placeholder-not-a-real-key" }), work);
    const f = await Promise.race([r.done, sleep(15_000).then(() => ({ code: "still running" }))]);
    check("running app", `${label} leaves the first one alone`, f.code === (args.length ? 1 : 0) && mainProcesses(installDir)[0]?.pid === primary, `exit ${f.code} in ${f.ms} ms`);
  }
  check("running app", "no debugging endpoint appeared", !(await isOpen(port + 7)));
  for (let round = 0; round < 3; round++) {
    const group = Array.from({ length: 8 }, () => launch(exe, [], cleanEnv({ RUNA_API_KEY: "placeholder-not-a-real-key" }), work));
    const out = await Promise.all(group.map((g) => g.done));
    check("running app", `8 launches at the same instant, round ${round + 1}`, out.every((o) => o.code === 0) && mainProcesses(installDir)[0]?.pid === primary, out.map((o) => o.code).join(","));
  }

  // ── close ──
  execFileSync("taskkill", ["/PID", String(primary)], { stdio: "ignore" });
  const gone = await until(() => processesUnder(installDir).length === 0, 30_000, 500);
  check("exit", "a normal close stops the app and its sidecar", !!gone);
  void app;
}

let failure = null;
try {
  await main();
} catch (e) {
  failure = e;
  check("harness", "the validation ran to completion", false, String(e?.stack ?? e));
}
for (const p of (() => { try { return processesUnder(installDir); } catch { return []; } })()) killTree(p.pid);

const uninstaller = path.join(installDir, "Uninstall PCU Lab Portal.exe");
if (existsSync(uninstaller)) {
  try {
    execFileSync(uninstaller, ["/S", "/KEEP_APP_DATA"], { stdio: "ignore", env: cleanEnv() });
  } catch { /* checked below */ }
  const removed = await until(() => !existsSync(exe), 60_000, 500);
  check("uninstall", "removes the program with no elevation", !!removed);
}
if (hadConfig) {
  copyFileSync(backup, realConfig);
  check("isolation", "this PC's real Runa data is restored byte for byte", sha256(realConfig) === configHash);
} else if (existsSync(realConfig)) {
  rmSync(realConfig);
}
const { passed, failed } = summary();
console.log(`\n${passed} passed, ${failed} failed`);
writeFileSync(path.join(path.dirname(installer), "production-validation.json"), JSON.stringify({ installer: path.basename(installer), sha256: sha256(installer), at: new Date().toISOString(), passed, failed, results }, null, 2));
await sleep(500);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit(failed > 0 || failure ? 1 : 0);
