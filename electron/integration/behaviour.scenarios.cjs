/**
 * H1, H2, H3, H6, H8 and H9 through the real main process.
 *   node electron/integration/behaviour.scenarios.cjs <scenario> <run-folder>
 */
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { boot, sleep, waitFor, real, REPO } = require("./fakeShell.cjs");

const [scenario, dir] = process.argv.slice(2);

const pythonForSidecar = () => {
  const venv = path.join(REPO, "python-service", ".venv-sidecar", "Scripts", "python.exe");
  return process.env.PCU_TEST_PYTHON || (fs.existsSync(venv) ? venv : "python");
};

function addChromeVisit(ctx, url, unixMs) {
  const folder = path.join(ctx.profile, "Local", "Google", "Chrome", "User Data", "Default");
  fs.mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(path.join(folder, "History"));
  db.exec("CREATE TABLE IF NOT EXISTS urls (id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER)");
  const id = Number(db.prepare("INSERT INTO urls (url) VALUES (?)").run(url).lastInsertRowid);
  db.prepare("INSERT INTO visits (url, visit_time) VALUES (?, ?)").run(id, (unixMs + 11644473600000) * 1000);
  db.close();
}
const count = (ctx, type) => ctx.audit().filter((r) => r.eventType === type).length;
const ready = (ctx) => waitFor(() => ctx.store().get("stationManaged") === true, 5000);

