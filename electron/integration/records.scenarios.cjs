/**
 * Real IPC handlers against a shared PC's stored records. One process, one JSON result.
 *   node electron/integration/records.scenarios.cjs <run-folder>
 */
const { boot, sleep, waitFor } = require("./fakeShell.cjs");

const [dir] = process.argv.slice(2);
const ALICE = "alice@pcu.edu.ph";
const BOB = "bob@pcu.edu.ph";

const summarize = (r) => {
  const text = JSON.stringify(r.value ?? null);
  return {
    error: r.error ? r.error.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "") : null,
    items: Array.isArray(r.value) ? r.value.length : null,
    mentionsAlice: text.includes("alice"),
    mentionsBob: text.includes("bob"),
  };
};
const CHANNELS = [
  ["audit:list", [200]],
  ["attendance:list", ["08", 300]],
  ["agent:list-all", []],
  ["agent:list-pending", []],
  ["agent:list-history", []],
  ["classes:list", [{}]],
  ["audit:verify-integrity", []],
  ["security:list-quarantined-usb", []],
];

(async () => {
  const ctx = boot({ dir });
  await waitFor(() => ctx.store().get("stationManaged") === true, 5000);
  const sweep = async () => {
    const out = {};
    for (const [c, a] of CHANNELS) out[c] = summarize(await ctx.call(c, ...a));
    return out;
  };

  // Alice leaves records on this shared PC, then signs out.
  await ctx.signInStudent(ALICE);
  await ctx.call("attendance:checkIn", { studentEmail: ALICE, comlabId: "08", workstationLabel: "PC-01", classId: 1 });
  await ctx.call("agent:propose", { action: { type: "lock_cluster", payload: { comlabId: "08" }, confidence: 0.9, rationale: "fixture", requiresApproval: true } });
  await ctx.call("audit:log", { eventType: "assistant_query", detail: "{}" });
  await sleep(200);
  const aliceOwn = await sweep();
  await ctx.call("session:clear");
  await sleep(200);

  const result = { aliceOwn };
  result.noSession = await sweep();

  // Attendance needs a signed-in student; the window cannot name someone else or read a token.
  const rowsBefore = ctx.store().get("attendanceSessions").length;
  result.attendance = { refusedWithoutSession: (await ctx.call("attendance:checkIn", { studentEmail: ALICE, comlabId: "08" })).value };
  result.attendance.nothingStored = ctx.store().get("attendanceSessions").length === rowsBefore;
  await ctx.signInStudent(BOB);
  const sessionSeen = (await ctx.call("session:get")).value;
  result.attendance.pageSeesNoToken = !!sessionSeen?.userId && !("token" in sessionSeen);
  ctx.cloud.online = false;
  await ctx.call("attendance:checkIn", { studentEmail: ALICE, comlabId: "09", classId: 99 });
  ctx.cloud.online = true;
  const mine = ctx.store().get("attendanceSessions").at(-1);
  result.attendance.storedForTheSession = mine.studentEmail === BOB;
  result.attendance.keptItsToken = mine.token === ctx.store().get("session").token;
  // R-20: a refusal sent as HTTP 200 with ok:false is not a delivery, for a check-in or a replay.
  ctx.cloud.force.attendance_check_in = "refused";
  await ctx.call("attendance:checkIn", { classId: 98 });
  delete ctx.cloud.force.attendance_check_in;
  result.attendance.refusedCheckInKept = ctx.store().get("attendanceSessions").at(-1).synced === false;
  ctx.cloud.force.attendance_replay = "refused";
  await ctx.call("attendance:checkIn", { classId: 98 }); // delivered, so the queue replays the two above
  await sleep(300);
  delete ctx.cloud.force.attendance_replay;
  const rowsNow = ctx.store().get("attendanceSessions");
  result.attendance.replayTried = ctx.cloud.calls.includes("audit:attendance_replay");
  result.attendance.refusedReplayKept = rowsNow.filter((r) => !r.synced).length === 2 && rowsNow.at(-1).synced === true;
  await ctx.call("session:clear");
  await sleep(200);
  await ctx.signInAdmin("it.admin@pcu.edu.ph");
  const listed = (await ctx.call("attendance:list", "08", 300)).value ?? [];
  result.attendance.listingHidesTokens = listed.length > 0 && listed.every((r) => !("token" in r));
  await ctx.call("session:clear");
  await sleep(200);
  result.afterLogoutStoreStillHoldsAlice = JSON.stringify(ctx.store().get("auditLog")).includes("alice");

  // A session that expired but has not yet been ended by the watchdog.
  await ctx.signInStudent(BOB);
  const live = ctx.store().get("session");
  ctx.store().set("session", { ...live, expiresAt: Date.now() - 1 });
  result.expired = await sweep();
  ctx.store().set("session", { ...live, role: "root" });
  result.invalidRole = await sweep();
  ctx.store().set("session", live);

  // Another student on the same PC.
  await ctx.call("audit:log", { eventType: "assistant_query", detail: "{}" });
  await sleep(200);
  result.otherStudent = await sweep();
  // Spoofed arguments: identity may only come from the session.
  result.spoofed = {
    auditList: summarize(await ctx.call("audit:list", { role: "admin", userId: ALICE }, { viewer: { role: "admin" }, role: "admin", excludeTypes: [] })),
    attendanceList: summarize(await ctx.call("attendance:list", "08", 300, { role: "admin", classId: 1, viewer: "admin" })),
    agentList: summarize(await ctx.call("agent:list-all", { role: "admin", userId: ALICE })),
  };
  await ctx.call("session:clear");
  await sleep(200);

  // A professor: own class works, another class is refused, and the cloud being down reveals nothing.
  await ctx.signInProfessor("prof.a@pcu.edu.ph");
  result.professor = {
    ownClass: summarize(await ctx.call("attendance:list", "08", 300, { classId: 1 })),
    otherClass: summarize(await ctx.call("attendance:list", "08", 300, { classId: 2 })),
    noClass: summarize(await ctx.call("attendance:list", "08", 300)),
    auditList: summarize(await ctx.call("audit:list", 200)),
    queue: summarize(await ctx.call("agent:list-all")),
    usb: summarize(await ctx.call("security:list-quarantined-usb")),
    verify: summarize(await ctx.call("audit:verify-integrity")),
  };
  ctx.cloud.online = false;
  await new Promise((r) => setTimeout(r, 3_100)); // past the few seconds a read may be reused
  result.professor.offline = summarize(await ctx.call("attendance:list", "08", 300, { classId: 1 }));
  ctx.cloud.online = true;
  await ctx.call("session:clear");
  await sleep(200);

  // The administrator keeps every intended view, including while the cloud is down.
  await ctx.signInAdmin("it.admin@pcu.edu.ph");
  result.admin = await sweep();
  ctx.cloud.online = false;
  result.adminOffline = {
    attendance: summarize(await ctx.call("attendance:list", "08", 300)),
    audit: summarize(await ctx.call("audit:list", 200)),
    queue: summarize(await ctx.call("agent:list-all")),
  };
  ctx.cloud.online = true;

  ctx.print(`RESULT ${JSON.stringify(result)}`);
  process.exit(0);
})().catch((e) => {
  process.stdout.write(`RESULT ${JSON.stringify({ harnessError: String(e && e.stack) })}\n`);
  process.exit(1);
});
