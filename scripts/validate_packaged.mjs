/**
 * Validates a build on a development PC with no cloud at all, through the app's real preload API. The
 * release refuses the switches this needs, so it runs on the test build: the same code, built beside it
 * (scripts/build_release.mjs). The release itself is checked by validate_production.mjs.
 *
 *   node --no-warnings scripts/validate_packaged.mjs "release/harness-<version>/win-unpacked/PCU Lab Portal.exe"
 *
 * Isolation, all of it checked before any test data is written:
 *  - a local proxy refuses and records every outbound attempt, so nothing reaches AWS or Supabase;
 *  - a placeholder RUNA_API_KEY overrides the packaged key, so a leaked request would be rejected anyway;
 *  - --user-data-dir keeps all data in a throwaway folder (and keys the single-instance lock there);
 *  - the sidecar's LOCALAPPDATA and APPDATA point at a throwaway browser profile.
 * The app is driven through its real preload API over the Chromium debugging port. Opens a normal window
 * for a few minutes. Test data only; this is not a laboratory or live-cloud test.
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const require = createRequire(import.meta.url);
const { sealRow } = require(path.resolve("dist-electron/electron/auditChain.js"));
import { mainProcesses } from "./packaged_driver.mjs";

const exe = path.resolve(process.argv[2] ?? "");
if (!existsSync(exe)) throw new Error("usage: validate_packaged.mjs <path to the test build's exe>");
const appDir = path.dirname(exe);

const work = mkdtempSync(path.join(os.tmpdir(), "runa-rc-"));
const userData = path.join(work, "userData");
const config = path.join(userData, "config.json");
const local = path.join(work, "profile", "Local");
const roaming = path.join(work, "profile", "Roaming");
mkdirSync(local, { recursive: true });
mkdirSync(roaming, { recursive: true });
const debugPort = 19000 + (process.pid % 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (group, name, ok, detail = "") => {
  results.push({ group, name, ok: !!ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  [${group}] ${name}${detail ? `  (${detail})` : ""}`);
};
const until = async (fn, ms, every = 250) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* not yet */ }
    await sleep(every);
  }
  return null;
};

