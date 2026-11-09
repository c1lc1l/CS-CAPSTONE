/**
 * Tests for the admin attendance export rows.
 *
 *   node --no-warnings src/app/attendance/attendanceExport.test.mjs
 */

import assert from "node:assert/strict";
import { buildAttendanceExport } from "./attendanceExport.ts";

const summary = { present: 1, late: 1, excused: 0, absent: 0, leftEarly: 0, walkIn: 0, pending: 0, rosterSize: 2 };
const row = (fullName, status, extra = {}) => ({
  studentEmail: `${fullName.toLowerCase()}@x.edu`,
  fullName,
  studentNo: "1",
  status,
  autoStatus: status,
  timeIn: null,
  timeOut: null,
  onRoster: true,
  ...extra,
});
const meeting = (professor, courseCode, date, makeUp = false) => ({
  professor,
  courseCode,
  section: "A",
  subject: "S",
  date,
  makeUp,
  summary,
  rows: [row("Zed", "late"), row("Amy", "present", { autoStatus: "absent", override: { status: "present", reason: "medical" } })],
});

const data = [
  meeting("Prof B", "CS101", "2026-10-02"),
  meeting("Prof A", "CS202", "2026-10-03", true),
  meeting("Prof A", "CS101", "2026-10-01"),
];
const base = { from: "", to: "", statuses: [], layout: "detail", groupBy: "professor" };
const col = (rows, name) => rows.slice(1).map((r) => r[rows[0].indexOf(name)]);

// Detail, by professor: professor → class → date, students by name; correction columns filled.
{
  const rows = buildAttendanceExport(data, base);
  assert.equal(rows[0][0], "professor");
  assert.deepEqual(col(rows, "professor"), ["Prof A", "Prof A", "Prof A", "Prof A", "Prof B", "Prof B"]);
  assert.deepEqual(col(rows, "course"), ["CS101", "CS101", "CS202", "CS202", "CS101", "CS101"]);
  assert.deepEqual(col(rows, "name").slice(0, 2), ["Amy", "Zed"]);
  assert.equal(rows[1][rows[0].indexOf("auto_status_before_correction")], "absent");
  assert.equal(rows[1][rows[0].indexOf("correction_reason")], "medical");
  assert.equal(rows[3][rows[0].indexOf("make_up")], "yes");
}

// By class, then by date.
assert.deepEqual(col(buildAttendanceExport(data, { ...base, layout: "summary", groupBy: "class" }), "date"), ["2026-10-01", "2026-10-02", "2026-10-03"]);
assert.deepEqual(col(buildAttendanceExport(data, { ...base, layout: "summary", groupBy: "date" }), "date"), ["2026-10-01", "2026-10-02", "2026-10-03"]);

// Date range is inclusive.
assert.deepEqual(col(buildAttendanceExport(data, { ...base, layout: "summary", from: "2026-10-02", to: "2026-10-02" }), "date"), ["2026-10-02"]);

// Status filter keeps only matching students.
assert.deepEqual(col(buildAttendanceExport(data, { ...base, statuses: ["late"] }), "status"), ["late", "late", "late"]);

// Summary: one row per meeting with counts.
{
  const rows = buildAttendanceExport(data, { ...base, layout: "summary" });
  assert.equal(rows.length, 4);
  assert.equal(rows[1][rows[0].indexOf("roster")], "2");
}

// Nothing matches: header only.
assert.equal(buildAttendanceExport(data, { ...base, from: "2027-01-01" }).length, 1);

console.log("attendance export: ok");
