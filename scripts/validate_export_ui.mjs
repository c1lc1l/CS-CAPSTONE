/**
 * Admin -> Classes -> Export attendance on the packaged test build, against the real Lambda handlers
 * (aws/lambda/local_cloud.py). Clicks the real form, saves the real download and checks the CSV, then
 * checks the per-class Records export and the professor view that share its loader.
 *
 *   node --no-warnings scripts/validate_export_ui.mjs "release/harness-<version>/win-unpacked/PCU Lab Portal.exe" [out dir]
 *
 * Screenshots and the downloaded CSVs stay in the out dir (a temp folder by default) for a person to look at.
 * Every person is synthetic and nothing leaves this PC. This is not a laboratory or live-cloud test.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { check, cleanEnv, killTree, launch, mainProcesses, results, sleep, summary, until } from "./packaged_driver.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = path.resolve(process.argv[2] ?? "");
if (!existsSync(exe)) throw new Error("usage: validate_export_ui.mjs <test build exe> [out dir]");
const out = path.resolve(process.argv[3] ?? mkdtempSync(path.join(os.tmpdir(), "runa-export-")));
const appDir = path.dirname(exe);
const shots = path.join(out, "shots");
const downloads = path.join(out, "downloads");
const work = path.join(out, "work");
for (const d of [shots, downloads, work]) {
  rmSync(d, { recursive: true, force: true });
  mkdirSync(d, { recursive: true });
}
const cloudPort = 18500 + (process.pid % 400);
const debugPort = 19500 + (process.pid % 400);
const cloudUrl = `http://127.0.0.1:${cloudPort}`;
const cloud = spawn("python", [path.join(repo, "aws", "lambda", "local_cloud.py"), String(cloudPort)], { stdio: "ignore" });
const control = (c) => fetch(`${cloudUrl}/__control`, { method: "POST", body: JSON.stringify(c) });
await until(() => fetch(`${cloudUrl}/__state`).then((r) => r.ok), 15_000);
await control({ seedStation: { hostname: os.hostname(), comlabId: "08", label: "PC-01" } });

const local = path.join(work, "profile", "Local");
const roaming = path.join(work, "profile", "Roaming");
mkdirSync(local, { recursive: true });
mkdirSync(roaming, { recursive: true });
const env = cleanEnv({ RUNA_TEST_CLOUD: cloudUrl, RUNA_API_KEY: "local-test-key-not-a-real-one", AI_LAMBDA_URL: `${cloudUrl}/ai`, LOCALAPPDATA: local, APPDATA: roaming });
const app = launch(exe, [`--user-data-dir=${path.join(work, "userData")}`, `--remote-debugging-port=${debugPort}`], env, work);

// ── Minimal DevTools client ──
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 1;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  };
  const send = (method, params = {}) => {
    const n = id++;
    ws.send(JSON.stringify({ id: n, method, params }));
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(`timed out: ${method}`)), 45_000);
      pending.set(n, (d) => { clearTimeout(t); d.error ? rej(new Error(d.error.message)) : res(d.result); });
    });
  };
  return { send, close: () => ws.close() };
}
const target = await until(async () => {
  const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  return list.find((t) => t.type === "page" && /index\.html/.test(t.url));
}, 90_000, 300);
if (!target) throw new Error("the app window never appeared");
const page = await connect(target.webSocketDebuggerUrl);
const browser = await connect((await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json()).webSocketDebuggerUrl);
await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, eventsEnabled: true });

const js = async (expression) => {
  const r = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
};
const api = (call) => js(`(async () => { try { return { value: await window.electronAPI.${call} }; } catch (e) { return { error: String(e.message) }; } })()`);
let shotN = 0;
const shot = async (name) => {
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  const f = path.join(shots, `${String(++shotN).padStart(2, "0")}-${name}.png`);
  writeFileSync(f, Buffer.from(data, "base64"));
  return f;
};
// DOM helpers run in the page: find by visible text, set React-controlled values, click.
const HELPERS = `window.__qa = {
  find(sel, text) { return [...document.querySelectorAll(sel)].find((e) => e.textContent.replace(/\\s+/g, " ").trim().includes(text)) || null; },
  field(caption) {
    const cap = [...document.querySelectorAll("label > span, fieldset > legend, label")].find((s) => s.textContent.trim().startsWith(caption));
    if (!cap) return null;
    return (cap.tagName === "LABEL" && cap.querySelector("select, input")) || cap.parentElement.querySelector("select, input");
  },
  set(el, v) {
    const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  },
  click(el) { if (!el) throw new Error("element not found"); el.click(); return true; },
  checkbox(text) { const l = this.find("label", text); return l && l.querySelector("input"); },
};`;
let consentAccepted = 0;
const qa = async (code) => {
  await js(HELPERS);
  // The data privacy notice can appear at any point after sign-in; a user accepts it like this.
  if (await js(`(() => { const b = window.__qa.find("button", "I understand and agree"); if (b) { b.click(); return true; } return false; })()`)) {
    consentAccepted += 1;
    await sleep(800);
  }
  return js(`(() => { const q = window.__qa; ${code} })()`);
};
const settle = () => sleep(600);
const exportButton = `q.find("button", "Export CSV")`;
const statusText = () => qa(`const p = document.querySelector('[role="status"]'); return p ? p.textContent : null;`);

/** Clicks a button and returns the file that landed in the downloads folder, renamed with a label prefix. */
async function downloadFrom(button, ext, label) {
  const before = new Set(readdirSync(downloads));
  await qa(`return q.click(${button});`);
  const file = await until(() => readdirSync(downloads).find((f) => !before.has(f) && f.endsWith(ext)), 30_000, 200);
  if (!file) return { file: null, path: null, status: await statusText() };
  await sleep(300);
  const dest = path.join(downloads, `${label}__${file}`);
  renameSync(path.join(downloads, file), dest);
  return { file, path: dest, status: await statusText() };
}