// ── recording proxy: nothing passes through it ──
const attempts = [];
const proxy = http.createServer((req, res) => {
  attempts.push(new URL(req.url, "http://x").hostname);
  res.writeHead(502);
  res.end();
});
proxy.on("connect", (req, socket) => {
  attempts.push(req.url.split(":")[0]);
  socket.end("HTTP/1.1 502 Refused\r\n\r\n");
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const proxyPort = proxy.address().port;

const args = [`--user-data-dir=${userData}`, `--proxy-server=http://127.0.0.1:${proxyPort}`, `--remote-debugging-port=${debugPort}`];
const env = {
  ...process.env,
  RUNA_API_KEY: "placeholder-not-a-real-key",
  AI_LAMBDA_URL: "http://127.0.0.1:9/",
  LOCALAPPDATA: local,
  APPDATA: roaming,
};
delete env.NODE_ENV;
delete env.ELECTRON_RUN_AS_NODE;
const launch = () => {
  const started = Date.now();
  const child = spawn(exe, args, { cwd: work, env, stdio: "ignore" });
  const done = new Promise((resolve) => child.on("exit", (code) => resolve({ code, ms: Date.now() - started })));
  return { child, done };
};

// ── debugging-port client ──
let ws;
let nextId = 1;
const pending = new Map();
async function connect() {
  const page = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    return list.find((t) => t.type === "page" && /index\.html/.test(t.url));
  }, 90_000, 500);
  if (!page) return false;
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  };
  return true;
}
function evaluate(expression) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out: ${expression.slice(0, 60)}`)), 30_000);
    pending.set(id, (d) => { clearTimeout(t); resolve(d.result?.result?.value); });
  });
}
/** Calls the real preload API; a refusal comes back as { error }. */
const api = (call) => evaluate(`(async () => { try { return { value: await window.electronAPI.${call} }; } catch (e) { return { error: String(e.message).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "") }; } })()`);

// ── the stored data, as the app keeps it ──
const read = () => JSON.parse(readFileSync(config, "utf8"));
/**
 * The running app also read-modify-writes this file (heartbeats, audit rows), so a write that lands between
 * its read and its write is lost. Re-apply until the changed keys are still there a moment later.
 */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const write = (mutate) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = read();
    const c = structuredClone(before);
    mutate(c);
    const keys = Object.keys(c).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(before[k]));
    writeFileSync(config, JSON.stringify(c));
    pause(300);
    const now = read();
    if (keys.every((k) => JSON.stringify(now[k]) === JSON.stringify(c[k]))) return;
  }
  throw new Error("the app kept overwriting the test's change to config.json");
};
const sessionFor = (userId, role) => ({ userId, role, displayName: userId.split("@")[0], token: "placeholder", expiresAt: Date.now() + 3_600_000 });
const WS = "PC-TEST@08";
function chain(n, actor = (i) => (i % 2 ? "alice@test.invalid" : "bob@test.invalid")) {
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push(sealRow({ id: i, createdAt: Date.now() - (n - i) * 1000, eventType: "assistant_query", eventDescription: "", threatLevel: "low", actorUserId: actor(i), actorRole: "student", detail: "{}", riskTier: "low", workstationId: WS }, rows[rows.length - 1]));
  }
  return rows;
}
const queueRow = (id, requesterId, status = "pending") => ({ id, createdAt: Date.now(), requesterId, requesterRole: "student", action: { type: "lock_cluster", payload: {}, confidence: 0.9 }, riskTier: "high", status, comments: [] });
const attendanceRow = (email, classId) => ({ id: `${email}-${classId}`, studentEmail: email, comlabId: "08", workstationLabel: "PC-01", classId, timeIn: new Date().toISOString(), timeOut: null, synced: true });

/** Name and size of every file in the running app's unpacked folder. */
function snapshot(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(`${path.relative(dir, p)}:${statSync(p).size}`);
    }
  };
  walk(dir);
  return { count: out.length, hash: createHash("sha256").update(out.sort().join("\n")).digest("hex") };
}
const running = () => {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${path.basename(userData)}*' -or $_.Name -eq 'service.exe' } | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)|$($_.ExecutablePath)" }`;
  return execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [pid, parent, name, file] = l.split("|");
    return { pid, parent, name, file };
  });
};

// ── fake browser profile for the sidecar ──
{
  const dir = path.join(local, "Google", "Chrome", "User Data", "Default");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "History"));
  db.exec("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER)");
  const now = Date.now();
  for (const [i, url, at] of [[1, "https://gate.example/old", now - 3_600_000], [2, "https://gate.example/new", now + 5_000]]) {
    db.prepare("INSERT INTO urls VALUES (?, ?)").run(i, url);
    db.prepare("INSERT INTO visits VALUES (?, ?, ?)").run(i, i, (at + 11644473600000) * 1000);
  }
  db.close();
  globalThis.visitBound = now;
}

const realAppData = path.join(process.env.APPDATA ?? "", "pcu-lab-portal", "config.json");
const realBefore = existsSync(realAppData) ? statSync(realAppData).mtimeMs : null;
const first = launch();
let exitInfo = null;
first.done.then((r) => { exitInfo = r; });

