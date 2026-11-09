/**
 * Admin attendance export through the real stack: the renderer's export code (bundled), the real compiled
 * IPC handlers, and the real Lambda handlers in aws/lambda/local_cloud.py. One process, one JSON result.
 *   node electron/integration/attendanceExport.scenarios.cjs <run-folder> <cloud-port> <renderer-bundle>
 */
const os = require("os");
const { boot, endpoints, real } = require("./fakeShell.cjs");

const [dir, port, bundle] = process.argv.slice(2);
const { exportAttendance, buildCsv, parseCsv } = require(bundle);
const BASE = `http://127.0.0.1:${port}`;
const ADMIN = "admin.one@pcu.edu.ph";
const PROF_A = "prof.a@pcu.edu.ph";
const PROF_B = "prof.b@pcu.edu.ph";

const control = (body) =>
  real.fetch(`${BASE}/__control`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Lab time (UTC+8) to the ISO instant the database stores. */
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+08:00`).toISOString();

(async () => {
  const ctx = boot({ dir });
  const URLS = endpoints();
  // From here on the app talks to the real handlers.
  process.env.RUNA_API_KEY = "local-test-key-not-a-real-one";
  ctx.cloud.fetch = (url, init) => {
    const fn = Object.keys(URLS).find((k) => URLS[k] === url);
    if (!fn) throw new Error("fixture: unknown endpoint");
    return real.fetch(`${BASE}/${fn}`, init);
  };
  const unwrap = async (p) => {
    const r = await p;
    if (r.error) throw new Error(r.error);
    return r.value;
  };
  // The same channels and arguments as electron/preload.ts.
  const api = {
    roster: { list: (id) => unwrap(ctx.call("roster:list", id)) },
    attendance: { list: (comlabId, limit, opts) => unwrap(ctx.call("attendance:list", comlabId, limit ?? 500, opts)) },
    overrides: { list: (id, since) => unwrap(ctx.call("overrides:list", id, since)) },
  };

  await control({ seedStation: { hostname: os.hostname(), comlabId: "08", label: "PC-01" } });
  const login = await ctx.call("auth:admin-login", { email: ADMIN, passphrase: "local test passphrase" });
  if (login.error) throw new Error(`admin sign-in: ${login.error}`);

  // What an admin does in the Classes panel: create classes, import rosters, correct a record.
  const every = [0, 1, 2, 3, 4, 5, 6];
  const mk = (c) => unwrap(ctx.call("classes:upsert", { days: every, startTime: "08:00", endTime: "10:00", lateGraceMin: 15, ...c }));
  const cs101 = await mk({ courseCode: "CS101", section: "A", subject: "Data, Structures", professorEmail: PROF_A, professorName: "Prof. A", comlabId: "08" });
  const cs102 = await mk({ courseCode: "CS102", section: "B", subject: "Networks", professorEmail: PROF_A, professorName: "Prof. A", comlabId: "08" });
  const it200 = await mk({ courseCode: "IT200", section: "A", subject: "Databases", professorEmail: PROF_B, professorName: "Prof. B", comlabId: "09" });
  const big = await mk({ courseCode: "IT999", section: "Z", subject: "Large", professorEmail: PROF_B, professorName: "Prof. B", comlabId: "09" });
  const student = (e, n) => ({ studentEmail: `${e}@pcu.edu.ph`, studentNo: n, fullName: e.toUpperCase() });
  await unwrap(ctx.call("roster:replace", cs101.id, [student("a1", "1"), student("a2", "2"), student("a3", "3")]));
  await unwrap(ctx.call("roster:replace", cs102.id, [student("a1", "1"), student("a4", "4")]));
  await unwrap(ctx.call("roster:replace", it200.id, [student("b1", "5"), student("b2", "6")]));
  await unwrap(ctx.call("roster:replace", big.id, [student("z1", "9")]));

  // Past check-ins, which the real check-in path cannot create (the server stamps the time).
  const visit = (cls, who, date, inAt, outAt = "09:58") => ({
    student_email: `${who}@pcu.edu.ph`, comlab_id: cls.comlabId, comlab_label: "", workstation_label: "PC-01",
    professor_name: cls.professorName, class_id: cls.id, time_in: at(date, inAt), time_out: at(date, outAt),
    last_seen_at: at(date, outAt), updated_at: at(date, outAt), client_op_id: `${cls.id}-${who}-${date}`,
  });
  const rows = [
    visit(cs101, "a1", "2026-10-05", "08:00"),
    visit(cs101, "a2", "2026-10-05", "08:30"), // after the 15 min grace: late
    visit(cs101, "a1", "2026-10-12", "08:02"),
    visit(cs101, "a2", "2026-10-12", "08:05"),
    visit(cs102, "a1", "2026-10-06", "08:01"),
    visit(cs102, "a4", "2026-10-06", "07:50"), // early check-in: still that day's meeting
    visit(it200, "b1", "2026-09-20", "08:00"), // before the date range used below
    visit(it200, "b1", "2026-10-07", "08:00"),
    visit(it200, "b2", "2026-10-07", "08:40"),
  ];
  // Over the 1000-row listing cap for one class.
  // Distinct times: the app treats the same student at the same instant as one session.
  const t0 = Date.parse(at("2026-10-01", "08:00"));
  for (let i = 0; i < 1001; i++) {
    rows.push({ ...visit(big, "z1", "2026-10-01", "08:00"), time_in: new Date(t0 + i * 1000).toISOString(), client_op_id: `big-${i}` });
  }
  await control({ insert: { table: "lab_attendance_sessions", rows } });
  await unwrap(ctx.call("overrides:set", { classId: cs101.id, date: "2026-10-12", studentEmail: "a3@pcu.edu.ph", status: "excused", reason: "medical certificate" }));

  const classes = await unwrap(ctx.call("classes:list", {}));
  const pick = (...ids) => classes.filter((c) => ids.includes(c.id));
  const base = { from: "", to: "", statuses: [], layout: "detail", groupBy: "professor" };
  const normal = pick(cs101.id, cs102.id, it200.id);

  const result = { classesListed: classes.length };
  result.detailByProfessor = await exportAttendance(api, normal, base);
  result.profAAbsent = await exportAttendance(api, pick(cs101.id, cs102.id), { ...base, statuses: ["absent"] });
  result.summaryByDate = await exportAttendance(api, normal, { ...base, layout: "summary", groupBy: "date", from: "2026-10-06", to: "2026-10-07" });
  result.summaryByClass = await exportAttendance(api, normal, { ...base, layout: "summary", groupBy: "class" });
  result.big = await exportAttendance(api, pick(big.id), { ...base, layout: "summary" });
  const csv = buildCsv(result.detailByProfessor.rows);
  result.csv = { bom: csv.charCodeAt(0) === 0xfeff, roundTrip: JSON.stringify(parseCsv(csv)) === JSON.stringify(result.detailByProfessor.rows), quotedComma: csv.includes('"Data, Structures"') };
  // The read-only PDF: who may ask, and what is refused before any window is opened.
  const strip = (e) => (e ? e.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "") : null);
  result.pdf = {
    stranger: (await ctx.call("attendance:verifyPdf", new Uint8Array(Buffer.from("%PDF-1.4 <</Title (Quarterly report)>>")))).value,
    notBytes: strip((await ctx.call("attendance:verifyPdf", "not bytes")).error),
    badRequest: strip((await ctx.call("attendance:exportPdf", { rows: [["only a header"]], groupBy: "class" })).error),
  };
  await ctx.call("session:clear");
  const prof = await ctx.call("auth:class-code", { code: cs101.facultyCode });
  result.pdf.professorSignedIn = prof.value?.ok === true && prof.value.user?.role === "professor";
  result.pdf.professorExport = strip((await ctx.call("attendance:exportPdf", { rows: [["a"], ["b"]], groupBy: "class" })).error);
  result.pdf.professorVerify = strip((await ctx.call("attendance:verifyPdf", new Uint8Array([1]))).error);
  await ctx.call("session:clear");
  result.pdf.signedOutVerify = strip((await ctx.call("attendance:verifyPdf", new Uint8Array([1]))).error);
  ctx.print(`RESULT ${JSON.stringify(result)}`);
  process.exit(0);
})().catch((e) => {
  process.stdout.write(`RESULT ${JSON.stringify({ harnessError: String(e && e.stack ? e.stack : e) })}\n`);
  process.exit(0);
});