/** Clicks Export CSV and returns the parsed rows of the file that landed in the downloads folder. */
async function exportAndRead(label) {
  const got = await downloadFrom(exportButton, ".csv", label);
  if (!got.file) return { file: null, rows: null, status: got.status };
  const text = readFileSync(got.path, "utf8");
  const file = got.file;
  const { parseCsv } = await import(pathToFileURL(path.join(repo, "src", "app", "lib", "csv.ts")).href);
  await shot(`exported-${label}`);
  return { file, bom: text.charCodeAt(0) === 0xfeff, rows: parseCsv(text), status: await statusText() };
}
const FORMULA = '=HYPERLINK("http://example.invalid","Databases")';
const table = (rows) => rows.slice(1).map((r) => Object.fromEntries(rows[0].map((h, i) => [h, r[i]])));
const pick = (rows, ...keys) => table(rows).map((o) => keys.map((k) => o[k]).join(" "));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  await shot("launched");
  // ── Sign in through the real form ──
  await until(async () => (await api("labStation.get()")).value?.managed === true, 30_000, 500);
  await until(() => qa(`return !!q.find('[role="tab"]', "Admin");`), 30_000, 300);
  await qa(`q.click(q.find('[role="tab"]', "Admin")); return true;`);
  await settle();
  await qa(`q.set(q.field("Administrator email"), "admin.one@pcu.edu.ph"); q.set(document.querySelector('input[type="password"]'), "local test passphrase"); return true;`);
  await shot("login-filled");
  await qa(`return q.click(q.find("button", "Sign in as administrator"));`);
  const inDash = await until(() => qa(`return !!document.querySelector('button[title="CLASSES"]');`), 30_000, 300);
  check("sign-in", "the admin signs in through the login form and reaches the dashboard", inDash);
  await shot("dashboard");

  // ── Data an admin would have: classes, rosters, a correction, and past check-ins ──
  const every = [0, 1, 2, 3, 4, 5, 6];
  const mk = async (c) => (await api(`classes.upsert(${JSON.stringify({ days: every, startTime: "08:00", endTime: "10:00", lateGraceMin: 15, ...c })})`)).value;
  const cs101 = await mk({ courseCode: "CS101", section: "A", subject: "Data, Structures", professorEmail: "prof.a@pcu.edu.ph", professorName: "Prof. A", comlabId: "08" });
  const cs102 = await mk({ courseCode: "CS102", section: "B", subject: "Networks", professorEmail: "prof.a@pcu.edu.ph", professorName: "Prof. A", comlabId: "08" });
  // A subject Excel would run as a formula if exported as is.
  const it200 = await mk({ courseCode: "IT200", section: "A", subject: FORMULA, professorEmail: "prof.b@pcu.edu.ph", professorName: "Prof. B", comlabId: "09" });
  const big = await mk({ courseCode: "IT999", section: "Z", subject: "Large", professorEmail: "prof.b@pcu.edu.ph", professorName: "Prof. B", comlabId: "09" });
  const st = (e, n) => ({ studentEmail: `${e}@pcu.edu.ph`, studentNo: n, fullName: e.toUpperCase() });
  for (const [c, r] of [[cs101, [st("a1", "1"), st("a2", "2"), st("a3", "3")]], [cs102, [st("a1", "1"), st("a4", "4")]], [it200, [st("b1", "5"), st("b2", "6")]], [big, [st("z1", "9")]]]) {
    await api(`roster.replace(${c.id}, ${JSON.stringify(r)})`);
  }
  const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+08:00`).toISOString();
  const visit = (cls, who, date, inAt, outAt = "09:58") => ({
    student_email: `${who}@pcu.edu.ph`, comlab_id: cls.comlabId, comlab_label: "", workstation_label: "PC-01", professor_name: cls.professorName,
    class_id: cls.id, time_in: at(date, inAt), time_out: at(date, outAt), last_seen_at: at(date, outAt), updated_at: at(date, outAt), client_op_id: `${cls.id}-${who}-${date}`,
  });
  const rows = [
    visit(cs101, "a1", "2026-10-05", "08:00"), visit(cs101, "a2", "2026-10-05", "08:30"),
    visit(cs101, "a1", "2026-10-12", "08:02"), visit(cs101, "a2", "2026-10-12", "08:05"),
    visit(cs102, "a1", "2026-10-06", "08:01"), visit(cs102, "a4", "2026-10-06", "07:50"),
    visit(it200, "b1", "2026-09-20", "08:00"), visit(it200, "b1", "2026-10-07", "08:00"), visit(it200, "b2", "2026-10-07", "08:40"),
  ];
  const t0 = Date.parse(at("2026-10-01", "08:00"));
  for (let i = 0; i < 1001; i++) rows.push({ ...visit(big, "z1", "2026-10-01", "08:00"), time_in: new Date(t0 + i * 1000).toISOString(), client_op_id: `big-${i}` });
  await control({ insert: { table: "lab_attendance_sessions", rows } });
  const ov = await api(`overrides.set(${JSON.stringify({ classId: cs101.id, date: "2026-10-12", studentEmail: "a3@pcu.edu.ph", status: "excused", reason: "medical certificate" })})`);
  check("setup", "classes, rosters and a correction were created through the app", cs101 && cs102 && it200 && big && !ov.error, ov.error ?? "");

  // ── Classes panel -> Export attendance ──
  await qa(`return q.click(document.querySelector('button[title="CLASSES"]'));`);
  await until(() => qa(`return !!q.find("p", "CS101 A");`), 20_000, 300);
  await shot("classes-list");
  const btn = await qa(`const b = q.find("button", "Export attendance"); return b ? { disabled: b.disabled } : null;`);
  check("panel", "the Classes list shows an enabled Export attendance button", btn && !btn.disabled);
  await qa(`return q.click(q.find("button", "Export attendance"));`);
  await until(() => qa(`return !!q.find("button", "Export CSV");`), 10_000, 200);
  await shot("export-panel");
  const initial = await qa(`return {
    professors: [...q.field("Professor").options].map((o) => o.text),
    legend: q.find("legend", "Classes (").textContent,
    statuses: [...q.find("legend", "Statuses").parentElement.querySelectorAll("label")].map((l) => l.textContent.trim()),
    back: !!q.find("button", "All classes"),
  };`);
  check("panel", "professor filter lists all professors", same(initial.professors, ["All professors", "Prof. A", "Prof. B"]), initial.professors.join(", "));
  check("panel", "every class starts selected", /\(4 of 4\)/.test(initial.legend), initial.legend);
  check("panel", "status filter offers the six final statuses", initial.statuses.length === 6, initial.statuses.join(", "));

  // 1. Default: each student, by professor; IT999 unticked to keep the file small.
  await qa(`return q.click(q.checkbox("IT999 Z"));`);
  await settle();
  const d1 = await exportAndRead("detail-by-professor");
  check("export", "default detail export downloads a CSV with a UTF-8 BOM", d1.file && d1.bom, d1.file ?? d1.status);
  check("export", "file name names the layout, grouping and range", d1.file === "runa_attendance_detail_by_professor_start_today.csv", d1.file);
  const expectDetail = [
    "Prof. A CS101 2026-10-05 A1 present", "Prof. A CS101 2026-10-05 A2 late", "Prof. A CS101 2026-10-05 A3 absent",
    "Prof. A CS101 2026-10-12 A1 present", "Prof. A CS101 2026-10-12 A2 present", "Prof. A CS101 2026-10-12 A3 excused",
    "Prof. A CS102 2026-10-06 A1 present", "Prof. A CS102 2026-10-06 A4 present",
    "Prof. B IT200 2026-09-20 B1 present", "Prof. B IT200 2026-09-20 B2 absent", "Prof. B IT200 2026-10-07 B1 present", "Prof. B IT200 2026-10-07 B2 late",
  ];
  const got1 = d1.rows ? pick(d1.rows, "professor", "course", "date", "name", "status") : [];
  check("export", "rows are grouped professor -> class -> date -> student with the right statuses", same(got1, expectDetail), JSON.stringify(got1));
  const a3 = d1.rows && table(d1.rows).find((o) => o.date === "2026-10-12" && o.name === "A3");
  check("export", "the correction carries the original status and reason", a3?.auto_status_before_correction === "absent" && a3?.correction_reason === "medical certificate");
  check("export", "subject with a comma survives the round trip", d1.rows && table(d1.rows)[0].subject === "Data, Structures");
  const it200Subject = d1.rows && table(d1.rows).find((o) => o.course === "IT200")?.subject;
  check("export", "a cell that starts like a formula is exported as text", it200Subject === `'${FORMULA}`, it200Subject);
  check("export", "success message shows the row count", /Exported 12 rows\./.test(d1.status ?? ""), d1.status);

  // 1b. The same export as a read-only PDF, then verification of the file, a changed copy and a stranger.
  const pdf = await downloadFrom(`q.find("button", "Export PDF")`, ".pdf", "pdf-by-professor");
  const pdfBytes = pdf.file ? readFileSync(pdf.path) : Buffer.alloc(0);
  const pdfHash = createHash("sha256").update(pdfBytes).digest("hex");
  check("pdf", "Export PDF downloads a PDF named like the CSV", pdfBytes.subarray(0, 5).toString() === "%PDF-" && pdf.file === "runa_attendance_detail_by_professor_start_today.pdf", pdf.file ?? pdf.status);
  const exportId = /export ID ([0-9a-f-]{36})/.exec(pdf.status ?? "")?.[1];
  check("pdf", "the message gives the export ID", !!exportId, pdf.status);
  const auditRows = (await api("audit.list(100)")).value ?? [];
  const logged = auditRows.find((r) => r.eventType === "attendance_export_pdf" && JSON.parse(r.detail || "{}").exportId === exportId);
  const loggedDetail = logged ? JSON.parse(logged.detail) : {};
  check("pdf", "the audit log holds the exact file's SHA-256, by the admin, with no personal data", loggedDetail.sha256 === pdfHash && logged.actorRole === "admin" && loggedDetail.rows === 12 && !/@|A1|Prof\./.test(logged.detail), logged?.detail);
  check("pdf", "the PDF's title carries the export ID", pdfBytes.subarray(0, 4096).toString("latin1").includes(`/Title (RUNA attendance export ${exportId} `));
  await shot("pdf-exported");

  const verifyFile = async (file) => {
    await qa(`return true;`); // accepts the privacy notice if it is showing
    const prior = await statusText();
    const { result } = await page.send("Runtime.evaluate", { expression: `document.querySelector('input[type="file"]')` });
    await page.send("DOM.setFileInputFiles", { files: [file], objectId: result.objectId });
    return until(() => statusText().then((t) => (t && t !== prior && /^(Verified|Not verified|Could not check)/.test(t) ? t : null)), 20_000, 200);
  };
  const v1 = await verifyFile(pdf.path);
  check("verify", "the exported PDF verifies, naming its export ID and the admin", /^Verified: .* is RUNA export .* made by admin\.one@pcu\.edu\.ph .* has not been changed\.$/.test(v1 ?? "") && v1.includes(exportId), v1);
  await shot("pdf-verified");
  const changed = path.join(downloads, "changed-copy.pdf");
  const tampered = Buffer.from(pdfBytes);
  tampered[tampered.length - 200] ^= 0x01; // one bit, past the title
  writeFileSync(changed, tampered);
  const v2 = await verifyFile(changed);
  check("verify", "a copy with one bit changed is not verified", /^Not verified: changed-copy\.pdf was changed after export/.test(v2 ?? ""), v2);
  const amberV2 = await qa(`return document.querySelector('[role="status"]').className.includes("e8a83a");`);
  check("verify", "and the result is shown as a warning", amberV2);
  await shot("pdf-changed");
  const stranger = path.join(downloads, "other.pdf");
  writeFileSync(stranger, "%PDF-1.4\n1 0 obj\n<</Title (Quarterly report)>>\nendobj\n");
  const v3 = await verifyFile(stranger);
  check("verify", "a PDF RUNA did not make is reported as such", /^Not verified: other\.pdf is not a RUNA attendance PDF\.$/.test(v3 ?? ""), v3);

  // 2. One professor, absences only.
  await qa(`q.set(q.field("Professor"), "Prof. A"); return true;`);
  await settle();
  const vis = await qa(`return q.find("legend", "Classes (").parentElement.querySelectorAll("input[type=checkbox]").length - 1;`);
  check("filters", "choosing a professor narrows the class list to theirs", vis === 2, vis);
  await qa(`return q.click(q.checkbox("ABSENT"));`);
  await settle();
  await shot("filters-prof-a-absent");
  const d2 = await exportAndRead("prof-a-absent");
  const got2 = d2.rows ? pick(d2.rows, "professor", "course", "date", "name", "status") : [];
  check("filters", "professor + status filter exports only that professor's absences", same(got2, ["Prof. A CS101 2026-10-05 A3 absent"]), JSON.stringify(got2));

  // 3. Summary by day over a date range, all professors.
  await qa(`q.set(q.field("Professor"), ""); return true;`);
  await settle();
  await qa(`q.click(q.checkbox("ABSENT")); q.click(q.find("label", "Each meeting (totals)").querySelector("input")); return true;`);
  await settle();
  const statusesHidden = await qa(`return !q.find("legend", "Statuses");`);
  check("filters", "status filter is hidden for the totals layout", statusesHidden);
  await qa(`q.set(q.field("Group by"), "date"); q.set(q.field("From"), "2026-10-06"); q.set(q.field("To"), "2026-10-07"); return true;`);
  await settle();
  await shot("filters-summary-range");
  const d3 = await exportAndRead("summary-by-day");
  const got3 = d3.rows ? table(d3.rows).map((o) => [o.date, o.course, o.present, o.late, o.absent, o.roster].join(" ")) : [];
  check("export", "summary by day: one row per meeting in range, counts right (incl. the 07:50 early check-in)", same(got3, ["2026-10-06 CS102 2 0 0 2", "2026-10-07 IT200 1 1 0 2"]), JSON.stringify(got3));
  check("export", "summary file name carries the dates", d3.file === "runa_attendance_summary_by_date_2026-10-06_2026-10-07.csv", d3.file);

  // 4. Summary by class, no range.
  await qa(`q.set(q.field("From"), ""); q.set(q.field("To"), ""); q.set(q.field("Group by"), "class"); return true;`);
  await settle();
  const d4 = await exportAndRead("summary-by-class");
  const got4 = d4.rows ? pick(d4.rows, "course", "date") : [];
  check("export", "summary by class: class then date", same(got4, ["CS101 2026-10-05", "CS101 2026-10-12", "CS102 2026-10-06", "IT200 2026-09-20", "IT200 2026-10-07"]), JSON.stringify(got4));

  // 5. Nothing matches: no file, a clear message.
  await qa(`q.set(q.field("From"), "2027-01-01"); return true;`);
  await settle();
  const before5 = readdirSync(downloads).length;
  await qa(`return q.click(${exportButton});`);
  const msg5 = await until(() => statusText().then((t) => (t && /No attendance/.test(t) ? t : null)), 15_000, 200);
  const amber = await qa(`return document.querySelector('[role="status"]').className.includes("e8a83a");`);
  check("edge", "the no-match message is shown as a warning, not a success", amber);
  await shot("no-match");
  check("edge", "a range with no meetings shows a message and downloads nothing", !!msg5 && readdirSync(downloads).length === before5, msg5);

  // 6. Over the 1000-row cap: the warning names the class.
  await qa(`q.set(q.field("From"), ""); q.click(q.find("label", "Select all").querySelector("input")); return true;`);
  await settle();
  const allOn = await qa(`return q.find("legend", "Classes (").textContent;`);
  check("edge", "Select all ticks every class", /\(4 of 4\)/.test(allOn), allOn);
  await qa(`for (const c of ["CS101 A", "CS102 B", "IT200 A"]) q.click(q.checkbox(c)); return true;`);
  await settle();
  const d6 = await exportAndRead("over-cap");
  await shot("over-cap-warning");
  check("edge", "a class over the listing cap still exports, with a warning naming it", !!d6.file && /IT999 Z; narrow the date range/.test(d6.status ?? ""), d6.status);

  // 7. No classes selected: the button is disabled.
  await qa(`q.click(q.find("label", "Select all").querySelector("input")); return true;`);
  await settle();
  const sel7 = await qa(`return { legend: q.find("legend", "Classes (").textContent, disabled: q.find("button", "Export CSV").disabled };`);
  if (!/\(0 of/.test(sel7.legend)) {
    await qa(`q.click(q.find("label", "Select all").querySelector("input")); return true;`);
    await settle();
  }
  const sel7b = await qa(`return { legend: q.find("legend", "Classes (").textContent, disabled: q.find("button", "Export CSV").disabled };`);
  check("edge", "with no classes ticked, Export CSV is disabled", /\(0 of 4\)/.test(sel7b.legend) && sel7b.disabled, JSON.stringify(sel7b));
  await shot("none-selected");

  // 8. Back to the list; the per-class Records export is unchanged.
  await qa(`return q.click(q.find("button", "All classes"));`);
  await until(() => qa(`return !!q.find("p", "CS101 A");`), 10_000, 200);
  await qa(`const row = q.find("p", "CS101 A").closest("div").parentElement; return q.click([...row.querySelectorAll("button")].find((b) => b.textContent.trim() === "Records"));`);
  const listed = await until(() => qa(`const p = q.find("p", "meeting"); return p && /2 meetings/.test(p.textContent) ? p.textContent : null;`), 20_000, 300);
  check("regression", "per-class Records still lists the class's meetings", !!listed, listed);
  await shot("class-records");
  const d8 = await exportAndRead("per-class-records");
  check("regression", "per-class Export CSV keeps its own columns and rows", d8.rows && same(d8.rows[0], ["date", "name", "student_no", "email", "status", "auto_status_before_correction", "correction_reason", "time_in", "time_out"]) && d8.rows.length === 7, d8.file);

  // 9. Professor: no admin export, and their Records (same refactored loader) still work.
  await qa(`return q.click(document.querySelector('button[title="Admin menu"]'));`);
  await settle();
  await qa(`return q.click(document.querySelector('polyline[points="16 17 21 12 16 7"]').closest("button"));`);
  await until(() => qa(`return !!q.find('[role="tab"]', "Faculty");`), 20_000, 300);
  await qa(`q.click(q.find('[role="tab"]', "Faculty")); return true;`);
  await settle();
  await qa(`q.set(q.field("Faculty code"), ${JSON.stringify(cs101.facultyCode)}); return true;`);
  await qa(`return q.click(q.find("button", "Sign in as faculty"));`);
  const inProf = await until(() => qa(`return !!document.querySelector('button[title="RECORDS"]');`), 30_000, 300);
  check("professor", "Prof. A signs in through the faculty form", inProf);
  await qa(`return q.click(document.querySelector('button[title="RECORDS"]'));`);
  const profRecords = await until(() => qa(`const p = q.find("p", "meeting"); return p && /[0-9]+ meetings? with/.test(p.textContent) ? p.textContent : null;`), 20_000, 300);
  check("professor", "the professor's Records tab lists their meetings", !!profRecords, profRecords);
  await shot("professor-records");
  await qa(`return q.click(document.querySelector('button[title="CLASSES"]'));`);
  await settle();
  const profExport = await qa(`return !!q.find("button", "Export attendance");`);
  check("professor", "professors do not get the admin export", !profExport);
  await shot("professor-classes");
} catch (e) {
  check("driver", "the run finished without a driver error", false, e.stack ?? e);
  await shot("driver-error").catch(() => {});
} finally {
  console.log(`privacy notice accepted ${consentAccepted} time(s)`);
  const s = summary();
  console.log(`\n${s.passed} passed, ${s.failed} failed`);
  console.log(`screenshots: ${shots}`);
  console.log(`downloads: ${downloads}`);
  await js("window.close()").catch(() => {});
  await until(() => Promise.race([app.done, sleep(500).then(() => null)]), 20_000, 200);
  for (const p of mainProcesses(appDir)) killTree(p.pid);
  cloud.kill();
  writeFileSync(path.join(path.dirname(path.dirname(exe)), "export-ui-validation.json"), JSON.stringify({ exe: path.basename(exe), at: new Date().toISOString(), ...s, out, results }, null, 2));
  process.exit(s.failed ? 1 : 0);
}