async function main() {
  // ── isolation must hold before anything else ──
  const up = await connect();
  check("isolation", "the packaged exe started and its real preload API is reachable", up);
  if (!up) return;
  const stored = await until(() => existsSync(config), 30_000);
  check("isolation", "all app data is in the throwaway folder", stored);
  if (!stored) return;
  const version = (await api("app.version()")).value ?? (await evaluate("window.electronAPI.app?.getVersion?.()"));
  console.log(`  app version: ${version}`);

  // ── startup and sidecar ──
  const health = await until(async () => {
    const r = await api(`python.call("/health", undefined, { method: "GET", timeoutMs: 4000 })`);
    return r.value?.ok ? r.value.data : null;
  }, 60_000, 500);
  check("sidecar", "the packaged sidecar started and answers", !!health);
  check("sidecar", "both models report loaded", health?.models?.url?.loaded === true && health?.models?.behavioral?.loaded === true);
  const built = JSON.parse(readFileSync(path.join(appDir, "resources", "python-service", "service", "BUILD_INFO.json"), "utf8"));
  check("sidecar", "the running sidecar names the packaged build", health?.build?.sourceFingerprint === built.sourceFingerprint, built.sourceFingerprint.slice(0, 12));
  const bound = globalThis.visitBound;
  const hit = (await api(`python.call("/enforcement/chrome-policy-check", { blockedDomains: ["gate.example"], sinceMs: ${bound} }, { method: "POST", timeoutMs: 8000 })`)).value?.data;
  check("sidecar", "session bound: only the visit after sinceMs is reported", hit?.violations?.length === 1 && hit.violations[0].url.endsWith("/new"), JSON.stringify(hit?.violations?.map((v) => v.url)));
  check("sidecar", "visitedAtMs is returned", hit?.violations?.[0]?.visitedAtMs === bound + 5000);
  const later = (await api(`python.call("/enforcement/chrome-policy-check", { blockedDomains: ["gate.example"], sinceMs: ${bound + 5001} }, { method: "POST", timeoutMs: 8000 })`)).value?.data;
  check("sidecar", "nothing is reported past the last hit", later?.violations?.length === 0);
  const badge = await until(() => evaluate(`document.body.innerText.match(/Security service[^\\n]*/)?.[0]`), 20_000);
  console.log(`  badge text on the sign-in screen: ${badge ?? "not shown on this screen"}`);

  // ── privacy ──
  write((c) => {
    c.session = null;
    c.auditLog = chain(6);
    c.attendanceSessions = [attendanceRow("alice@test.invalid", 1), attendanceRow("bob@test.invalid", 2)];
    c.approvalsQueue = [queueRow("r-alice", "alice@test.invalid"), queueRow("r-bob", "bob@test.invalid")];
  });
  const SIGN_IN = "Sign in to view these records.";
  const NOT_PERMITTED = "You do not have permission to view these records.";
  const refused = async (group, label, call, message) => {
    const r = await api(call);
    check(group, label, r.error === message && !/alice|bob/.test(JSON.stringify(r.value ?? "")), r.error ?? JSON.stringify(r.value)?.slice(0, 60));
  };
  await refused("privacy", "no session: audit refused", "audit.list(200)", SIGN_IN);
  await refused("privacy", "no session: attendance refused", `attendance.list("08", 300)`, SIGN_IN);
  await refused("privacy", "no session: agent list-all refused", "agent.listAll()", SIGN_IN);
  await refused("privacy", "no session: agent list-pending refused", "agent.listPending()", SIGN_IN);
  await refused("privacy", "no session: agent history refused", "agent.listHistory(50)", SIGN_IN);
  await refused("privacy", "no session: integrity check refused", "audit.verifyIntegrity()", SIGN_IN);

  write((c) => { c.session = { ...sessionFor("alice@test.invalid", "student"), expiresAt: Date.now() - 1000 }; });
  await refused("privacy", "expired session: audit refused", "audit.list(200)", SIGN_IN);

  write((c) => { c.session = sessionFor("bob@test.invalid", "student"); });
  const bobAudit = (await api("audit.list(200)")).value ?? [];
  check("privacy", "student: sees only their own audit rows", bobAudit.length > 0 && bobAudit.every((r) => r.actorUserId === "bob@test.invalid"), `${bobAudit.length} rows`);
  const bobQueue = (await api("agent.listAll()")).value ?? [];
  check("privacy", "student: sees only their own requests", bobQueue.length === 1 && bobQueue[0].id === "r-bob");
  await refused("privacy", "student: attendance listing refused", `attendance.list("08", 300)`, NOT_PERMITTED);
  await refused("privacy", "student: integrity check refused", "audit.verifyIntegrity()", NOT_PERMITTED);

  write((c) => { c.session = sessionFor("prof@test.invalid", "professor"); });
  const profAudit = (await api("audit.list(200)")).value;
  check("privacy", "professor: no raw audit rows", Array.isArray(profAudit) && profAudit.length === 0);
  const profAtt = await api(`attendance.list("08", 300, { classId: 2 })`);
  check("privacy", "professor: cloud unreachable gives an error, not another class's cached rows", !!profAtt.error && !/alice|bob/.test(JSON.stringify(profAtt)), profAtt.error);
  const profQueue = (await api("agent.listAll()")).value ?? [];
  check("privacy", "professor: no one else's requests", profQueue.length === 0);

  write((c) => { c.session = sessionFor("it@test.invalid", "admin"); });
  const adminAudit = (await api("audit.list(200)")).value ?? [];
  check("privacy", "administrator: all audit rows", adminAudit.some((r) => r.actorUserId === "alice@test.invalid") && adminAudit.some((r) => r.actorUserId === "bob@test.invalid"), `${adminAudit.length} rows`);
  const adminAtt = (await api(`attendance.list("08", 300)`)).value ?? [];
  check("privacy", "administrator: attendance with the cloud down comes from the local fallback", adminAtt.length === 2);
  const adminQueue = (await api("agent.listAll()")).value ?? [];
  check("privacy", "administrator: all requests", adminQueue.length === 2);

  // ── audit integrity (administrator session, real verifier) ──
  const verify = async () => (await api("audit.verifyIntegrity()")).value;
  const withLog = async (rows) => { write((c) => { c.auditLog = rows; }); return verify(); };
  let v = await withLog(chain(6));
  check("audit", "a valid chain verifies", v?.ok === true, `${v?.rowsChecked} rows`);
  let rows = chain(6);
  rows[2].detail = '{"edited":true}';
  v = await withLog(rows);
  check("audit", "a modified row is rejected", v?.ok === false, v?.reason);
  rows = chain(6);
  delete rows[2].rowHash;
  v = await withLog(rows);
  check("audit", "a missing hash is rejected", v?.ok === false, v?.reason);
  rows = chain(6);
  rows[2].detail = '{"edited":true}';
  delete rows[2].rowHash;
  delete rows[2].prevHash;
  v = await withLog(rows);
  check("audit", "a modified row with its hashes removed is rejected", v?.ok === false, v?.reason);
  v = await withLog(chain(30).slice(5));
  check("audit", "oldest rows removed from a short log are rejected", v?.ok === false, v?.reason);
  v = await withLog(chain(520).slice(-500));
  check("audit", "a full 500-row retained window verifies", v?.ok === true, `${v?.rowsChecked} rows`);
  const appended = read().auditLog.length;
  check("audit", "the log stays at the 500-row boundary after another real write", appended === 500, `${appended} rows`);
  rows = chain(10);
  rows[4].detail = '{"edited":true}';
  for (let i = 4; i < rows.length; i++) sealRow(rows[i], rows[i - 1]);
  v = await withLog(rows);
  check("audit", "KNOWN LIMIT still holds: a recomputed rewrite verifies", v?.ok === true);

  // ── second launch ──
  write((c) => {
    c.session = sessionFor("gina@test.invalid", "student");
    c.attendanceSessions = [attendanceRow("gina@test.invalid", 1)];
    c.auditLog = chain(4);
  });
  await api("window.minimize()");
  await sleep(800);
  const hidden = await evaluate("document.visibilityState");
  const beforeFiles = snapshot(appDir);
  const beforeCfg = read();
  const events = (c) => (c.auditLog ?? []).map((r) => r.eventType).filter((t) => t !== "presence_heartbeat");
  const second = launch();
  const secondResult = await until(() => second.done, 120_000) ?? { code: "still running" };
  // Looked for at once: on a desktop in use, another window can take the foreground back seconds later.
  const shown = await until(async () => (await evaluate("document.visibilityState")) === "visible", 5_000, 100);
  await sleep(1500);
  const afterCfg = read();
  const afterFiles = snapshot(appDir);
  check("second launch", "the second exe exited cleanly", secondResult.code === 0, `exit ${secondResult.code} after ${secondResult.ms} ms`);
  check("second launch", "the session survived", afterCfg.session?.userId === "gina@test.invalid");
  check("second launch", "attendance was not checked out", afterCfg.attendanceSessions?.[0]?.timeOut === null);
  check("second launch", "no logout or session-ended row", JSON.stringify(events(afterCfg)) === JSON.stringify(events(beforeCfg)));
  check("second launch", "no file of the running app was removed or changed", afterFiles.hash === beforeFiles.hash, `${afterFiles.count} files`);
  check("second launch", "the primary still answers through its real API", (await api("audit.list(1)")).value !== undefined);
  check("second launch", "the minimized window came back", hidden === "hidden" && !!shown, `${hidden} -> ${shown ? "visible" : "still hidden after 5 s"}`);
  check("second launch", "still one primary process", mainProcesses(appDir).length === 1);

  // At the same instant: nothing sits in front of the app's own lock any more.
  const rapid = [launch(), launch(), launch()];
  const rapidResults = await Promise.all(rapid.map((l) => l.done));
  await sleep(1500);
  const afterRapid = read();
  check("second launch", "three simultaneous launches all exit cleanly", rapidResults.every((r) => r.code === 0), rapidResults.map((r) => `exit ${r.code}/${r.ms}ms`).join(", "));
  check("second launch", "the session and attendance survive simultaneous launches", afterRapid.session?.userId === "gina@test.invalid" && afterRapid.attendanceSessions?.[0]?.timeOut === null);
  check("second launch", "the running app's files survive simultaneous launches", snapshot(appDir).hash === beforeFiles.hash);

  // ── real exit ──
  void api("window.close()").catch(() => {});
  const ended = await until(() => exitInfo, 30_000, 500);
  await sleep(1500);
  const finalCfg = read();
  check("exit", "closing the app ends the process", ended?.code === 0, `exit ${ended?.code}`);
  check("exit", "a real exit signs out", finalCfg.session === null);
  check("exit", "a real exit closes attendance", !!finalCfg.attendanceSessions?.[0]?.timeOut);
  check("exit", "a real exit writes the logout row", (finalCfg.auditLog ?? []).some((r) => r.eventType === "logout"));
  check("exit", "the sidecar stopped with the app", !running().some((p) => p.name === "service.exe" && (p.file ?? "").startsWith(appDir)));

  const log = existsSync(path.join(userData, "startup-timings.log")) ? readFileSync(path.join(userData, "startup-timings.log"), "utf8") : "";
  console.log(`\n  startup-timings.log (development PC, not a lab result):\n${log.trim().split("\n").map((l) => `    ${l}`).join("\n")}`);
  check("startup log", "written, with no personal data", log.includes("window_created") && log.includes("sidecar_ready") && !log.includes("@") && !new RegExp(os.hostname(), "i").test(log));
  check("startup log", "exactly one main_loaded line, despite four extra launches", log.match(/main_loaded/g)?.length === 1);
}

try {
  await main();
} catch (e) {
  check("harness", "the validation ran to completion", false, String(e?.message ?? e));
}
for (const p of (() => { try { return running(); } catch { return []; } })()) {
  if ((p.file ?? "").startsWith(appDir)) {
    try { execFileSync("taskkill", ["/PID", p.pid, "/T", "/F"], { stdio: "ignore" }); } catch { /* already gone */ }
  }
}
proxy.close();
const realAfter = existsSync(realAppData) ? statSync(realAppData).mtimeMs : null;
check("isolation", "this PC's real Runa data was not touched", realBefore === realAfter);
const hosts = [...new Set(attempts)];
console.log(`  every outbound attempt was refused at the local proxy: ${attempts.length} attempts to ${hosts.length} host(s)`);
const passed = results.filter((r) => r.ok).length;
const failedCount = results.length - passed;
console.log(`\n${passed} passed, ${failedCount} failed`);
writeFileSync(path.join(path.dirname(appDir), "packaged-validation.json"), JSON.stringify({ exe: path.basename(exe), at: new Date().toISOString(), passed, failed: failedCount, outboundAttempts: attempts.length, results }, null, 2));
await sleep(500);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit(failedCount > 0 ? 1 : 0);
