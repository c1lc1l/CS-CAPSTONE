/** What the packaged validators share: checks, waiting, and driving the app over its debugging port. */

import { execFileSync, spawn } from "node:child_process";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const results = [];
export function check(group, name, ok, detail = "") {
  results.push({ group, name, ok: !!ok, detail: String(detail) });
  console.log(`  ${ok ? "PASS" : "FAIL"}  [${group}] ${name}${detail !== "" ? `  (${detail})` : ""}`);
}

export async function until(fn, ms, every = 250) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* not yet */ }
    await sleep(every);
  }
  return null;
}

/** The environment for a child app: never the editor's ELECTRON_RUN_AS_NODE or a development mode. */
export function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  if (!("NODE_ENV" in extra)) delete env.NODE_ENV;
  return env;
}

export function launch(exe, args, env, cwd) {
  const started = Date.now();
  const child = spawn(exe, args, { cwd, env, stdio: "ignore" });
  const done = new Promise((resolve) => {
    child.on("exit", (code, signal) => resolve({ code, signal, ms: Date.now() - started }));
    child.on("error", (e) => resolve({ code: "spawn-error", detail: String(e), ms: Date.now() - started }));
  });
  return { child, done };
}

/** Name, id, parent and path of processes running from under `dir`. */
export function processesUnder(dir) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${dir.replaceAll("'", "''")}*' } | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)|$($_.CommandLine)" }`;
  return execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [pid, parent, name, ...rest] = l.split("|");
    return { pid, parent, name, command: rest.join("|") };
  });
}

/** The app's main process: the one with no Chromium --type switch. */
export const mainProcesses = (dir) => processesUnder(dir).filter((p) => p.name === "PCU Lab Portal.exe" && !/--type=/.test(p.command));

export function killTree(pid) {
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch { /* already gone */ }
}

/** Connects to the app's window; `api` calls its real preload API, and a refusal comes back as { error }. */
export async function attach(port, waitMs = 90_000) {
  const page = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return list.find((t) => t.type === "page" && /index\.html/.test(t.url));
  }, waitMs, 300);
  if (!page) return null;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  };
  const evaluate = (expression) => {
    const id = nextId++;
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timed out: ${expression.slice(0, 70)}`)), 45_000);
      pending.set(id, (d) => { clearTimeout(t); resolve(d.result?.result?.value); });
    });
  };
  const api = (call) => evaluate(`(async () => { try { return { value: await window.electronAPI.${call} }; } catch (e) { return { error: String(e.message).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "") }; } })()`);
  return { evaluate, api, close: () => ws.close() };
}

export function summary() {
  const passed = results.filter((r) => r.ok).length;
  return { passed, failed: results.length - passed };
}
