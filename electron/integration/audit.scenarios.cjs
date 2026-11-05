/**
 * The audit chain through the real main process: migration of a pre-chain log, and what the real
 * verify-integrity handler says about tampering with the real stored rows.
 *   node electron/integration/audit.scenarios.cjs <scenario> <run-folder>
 */
const fs = require("fs");
const path = require("path");
const { boot, sleep, waitFor } = require("./fakeShell.cjs");

const [scenario, dir] = process.argv.slice(2);
const seed = (obj) => {
  fs.mkdirSync(path.join(dir, "userData"), { recursive: true });
  fs.writeFileSync(path.join(dir, "userData", "config.json"), JSON.stringify(obj));
};
const verify = async (ctx) => (await ctx.call("audit:verify-integrity")).value;

async function adminWithRows(ctx, n) {
  await waitFor(() => ctx.store().get("stationManaged") === true, 5000);
  await ctx.signInAdmin("it.admin@pcu.edu.ph");
  for (let i = 0; i < n; i++) await ctx.call("audit:log", { eventType: "assistant_query", detail: `{"n":${i}}` });
  await sleep(100);
}
const editRows = (ctx, fn) => {
  const rows = ctx.store().get("auditLog");
  fn(rows);
  ctx.store().set("auditLog", rows);
};

const scenarios = {
  "legacy-migration": async () => {
    const legacy = [1, 2, 3].map((id) => ({ id, createdAt: 1_700_000_000_000 + id, eventType: "login", actorUserId: "old@pcu.edu.ph", actorRole: "student", detail: "{}" }));
    seed({ auditLog: legacy });
    const ctx = boot({ dir });
    await adminWithRows(ctx, 2);
    const report = await verify(ctx);
    return {
      keptAside: (ctx.store().get("auditLogLegacy") || []).length,
      legacyUntouched: JSON.stringify(ctx.store().get("auditLogLegacy")) === JSON.stringify(legacy),
      version: ctx.store().get("auditChainVersion"),
      firstNewEvent: ctx.audit()[0]?.eventType,
      liveHasOldRows: ctx.audit().some((r) => r.actorUserId === "old@pcu.edu.ph"),
      report,
    };
  },

  "second-start-keeps-chain": async () => {
    const ctx = boot({ dir });
    await adminWithRows(ctx, 3);
    return { rows: ctx.audit().length, report: await verify(ctx) };
  },

  tamper: async () => {
    const ctx = boot({ dir });
    await adminWithRows(ctx, 6);
    const clean = await verify(ctx);
    const pristine = ctx.store().get("auditLog");
    const attempt = async (fn) => {
      ctx.store().set("auditLog", JSON.parse(JSON.stringify(pristine)));
      editRows(ctx, fn);
      const r = await verify(ctx);
      return { ok: r.ok, reason: r.reason };
    };
    return {
      clean: clean.ok,
      edited: await attempt((r) => { r[2].detail = "{\"edited\":true}"; }),
      hashStripped: await attempt((r) => { delete r[2].rowHash; }),
      editedAndStripped: await attempt((r) => { r[2].detail = "{\"edited\":true}"; delete r[2].rowHash; delete r[2].prevHash; }),
      interiorDeletedAndStripped: await attempt((r) => { r.splice(2, 1); delete r[2].rowHash; }),
      oldestDeleted: await attempt((r) => { r.splice(0, 2); }),
      reordered: await attempt((r) => { [r[1], r[3]] = [r[3], r[1]]; }),
    };
  },

  retention: async () => {
    const ctx = boot({ dir });
    await adminWithRows(ctx, 0);
    // A log past the limit, written by the real logEvent path, which trims to the retained window.
    for (let i = 0; i < 520; i++) await ctx.call("audit:log", { eventType: "assistant_query", detail: `{"n":${i}}` });
    await sleep(100);
    const rows = ctx.audit();
    return { rows: rows.length, beginsAtGenesis: /^0+$/.test(rows[0].prevHash), report: await verify(ctx) };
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
