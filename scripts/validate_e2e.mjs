/**
 * The whole pilot flow on the real packaged app, against the real Lambda handlers on this PC.
 *
 *   node --no-warnings scripts/validate_e2e.mjs "release/harness-<version>/win-unpacked/PCU Lab Portal.exe" [stress rounds]
 *
 * Real: the packaged Electron app and sidecar, the preload API, the IPC handlers, the Lambda code, sign-in,
 * tokens and attendance. Stand-ins: the database (aws/lambda/local_cloud.py) and the AI provider. The build
 * is the test build, the same code as the release with its debugging switches allowed. Nothing leaves this
 * PC, and every person is synthetic. This is not a laboratory or live-cloud test.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach, check, cleanEnv, killTree, launch, mainProcesses, processesUnder, results, sleep, summary, until } from "./packaged_driver.mjs";

const exe = path.resolve(process.argv[2] ?? "");
if (!existsSync(exe)) throw new Error("usage: validate_e2e.mjs <test build exe> [stress rounds]");
const ROUNDS = Number(process.argv[3] ?? 30);
const appDir = path.dirname(exe);

const work = mkdtempSync(path.join(os.tmpdir(), "runa-e2e-"));
const userData = path.join(work, "userData");
const local = path.join(work, "profile", "Local");
const roaming = path.join(work, "profile", "Roaming");
mkdirSync(local, { recursive: true });
mkdirSync(roaming, { recursive: true });
const cloudPort = 18000 + (process.pid % 1000);
const debugPort = 19000 + (process.pid % 1000);
const cloudUrl = `http://127.0.0.1:${cloudPort}`;
const host = os.hostname();

const cloudProcess = spawn("python", ["aws/lambda/local_cloud.py", String(cloudPort)], { stdio: "ignore" });
const control = (c) => fetch(`${cloudUrl}/__control`, { method: "POST", body: JSON.stringify(c) });
const state = async () => (await fetch(`${cloudUrl}/__state`)).json();
const table = async (name) => (await state()).tables[name] ?? [];

const env = cleanEnv({
  RUNA_TEST_CLOUD: cloudUrl,
  RUNA_API_KEY: "local-test-key-not-a-real-one",
  AI_LAMBDA_URL: `${cloudUrl}/ai`,
  LOCALAPPDATA: local,
  APPDATA: roaming,
});
const args = [`--user-data-dir=${userData}`, `--remote-debugging-port=${debugPort}`];
const start = () => launch(exe, args, env, work);

let app = null;
let page = null;
async function open() {
  app = start();
  page = await attach(debugPort);
  return page;
}
async function close() {
  void page?.api("window.close()").catch(() => {});
  await until(() => Promise.race([app.done, sleep(500).then(() => null)]), 30_000, 200);
  await until(() => mainProcesses(appDir).length === 0, 15_000, 500);
}
const stationReady = () => until(async () => (await page.api("labStation.get()")).value?.managed === true, 30_000, 500);
const ADMIN = { email: "admin.one@pcu.edu.ph", passphrase: "local test passphrase" };
const adminIn = () => page.api(`auth.adminLogin(${JSON.stringify(ADMIN)})`);
const classIn = (code, identity = "") => page.api(`auth.classLogin(${JSON.stringify({ code, identity })})`);
const signOut = () => page.api("session.clear()");

async function workflows() {
  await until(() => fetch(`${cloudUrl}/__state`).then((r) => r.ok), 15_000);
  await control({ seedLabs: true });
  await control({ seedStation: { hostname: host, comlabId: "08", label: "PC-07" } });

  check("startup", "the packaged app opened and its real preload API answers", !!(await open()));
  const health = await until(async () => {
    const r = await page.api(`python.call("/health", undefined, { method: "GET", timeoutMs: 4000 })`);
    return r.value?.ok ? r.value.data : null;
  }, 90_000, 500);
  check("startup", "the sidecar is the packaged one and both models loaded", health?.models?.url?.loaded && health?.models?.behavioral?.loaded && !!health?.build?.sourceFingerprint, health?.build?.sourceFingerprint?.slice(0, 12));
  check("startup", "the station assignment reached this PC", !!(await stationReady()));
  const place = (await page.api("labStation.get()")).value;
  check("startup", "the PC took its lab and label from the cloud", place?.comlabId === "08" && place?.workstationLabel === "PC-07", JSON.stringify(place));

  // ── Workflow 1: administrator ──
  const adm = await adminIn();
  check("administrator", "signs in", adm.value?.ok === true && adm.value.user?.role === "admin", JSON.stringify(adm.value?.error ?? ""));
  const allClasses = (await page.api("classes.list()")).value ?? [];
  check("administrator", "sees both laboratories' classes", new Set(allClasses.map((c) => c.comlabId)).size === 2, allClasses.map((c) => c.comlabId).join(","));
  const stations = (await page.api("station.list()")).value ?? [];
  check("administrator", "sees the stations of both laboratories", new Set(stations.map((s) => s.comlabId)).size === 2, stations.length);
  const classA = allClasses.find((c) => c.comlabId === "08");
  const classB = allClasses.find((c) => c.comlabId === "09");
  const roster = await page.api(`roster.replace(${classA.id}, ${JSON.stringify([1, 2, 3, 4, 5].map((i) => ({ studentEmail: `student.a${i}@pcu.edu.ph`, studentNo: `A-${i}`, fullName: `Student A${i}` })))})`);
  check("administrator", "imports a roster", roster.value?.count === 5, roster.error ?? "");
  await signOut();

  // ── Workflows 2 and 3: professors ──
  for (const [label, cls, other] of [["professor A", classA, classB], ["professor B", classB, classA]]) {
    const r = await classIn(cls.facultyCode);
    check(label, "signs in with the faculty code", r.value?.ok === true && r.value.user?.role === "professor", r.value?.error ?? "");
    const mine = (await page.api("classes.list()")).value ?? [];
    check(label, "sees only their own class", mine.length === 1 && mine[0].id === cls.id, mine.map((c) => c.comlabId).join(","));
    const cross = await page.api(`classes.upsert(${JSON.stringify({ courseCode: "X", professorEmail: cls.professorEmail, comlabId: other.comlabId, startTime: "13:00", endTime: "14:00" })})`);
    check(label, "cannot create a class in the other laboratory", /lab where an administrator/.test(cross.error ?? ""), cross.error);
    const peek = await page.api(`attendance.list(${JSON.stringify(other.comlabId)}, 100, { classId: ${other.id} })`);
    check(label, "cannot read the other class's attendance", !!peek.error, peek.error);
    const rosterPeek = await page.api(`roster.list(${other.id})`);
    check(label, "cannot read the other class's roster", !!rosterPeek.error, rosterPeek.error);
    await signOut();
  }

  // ── Workflow 4: a student ──
  const student = "student.a1@pcu.edu.ph";
  await control({ throttle: 2 });
  const signed = await classIn(classA.joinCode, student);
  check("student", "signs in with the class code, through two 429 answers", signed.value?.ok === true, signed.value?.error ?? "");
  await page.api(`attendance.checkIn(${JSON.stringify({ studentEmail: "someone.else@pcu.edu.ph", comlabId: "09", comlabLabel: "x", workstationLabel: "PC-99", professorName: "x", classId: classA.id })})`);
  let rows = await until(async () => { const r = await table("lab_attendance_sessions"); return r.length ? r : null; }, 10_000);
  const row = rows?.[0];
  check("student", "the attendance row comes from the session, not the request", row?.student_email === student && row?.comlab_id === "08" && row?.workstation_label === "PC-07" && row?.class_id === classA.id, `${row?.student_email} ${row?.comlab_id} ${row?.workstation_label}`);
  const ai = (await page.api(`python.call("/ai-task", { prompt: "Outline my lab report", role: "admin", useKnowledgeBase: true }, { method: "POST", timeoutMs: 20000 })`)).value;
  check("student", "an approved assistant task works", ai?.ok === true && ai.data?.response === "Here is a study outline.", ai?.data?.source ?? ai?.error);
  check("student", "asking for the administrator role changes nothing", (await state()).kbRoles.at(-1) === "student", (await state()).kbRoles.at(-1));

  await page.api("window.minimize()");
  await sleep(800);
  const hidden = await page.evaluate("document.visibilityState");
  const before = JSON.parse(readFileSync(path.join(userData, "config.json"), "utf8"));
  const second = start();
  const second2 = await second.done;
  await sleep(1000);
  const after = JSON.parse(readFileSync(path.join(userData, "config.json"), "utf8"));
  check("student", "a second launch exits cleanly", second2.code === 0, `exit ${second2.code} in ${second2.ms} ms`);
  check("student", "the session survives it", after.session?.userId === student && after.session?.token === before.session?.token);
  check("student", "attendance stays open in the cloud", !(await table("lab_attendance_sessions"))[0]?.time_out);
  check("student", "the window came back", hidden === "hidden" && !!(await until(async () => (await page.evaluate("document.visibilityState")) === "visible", 5_000)), `${hidden} before`);

  await signOut();
  rows = await table("lab_attendance_sessions");
  check("student", "signing out checks out", rows.length === 1 && !!rows[0].time_out, rows[0]?.time_out);

  // ── Workflow 5: recovery ──
  const s2 = "student.a2@pcu.edu.ph";
  await classIn(classA.joinCode, s2);
  await page.api(`attendance.checkIn(${JSON.stringify({ classId: classA.id, professorName: "" })})`);
  await until(async () => (await table("lab_attendance_sessions")).length === 2, 10_000);
  await control({ offline: true });
  await signOut();
  const queued = JSON.parse(readFileSync(path.join(userData, "config.json"), "utf8")).attendanceSessions.find((r) => r.studentEmail === s2);
  check("recovery", "a check-out during an outage is kept on the PC", !!queued?.timeOut && queued.synced === false && !!queued.token);
  check("recovery", "the session still ended locally", (await page.api("session.get()")).value === null);
  await close();
  await control({ offline: false });
  await open();
  const replayed = await until(async () => { const r = (await table("lab_attendance_sessions")).find((x) => x.student_email === s2); return r?.time_out ? r : null; }, 30_000, 500);
  check("recovery", "after a restart the queue replays the check-out", !!replayed, replayed?.time_out);
  check("recovery", "the replay added no second row", (await table("lab_attendance_sessions")).filter((r) => r.student_email === s2).length === 1);
  const settled = JSON.parse(readFileSync(path.join(userData, "config.json"), "utf8")).attendanceSessions.find((r) => r.studentEmail === s2);
  check("recovery", "the stored session token is dropped once the row is settled", settled?.synced === true && !settled.token);
  await stationReady();

  await control({ supabaseDown: true });
  const down = await classIn(classA.joinCode, student);
  check("recovery", "a database failure is reported as that, not as a wrong code", down.value?.error === "server_error", down.value?.error);
  await control({ supabaseDown: false });
  check("recovery", "and it was not counted as a failed attempt", (await table("auth_failures")).length === 0);
  const back = await classIn(classA.joinCode, student);
  check("recovery", "sign-in works again at once", back.value?.ok === true, back.value?.error ?? "");

  const svc = processesUnder(appDir).find((p) => p.name === "service.exe");
  check("recovery", "the sidecar is running from the package", !!svc);
  killTree(svc?.pid);
  const down2 = await until(async () => (await page.api(`python.call("/health", undefined, { method: "GET", timeoutMs: 1500 })`)).value?.ok === false, 8_000, 200);
  check("recovery", "a stopped sidecar is reported, not hidden", !!down2);
  const restored = await until(async () => {
    const r = await page.api(`python.call("/health", undefined, { method: "GET", timeoutMs: 3000 })`);
    return r.value?.ok && r.value.data?.models?.url?.loaded;
  }, 90_000, 1000);
  check("recovery", "the sidecar restarts by itself with its models", !!restored);

  await control({ throttle: 40 });
  const busy = await page.api("classes.list()");
  await control({ throttle: 0 });
  check("recovery", "sustained 429s fall back without failing the app", Array.isArray(busy.value), JSON.stringify(busy.error ?? "cached list"));
  const stale = (await page.api("session.get()")).value;
  check("recovery", "and do not end the session", stale?.userId === student);
  await signOut();

  // ── Workflow 6: security ──
  const none = await page.api("audit.list(50)");
  check("security", "no session: the audit log is refused", /Sign in/.test(none.error ?? ""), none.error);
  const anon = (await page.api(`python.call("/ai-task", { prompt: "hello", role: "admin" }, { method: "POST" })`)).value;
  check("security", "no session: the assistant is refused", anon?.ok === false, anon?.error);
  const noCheckIn = (await page.api(`attendance.checkIn(${JSON.stringify({ studentEmail: student, classId: classA.id, professorName: "" })})`)).value;
  const count = (await table("lab_attendance_sessions")).length;
  await sleep(500);
  check("security", "no session: attendance cannot be written", noCheckIn === false && (await table("lab_attendance_sessions")).length === count);
  check("security", "the old renderer check-out route is gone", (await page.evaluate("typeof window.electronAPI.attendance.checkOut")) === "undefined");

  // A harmless domain, in the stand-in database only.
  const DOMAIN = "harmless-test.example";
  const proposal = JSON.stringify({ action: { type: "enforce_blocklist", scope: "lab", reversible: true, payload: { domain: DOMAIN }, confidence: 0.9, reasoning: "validation" } });
  await classIn(classA.joinCode, "student.a3@pcu.edu.ph");
  const asked = (await page.api(`agent.propose(${proposal})`)).value;
  check("approvals", "a block is HIGH risk and waits for a decision", asked?.autoExecuted === false && asked?.tier === "high", asked?.tier);
  check("approvals", "nothing is on the blocklist yet", (await table("blocked_domains")).length === 0);
  const selfApprove = await page.api(`agent.approve(${JSON.stringify({ id: asked?.request?.id })})`);
  check("approvals", "a student cannot approve it", !!selfApprove.error || selfApprove.value?.result?.ok !== true, selfApprove.error);
  check("approvals", "still nothing on the blocklist", (await table("blocked_domains")).length === 0);
  await signOut();

  await adminIn();
  await control({ failOps: ["upsert_blocked_domain"] });
  const failed = (await page.api(`agent.approve(${JSON.stringify({ id: asked?.request?.id })})`)).value;
  await control({ failOps: [] });
  check("approvals", "a failed save is reported as a failure, never as enforced", failed?.result?.ok === false && /NOT saved/.test(failed?.result?.message ?? ""), failed?.result?.message);
  check("approvals", "and nothing was stored", (await table("blocked_domains")).length === 0);
  const again = (await page.api(`agent.propose(${proposal})`)).value;
  const saved = (await page.api(`agent.approve(${JSON.stringify({ id: again?.request?.id })})`)).value;
  check("approvals", "an approved block is stored", saved?.result?.ok === true && (await table("blocked_domains")).some((d) => d.domain === DOMAIN), saved?.result?.message);
  const removed = await page.api(`security.removeBlockedDomain(${JSON.stringify(DOMAIN)})`);
  check("approvals", "removing it removes it", !removed.error && (await table("blocked_domains")).length === 0, removed.error ?? "");
  const twice = await page.api(`security.removeBlockedDomain(${JSON.stringify(DOMAIN)})`);
  check("approvals", "removing what is not there is an error, not a success", /not on the blocklist/.test(twice.error ?? ""), twice.error);
  const audit = await page.api("audit.verifyIntegrity()");
  check("security", "this PC's audit chain verifies after the whole run", audit.value?.ok === true, audit.value?.reason ?? `${audit.value?.rowsChecked} rows`);
  await signOut();
  await close();

  const requests = (await state()).requests;
  check("traffic", "no attendance write went up with the shared key alone", !requests.some((r) => ["attendance_check_in", "attendance_check_out", "attendance_touch"].includes(r.op) && !r.token));
}

/** Launches at the same instant, repeatedly, with a clean exit between rounds. */
async function stress() {
  const CRASH = /^(3221225620|3221225477|2147483651)$/; // 0xC0000094, 0xC0000005, 0x80000003
  let launches = 0;
  let crashes = 0;
  let badExits = 0;
  let extraPrimaries = 0;
  let noSurvivor = 0;
  const codes = {};
  for (let round = 1; round <= ROUNDS; round++) {
    const group = Array.from({ length: 8 }, start);
    launches += group.length;
    const first = await until(() => (mainProcesses(appDir).length >= 1 ? true : null), 20_000, 50);
    await sleep(2500);
    const living = mainProcesses(appDir);
    if (!first || living.length === 0) noSurvivor += 1;
    if (living.length > 1) extraPrimaries += 1;
    const finished = await Promise.all(group.map((g) => Promise.race([g.done, sleep(1500).then(() => null)])));
    for (const f of finished) {
      if (!f) continue; // the one still running
      codes[f.code] = (codes[f.code] ?? 0) + 1;
      if (CRASH.test(String(f.code))) crashes += 1;
      else if (f.code !== 0) badExits += 1;
    }
    // Alternate a clean exit with a forced one, so recovery after a dead instance is covered too.
    const p = await attach(debugPort, 20_000);
    if (round % 2 === 0 || !p) {
      for (const m of mainProcesses(appDir)) killTree(m.pid);
    } else {
      void p.api("window.close()").catch(() => {});
    }
    p?.close();
    await until(() => mainProcesses(appDir).length === 0, 20_000, 200);
    for (const m of processesUnder(appDir)) killTree(m.pid);
    if (round % 5 === 0) console.log(`  round ${round}/${ROUNDS}: ${launches} launches, ${crashes} crashes, codes ${JSON.stringify(codes)}`);
  }
  check("launch stress", `${launches} launches, 8 at the same instant, ${ROUNDS} rounds: no launcher crash`, crashes === 0, JSON.stringify(codes));
  check("launch stress", "no unexplained exit codes", badExits === 0, badExits);
  check("launch stress", "exactly one app survived every round", extraPrimaries === 0 && noSurvivor === 0, `extra ${extraPrimaries}, none ${noSurvivor}`);
  const crashFree = launches - crashes;
  return { launches, crashes, crashFree, upper95: launches && crashes === 0 ? 3 / launches : null, codes };
}

let stressResult = null;
try {
  await workflows();
  stressResult = await stress();
} catch (e) {
  check("harness", "the validation ran to completion", false, String(e?.stack ?? e));
}
for (const p of (() => { try { return processesUnder(appDir); } catch { return []; } })()) killTree(p.pid);
const log = existsSync(path.join(userData, "startup-timings.log")) ? readFileSync(path.join(userData, "startup-timings.log"), "utf8") : "";
cloudProcess.kill();
const { passed, failed } = summary();
console.log(`\n${passed} passed, ${failed} failed`);
writeFileSync(path.join(path.dirname(path.dirname(exe)), "e2e-validation.json"), JSON.stringify({ exe: path.basename(exe), at: new Date().toISOString(), passed, failed, stress: stressResult, startupLogSample: log.split("\n").slice(0, 12), results }, null, 2));
await sleep(500);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit(failed > 0 ? 1 : 0);
