/**
 * One process per scenario, because main.js keeps module-level state. Prints one JSON result line.
 *   node electron/integration/lifecycle.scenarios.cjs <scenario> <run-folder>
 */
const path = require("path");
const fs = require("fs");
const cp = require("child_process");
const { boot, sleep, waitFor } = require("./fakeShell.cjs");

const [scenario, dir] = process.argv.slice(2);

/** A real second process over the same store, as a second double-click is. */
const secondLaunch = () =>
  new Promise((resolve) => {
    const c = cp.spawn(process.execPath, ["--no-warnings", __filename, "second-process", dir], { stdio: "ignore" });
    c.on("exit", (code) => resolve(code));
  });

const openAttendance = (ctx) => (ctx.store().get("attendanceSessions") || []).filter((r) => !r.timeOut);

async function signedInStudent(ctx) {
  await waitFor(() => ctx.store().get("stationManaged") === true, 5000);
  await ctx.signInStudent("gina@pcu.edu.ph");
  await ctx.call("attendance:checkIn", { studentEmail: "gina@pcu.edu.ph", comlabId: "08", workstationLabel: "PC-01", classId: 1 });
  await sleep(200);
}

const snapshot = (ctx) => ({
  session: ctx.store().get("session")?.userId ?? null,
  openAttendance: openAttendance(ctx).length,
  logoutRows: ctx.audit().filter((r) => r.eventType === "logout" || r.eventType === "session_ended").length,
  auditRows: ctx.audit().length,
});

const scenarios = {
  // Runs instead of a normal scenario: it must leave at the lock and touch nothing.
  "second-process": () => {
    const ctx = boot({ dir, lockGranted: false, ready: false });
    fs.writeFileSync(path.join(dir, "second-process-survived-the-lock"), "1");
    ctx.fireQuit();
    return null;
  },

  "first-launch": async (ctx) => {
    await waitFor(() => ctx.store().get("stationManaged") === true, 5000);
    return { window: !!ctx.win, handlers: ctx.handlers.size > 50, session: ctx.store().get("session"), stored: fs.existsSync(ctx.storeFile) };
  },

  "second-launch-signed-in": async (ctx) => {
    await signedInStudent(ctx);
    const before = snapshot(ctx);
    const bytes = fs.readFileSync(ctx.storeFile, "utf8");
    const code = await secondLaunch();
    return { code, before, after: snapshot(ctx), storeUnchanged: bytes === fs.readFileSync(ctx.storeFile, "utf8") };
  },

  "second-launch-no-session": async (ctx) => {
    await waitFor(() => ctx.store().get("stationManaged") === true, 5000);
    await sleep(200);
    const bytes = fs.readFileSync(ctx.storeFile, "utf8");
    const code = await secondLaunch();
    return { code, session: ctx.store().get("session"), storeUnchanged: bytes === fs.readFileSync(ctx.storeFile, "utf8") };
  },

  "second-launch-minimized": async (ctx) => {
    await signedInStudent(ctx);
    ctx.win.minimize();
    ctx.log.window.length = 0;
    const code = await secondLaunch();
    ctx.emitSecondInstance(); // what real Electron delivers to the primary
    return { code, calls: ctx.log.window.slice(), minimized: ctx.win.isMinimized(), session: ctx.store().get("session")?.userId };
  },

  "normal-sign-out": async (ctx) => {
    await signedInStudent(ctx);
    const r = await ctx.call("session:clear");
    await sleep(200);
    return { result: r.value, ...snapshot(ctx), checkOut: ctx.cloud.calls.includes("audit:attendance_check_out") };
  },

  "normal-exit": async (ctx) => {
    await signedInStudent(ctx);
    const e = ctx.fireQuit();
    await sleep(200);
    return { prevented: e.prevented, ...snapshot(ctx), reason: ctx.audit().filter((r) => r.eventType === "logout").map((r) => r.detail), checkOut: ctx.cloud.calls.includes("audit:attendance_check_out") };
  },

  "rapid-launches": async (ctx) => {
    await signedInStudent(ctx);
    const bytes = fs.readFileSync(ctx.storeFile, "utf8");
    const codes = await Promise.all([1, 2, 3, 4, 5].map(() => secondLaunch()));
    for (let i = 0; i < 5; i++) ctx.emitSecondInstance();
    return { codes, after: snapshot(ctx), storeUnchanged: bytes === fs.readFileSync(ctx.storeFile, "utf8") };
  },
};

(async () => {
  if (scenario === "second-process") {
    scenarios["second-process"]();
    process.exit(0);
  }
  const ctx = boot({ dir });
  await sleep(100);
  const result = await scenarios[scenario](ctx);
  ctx.print(`RESULT ${JSON.stringify(result)}`);
  process.exit(0);
})().catch((e) => {
  process.stdout.write(`RESULT ${JSON.stringify({ harnessError: String(e && e.stack) })}\n`);
  process.exit(1);
});