const scenarios = {
  gate: async () => {
    const ctx = boot({ dir });
    ctx.cloud.gate = true;
    await ready(ctx);
    await waitFor(() => ctx.log.window.includes("setKiosk(true)"), 3000);
    const r = { atStart: ctx.log.window.slice() };
    ctx.log.window.length = 0;
    await ctx.call("window:minimize");
    const close = { prevented: false, preventDefault() { this.prevented = true; } };
    ctx.win._emit("close", close);
    r.titleBar = { minimized: ctx.win.isMinimized(), closePrevented: close.prevented };
    r.quitPrevented = ctx.fireQuit().prevented;
    ctx.win._state.minimized = true; // Win+D, or anything else outside Runa's own controls
    r.restoredMs = await waitFor(() => !ctx.win.isMinimized(), 3000);
    ctx.log.window.length = 0;
    ctx.cloud.online = false;
    ctx.clock.offset += 181_000;
    r.openedMs = await waitFor(() => ctx.log.window.includes("setKiosk(false)"), 3000);
    await sleep(1200);
    r.failOpenRows = count(ctx, "gate_fail_open");
    ctx.log.window.length = 0;
    ctx.cloud.online = true;
    await ctx.call("auth:config");
    r.relockedMs = await waitFor(() => ctx.log.window.includes("setKiosk(true)"), 3000);
    ctx.log.window.length = 0;
    await ctx.signInStudent("frank@pcu.edu.ph");
    await sleep(200);
    r.afterSignIn = ctx.log.window.slice();
    return r;
  },

  blocklist: async () => {
    const ctx = boot({ dir });
    await ready(ctx);
    await ctx.signInAdmin("it.admin@pcu.edu.ph");
    const r = {};
    for (const [mode, domain] of [["429", "busy.example"], ["refused", "refused.example"], ["neterr", "reset.example"], [undefined, "good.example"]]) {
      if (mode) ctx.cloud.force.upsert_blocked_domain = mode;
      else delete ctx.cloud.force.upsert_blocked_domain;
      const p = await ctx.call("agent:propose", { action: { type: "enforce_blocklist", payload: { domain, reason: "fixture", source: "fixture" }, confidence: 0.85, rationale: "fixture", requiresApproval: true } });
      const a = await ctx.call("agent:approve", { id: p.value?.request?.id });
      r[mode || "success"] = {
        ok: a.value?.result?.ok, status: a.value?.result?.status, message: a.value?.result?.message,
        inCloud: ctx.cloud.blocked.includes(domain),
        cached: (ctx.store().get("blockedDomains") || []).includes(domain),
        lastEvent: ctx.audit().filter((x) => /action_(executed|hard_failed)/.test(x.eventType)).slice(-1)[0]?.eventType,
      };
    }
    return r;
  },

  settings: async () => {
    const ctx = boot({ dir });
    await ready(ctx);
    const before = ctx.store().get("settings");
    const set = await ctx.call("settings:set", { kioskMode: !before.kioskMode, autoStart: !before.autoStart, lockUntilSignIn: !before.lockUntilSignIn });
    return { before, after: set.value };
  },

  messages: async () => {
    const ctx = boot({ dir });
    await ready(ctx);
    await ctx.signInAdmin("it.admin@pcu.edu.ph");
    for (const op of ["station_list", "station_set", "station_clear", "station_delete", "class_upsert", "roster_list", "roster_replace", "consent_get"]) ctx.cloud.force[op] = "429";
    const r = {};
    const host = require("os").hostname();
    await Promise.all([
      ["station:list"], ["station:set", { hostname: host, comlabId: "08", workstationLabel: "PC-02" }], ["station:clear", host], ["station:delete", host],
      ["classes:upsert", { courseCode: "X" }], ["roster:list", 1], ["roster:replace", 1, []], ["consent:get", "v1"],
    ].map(async ([c, ...a]) => { r[c] = (await ctx.call(c, ...a)).error; }));
    return r;
  },

  startup: async () => {
    const python = pythonForSidecar();
    const ctx = boot({ dir, sidecar: python });
    const log = path.join(ctx.userData, "startup-timings.log");
    await waitFor(() => fs.existsSync(log) && /sidecar_(ready|not_ready)/.test(fs.readFileSync(log, "utf8")), 60_000);
    const text = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    ctx.stopSidecar();
    return { stages: text.trim().split("\n").map((l) => l.split(" ")[1]), raw: text };
  },

  history: async () => {
    const python = pythonForSidecar();
    const ctx = boot({ dir, sidecar: python });
    await ready(ctx);
    const up = await waitFor(async () => {
      try {
        return (await real.fetch(`http://127.0.0.1:${process.env.FLASK_PORT}/health`, { headers: ctx.sidecarHeaders() })).ok;
      } catch {
        return false;
      }
    }, 60_000);
    if (up === null) return { skipped: "the sidecar did not start; install python-service/requirements-sidecar.txt" };
    const r = {};
    ctx.cloud.blocked = ["blocked.example"];
    addChromeVisit(ctx, "https://blocked.example/before-sign-in", Date.now() - 60_000);
    await ctx.signInStudent("carol@pcu.edu.ph");
    await sleep(4000); // about two scaled 15 s passes
    r.preSignIn = { kills: ctx.log.kills.length, rows: count(ctx, "browser_policy_enforcement") };
    addChromeVisit(ctx, "https://blocked.example/first", Date.now());
    await waitFor(() => ctx.log.kills.length >= 1, 8000);
    r.first = { kills: ctx.log.kills.length, killArgs: ctx.log.kills[0], rows: count(ctx, "browser_policy_enforcement") };
    await sleep(4000);
    r.sameVisit = { kills: ctx.log.kills.length };
    addChromeVisit(ctx, "https://blocked.example/second", Date.now());
    await waitFor(() => ctx.log.kills.length >= 2, 8000);
    r.repeat = { kills: ctx.log.kills.length, rows: count(ctx, "browser_policy_enforcement") };
    const row = ctx.audit().filter((x) => x.eventType === "browser_policy_enforcement").slice(-1)[0];
    r.row = row && { actor: row.actorUserId, detail: row.detail };
    await ctx.call("session:clear");
    const before = ctx.log.kills.length;
    await ctx.signInStudent("dave@pcu.edu.ph");
    await sleep(4000);
    r.nextStudent = { newKills: ctx.log.kills.length - before };
    ctx.stopSidecar();
    return r;
  },
};

(async () => {
  const result = await scenarios[scenario]();
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
  process.exit(0);
})().catch((e) => {
  process.stdout.write(`RESULT ${JSON.stringify({ harnessError: String(e && e.stack) })}\n`);
  process.exit(1);
});
