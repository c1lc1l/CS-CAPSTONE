/**
 * Admin attendance export, end to end below the UI: the renderer's export code -> the real compiled IPC
 * handlers -> the real Lambda handlers (aws/lambda/local_cloud.py, in-memory database) -> CSV.
 * Not covered: the React form itself, AWS and Supabase.
 *
 *   npm run build:electron && node --no-warnings electron/integration/attendanceExport.test.mjs
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const dir = mkdtempSync(path.join(os.tmpdir(), "runa-attendance-export-"));
const bundle = path.join(dir, "renderer.cjs");

await build({
  stdin: {
    contents: `export { exportAttendance } from "./src/app/components/attendance/AttendanceExport.tsx";
               export { buildCsv, parseCsv } from "./src/app/lib/csv.ts";`,
    resolveDir: repo,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  jsx: "automatic",
  outfile: bundle,
  logLevel: "silent",
});

const cloud = spawn(process.env.PCU_TEST_PYTHON || "python", [path.join(repo, "aws", "lambda", "local_cloud.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] });
const port = await new Promise((resolve, reject) => {
  let out = "";
  cloud.stdout.on("data", (d) => {
    out += d;
    const m = /local cloud on (\d+)/.exec(out);
    if (m) resolve(m[1]);
  });
  cloud.on("exit", (code) => reject(new Error(`local cloud exited (${code})`)));
  setTimeout(() => reject(new Error("local cloud did not start")), 20_000);
});

const proc = await new Promise((resolve) => {
  const child = spawn(process.execPath, ["--no-warnings", path.join(here, "attendanceExport.scenarios.cjs"), dir, port, bundle], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d));
  child.stderr.on("data", (d) => (stderr += d));
  const t = setTimeout(() => child.kill(), 120_000);
  child.on("exit", () => {
    clearTimeout(t);
    resolve({ stdout, stderr });
  });
});
cloud.kill();
rmSync(dir, { recursive: true, force: true, maxRetries: 3 });

const line = proc.stdout.split("\n").find((l) => l.startsWith("RESULT "));
if (!line) {
  console.log(`  FAIL  scenario produced no result: ${proc.stderr.slice(0, 600)}`);
  process.exit(1);
}
const r = JSON.parse(line.slice(7));
if (r.harnessError) {
  console.log(`  FAIL  ${r.harnessError}`);
  process.exit(1);
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}
/** Rows as objects keyed by the header, for readable assertions. */
const table = (rows) => rows.slice(1).map((row) => Object.fromEntries(rows[0].map((h, i) => [h, row[i]])));
const pick = (rows, ...keys) => table(rows).map((o) => keys.map((k) => o[k]).join(" "));

console.log("admin attendance export (renderer -> IPC -> real handlers)");

test("the classes an admin created come back from the real handlers", () => {
  assert.equal(r.classesListed, 4);
});

test("detail grouped by professor: professor, then class, then date, then student", () => {
  assert.deepEqual(pick(r.detailByProfessor.rows, "professor", "course", "date", "name", "status"), [
    "Prof. A CS101 2026-10-05 A1 present",
    "Prof. A CS101 2026-10-05 A2 late",
    "Prof. A CS101 2026-10-05 A3 absent",
    "Prof. A CS101 2026-10-12 A1 present",
    "Prof. A CS101 2026-10-12 A2 present",
    "Prof. A CS101 2026-10-12 A3 excused",
    "Prof. A CS102 2026-10-06 A1 present",
    "Prof. A CS102 2026-10-06 A4 present",
    "Prof. B IT200 2026-09-20 B1 present",
    "Prof. B IT200 2026-09-20 B2 absent",
    "Prof. B IT200 2026-10-07 B1 present",
    "Prof. B IT200 2026-10-07 B2 late",
  ]);
});

test("an admin's correction is exported with what the check-ins said and the reason", () => {
  const a3 = table(r.detailByProfessor.rows).find((o) => o.date === "2026-10-12" && o.name === "A3");
  assert.equal(a3.status, "excused");
  assert.equal(a3.auto_status_before_correction, "absent");
  assert.equal(a3.correction_reason, "medical certificate");
});

test("times are lab time (Asia/Manila)", () => {
  const a2 = table(r.detailByProfessor.rows).find((o) => o.date === "2026-10-05" && o.name === "A2");
  assert.equal(a2.time_in, "08:30");
  assert.equal(a2.time_out, "09:58");
});

test("one professor's classes with a status filter: only that professor's absences", () => {
  assert.deepEqual(pick(r.profAAbsent.rows, "professor", "course", "date", "name"), ["Prof. A CS101 2026-10-05 A3"]);
});

test("summary by day within a date range: one row per meeting, counts right, days outside left out", () => {
  assert.deepEqual(table(r.summaryByDate.rows).map((o) => [o.date, o.course, o.present, o.late, o.absent, o.roster].join(" ")), [
    "2026-10-06 CS102 2 0 0 2",
    "2026-10-07 IT200 1 1 0 2",
  ]);
});

test("a student who checked in early on the first day of the range is still counted", () => {
  const a4 = table(r.summaryByDate.rows).find((o) => o.course === "CS102");
  assert.equal(a4.present, "2", "the 07:50 check-in on 2026-10-06 was dropped by the date filter");
});

test("summary grouped by class: class, then date", () => {
  assert.deepEqual(pick(r.summaryByClass.rows, "course", "date"), [
    "CS101 2026-10-05",
    "CS101 2026-10-12",
    "CS102 2026-10-06",
    "IT200 2026-09-20",
    "IT200 2026-10-07",
  ]);
});

test("a class over the 1000-row listing cap is reported as possibly incomplete", () => {
  assert.deepEqual(r.big.truncated, ["IT999 Z"]);
  assert.deepEqual(r.detailByProfessor.truncated, []);
});

test("the CSV opens in Excel: UTF-8 BOM, commas quoted, and it parses back to the same rows", () => {
  assert.equal(r.csv.bom, true);
  assert.equal(r.csv.quotedComma, true);
  assert.equal(r.csv.roundTrip, true);
});

test("the read-only PDF is for administrators only, and bad input is refused", () => {
  assert.deepEqual(r.pdf.stranger, { ok: false, reason: "not_runa" });
  assert.equal(r.pdf.notBytes, "invalid_request");
  assert.equal(r.pdf.badRequest, "invalid_request");
  assert.equal(r.pdf.professorSignedIn, true);
  assert.equal(r.pdf.professorExport, "You do not have permission to view these records.");
  assert.equal(r.pdf.professorVerify, "You do not have permission to view these records.");
  assert.equal(r.pdf.signedOutVerify, "Sign in to view these records.");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
