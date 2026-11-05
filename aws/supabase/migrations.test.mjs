/**
 * Runs the real SQL bundle in an in-process Postgres (PGlite) and checks the
 * constraints the app depends on. Catches syntax errors, ordering mistakes and
 * non-idempotent statements before they reach a Supabase project.
 *
 *   node aws/supabase/migrations.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const bundle = readFileSync(fileURLToPath(new URL("./ALL_MIGRATIONS.sql", import.meta.url)), "utf8");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

async function freshDb() {
  const db = new PGlite();
  // Supabase ships these roles; plain Postgres does not.
  await db.exec("create role anon; create role authenticated;");
  return db;
}

async function rejects(db, sql, pattern) {
  try {
    await db.exec(sql);
  } catch (e) {
    assert.match(String(e.message), pattern);
    return;
  }
  assert.fail(`expected failure: ${sql}`);
}

console.log("sql migrations");

const db = await freshDb();

await test("the bundle applies cleanly to an empty database", async () => {
  await db.exec(bundle);
});

await test("the bundle is idempotent (second run changes nothing and does not fail)", async () => {
  await db.exec(bundle);
});

await test("every RUNA table has row level security on", async () => {
  const r = await db.query("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
  const expected = [
    "access_codes", "accounts", "approval_requests", "attendance_overrides", "audit_log", "auth_failures", "blocked_domains",
    "class_exceptions", "class_roster", "classes", "consents", "exam_mode", "lab_attendance_sessions",
    "policy_adoption", "runa_knowledge_chunks", "stations",
  ];
  assert.deepEqual(r.rows.map((x) => x.tablename).sort(), expected);
  for (const row of r.rows) assert.equal(row.rowsecurity, true, row.tablename);
});

await test("anon and authenticated roles have no table privileges", async () => {
  const r = await db.query(
    "select table_name, grantee from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon','authenticated')",
  );
  assert.deepEqual(r.rows, []);
});

await test("columns the Lambdas read and write exist", async () => {
  const need = {
    audit_log: ["event_description", "threat_level", "workstation_id", "confidence_score"],
    lab_attendance_sessions: ["class_id", "last_seen_at", "professor_name"],
    classes: ["days", "start_time", "end_time", "late_grace_min", "professor_email"],
    stations: ["hostname", "comlab_id", "pc_label", "assigned_at", "last_seen_at"],
    exam_mode: ["comlab_id", "enabled", "ends_at", "class_id"],
    policy_adoption: ["behavior_id", "status", "document_ref"],
    accounts: ["email", "role", "display_name", "active"],
    consents: ["user_email", "version", "accepted_at"],
    access_codes: ["code", "comlab_id", "expires_at", "max_uses", "used_count"],
    attendance_overrides: ["class_id", "meeting_date", "student_email", "status", "reason", "set_by"],
    class_exceptions: ["class_id", "exception_date", "kind", "start_time", "end_time"],
    classes: ["term_start", "term_end"],
    stations: ["auto_start", "kiosk", "lock_until_sign_in", "machine_guid", "guid_changed_at"],
    auth_failures: ["id", "bucket", "at"],
  };
  for (const [table, cols] of Object.entries(need)) {
    const r = await db.query("select column_name from information_schema.columns where table_schema='public' and table_name=$1", [table]);
    const have = new Set(r.rows.map((x) => x.column_name));
    for (const c of cols) assert.ok(have.has(c), `${table}.${c} missing`);
  }
});

await test("two machines cannot hold the same PC label in one lab, but can in different labs", async () => {
  await db.exec("delete from stations");
  await db.exec("insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('A','08','PC-01', now())");
  await rejects(db, "insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('B','08','PC-01', now())", /duplicate key|unique/i);
  await db.exec("insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('C','09','PC-01', now())");
});

await test("registered-but-unassigned machines do not hold a label", async () => {
  await db.exec("insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('D','08','PC-01', null)");
  await db.exec("insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('E','08','PC-01', null)");
});

await test("a confirmed policy must cite a document; a proposed one need not", async () => {
  await db.exec("insert into policy_adoption (behavior_id, status) values ('usb_insertion', 'proposed-baseline')");
  await rejects(db, "insert into policy_adoption (behavior_id, status, document_ref) values ('risky_url', 'confirmed', '   ')", /confirmed_needs_document|check/i);
  await db.exec("insert into policy_adoption (behavior_id, status, document_ref) values ('risky_url', 'confirmed', 'PCU AUP sec 4')");
  await rejects(db, "insert into policy_adoption (behavior_id, status) values ('x', 'maybe')", /check/i);
});

await test("a class roster rejects duplicate students and cascades on class delete", async () => {
  await db.exec("insert into classes (course_code, professor_email, comlab_id, start_time, end_time) values ('CS401','p@x.ph','08','09:00','12:00')");
  const cid = (await db.query("select id from classes limit 1")).rows[0].id;
  await db.exec(`insert into class_roster (class_id, student_email) values (${cid}, 'a@x.ph')`);
  await rejects(db, `insert into class_roster (class_id, student_email) values (${cid}, 'a@x.ph')`, /duplicate key|unique/i);
  await db.exec(`delete from classes where id = ${cid}`);
  assert.equal((await db.query("select count(*)::int as n from class_roster")).rows[0].n, 0);
});

await test("class codes: unique per column, and re-running the bundle gives code-less classes codes", async () => {
  await db.exec("insert into classes (course_code, professor_email, comlab_id, start_time, end_time) values ('CODELESS','p@x.ph','08','09:00','10:00')");
  assert.equal((await db.query("select join_code from classes where course_code = 'CODELESS'")).rows[0].join_code, null);
  await db.exec(bundle);
  const r = (await db.query("select join_code, faculty_code from classes where course_code = 'CODELESS'")).rows[0];
  assert.match(r.join_code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
  assert.match(r.faculty_code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
  await db.exec("insert into classes (course_code, professor_email, comlab_id, start_time, end_time, join_code) values ('A1','p@x.ph','08','09:00','10:00','ZZZZZZ')");
  await rejects(db, "insert into classes (course_code, professor_email, comlab_id, start_time, end_time, join_code) values ('A2','p@x.ph','08','09:00','10:00','ZZZZZZ')", /duplicate key|unique/i);
  await db.exec("delete from classes where course_code in ('CODELESS','A1')");
});

await test("accounts: roles are restricted and emails must be lowercase", async () => {
  await db.exec("insert into accounts (email, role) values ('p@pcu.edu.ph', 'professor')");
  await rejects(db, "insert into accounts (email, role) values ('x@pcu.edu.ph', 'superuser')", /check/i);
  await rejects(db, "insert into accounts (email, role) values ('Mixed@pcu.edu.ph', 'student')", /check|accounts_email_lowercase/i);
  await rejects(db, "insert into accounts (email, role) values ('p@pcu.edu.ph', 'admin')", /duplicate key|unique/i);
});

await test("consent is recorded once per person per notice version", async () => {
  await db.exec("insert into consents (user_email, version) values ('a@pcu.edu.ph', 'v2')");
  await db.exec("insert into consents (user_email, version) values ('a@pcu.edu.ph', 'v3')");
  await db.exec("insert into consents (user_email, version) values ('b@pcu.edu.ph', 'v2')");
  await rejects(db, "insert into consents (user_email, version) values ('a@pcu.edu.ph', 'v2')", /duplicate key|unique/i);
});

await test("visitor codes: limited use count", async () => {
  await db.exec("insert into access_codes (code, comlab_id, issued_by, expires_at) values ('ABC123', '08', 'p@pcu.edu.ph', now() + interval '1 hour')");
  await rejects(db, "insert into access_codes (code, comlab_id, issued_by, expires_at, max_uses) values ('ZZZ999', '08', 'p', now(), 0)", /check/i);
  await rejects(db, "insert into access_codes (code, comlab_id, issued_by, expires_at, max_uses) values ('ZZZ998', '08', 'p', now(), 500)", /check/i);
});

await test("attendance overrides need a real reason and are unique per student per meeting", async () => {
  await db.exec("delete from classes");
  await db.exec("insert into classes (course_code, professor_email, comlab_id, start_time, end_time) values ('CS1','p@x.ph','08','09:00','10:00')");
  const cid = (await db.query("select id from classes limit 1")).rows[0].id;
  await db.exec(`insert into attendance_overrides (class_id, meeting_date, student_email, status, reason, set_by) values (${cid}, '2026-10-14', 'a@x.ph', 'excused', 'Medical certificate', 'p@x.ph')`);
  await rejects(db, `insert into attendance_overrides (class_id, meeting_date, student_email, status, reason, set_by) values (${cid}, '2026-10-14', 'a@x.ph', 'present', 'again', 'p@x.ph')`, /duplicate key|unique/i);
  await rejects(db, `insert into attendance_overrides (class_id, meeting_date, student_email, status, reason, set_by) values (${cid}, '2026-10-15', 'a@x.ph', 'excused', '   ', 'p@x.ph')`, /check/i);
  await rejects(db, `insert into attendance_overrides (class_id, meeting_date, student_email, status, reason, set_by) values (${cid}, '2026-10-15', 'a@x.ph', 'asleep', 'x', 'p@x.ph')`, /check/i);
  await db.exec(`delete from classes where id = ${cid}`);
  assert.equal((await db.query("select count(*)::int as n from attendance_overrides")).rows[0].n, 0, "cascades with the class");
});

await test("class exceptions: a make-up meeting needs sensible times; a cancellation does not", async () => {
  await db.exec("insert into classes (course_code, professor_email, comlab_id, start_time, end_time) values ('CS2','p@x.ph','08','09:00','10:00')");
  const cid = (await db.query("select id from classes limit 1")).rows[0].id;
  await db.exec(`insert into class_exceptions (class_id, exception_date, kind) values (${cid}, '2026-10-21', 'cancelled')`);
  await db.exec(`insert into class_exceptions (class_id, exception_date, kind, start_time, end_time) values (${cid}, '2026-10-22', 'extra', '13:00', '15:00')`);
  await rejects(db, `insert into class_exceptions (class_id, exception_date, kind) values (${cid}, '2026-10-23', 'extra')`, /check|extra_needs_times/i);
  await rejects(db, `insert into class_exceptions (class_id, exception_date, kind, start_time, end_time) values (${cid}, '2026-10-23', 'extra', '15:00', '13:00')`, /check|extra_needs_times/i);
  await rejects(db, `insert into class_exceptions (class_id, exception_date, kind) values (${cid}, '2026-10-24', 'postponed')`, /check/i);
});

await test("stations default to no remote settings turned on", async () => {
  await db.exec("insert into stations (hostname, comlab_id, pc_label) values ('DEFAULTS','09','PC-09')");
  const r = (await db.query("select auto_start, kiosk, lock_until_sign_in, machine_guid from stations where hostname = 'DEFAULTS'")).rows[0];
  assert.deepEqual(r, { auto_start: false, kiosk: false, lock_until_sign_in: false, machine_guid: "" });
});

await test("012: a retried operation is one row, and rows with no operation id never collide", async () => {
  const add = (op) => db.exec(`insert into lab_attendance_sessions (student_email, comlab_id, time_in, client_op_id) values ('a@x.ph','08',now(),${op}) on conflict (client_op_id) do nothing`);
  await db.exec("delete from lab_attendance_sessions");
  await add("'op-1'");
  await add("'op-1'");
  await add("null");
  await add("null");
  assert.equal((await db.query("select count(*)::int as n from lab_attendance_sessions")).rows[0].n, 3);
  await db.exec("delete from lab_attendance_sessions");
});

await test("012: a station row created by an assignment has no last-seen time", async () => {
  await db.exec("delete from stations");
  await db.exec("insert into stations (hostname, comlab_id, pc_label, assigned_at) values ('NEW','08','PC-01', now())");
  assert.equal((await db.query("select last_seen_at from stations")).rows[0].last_seen_at, null);
  await db.exec("delete from stations");
});

await test("exam_mode requires an end time", async () => {
  await rejects(db, "insert into exam_mode (comlab_id, enabled) values ('08', true)", /null value|not-null/i);
});

await test("audit_log accepts a row with every field the Lambda sends", async () => {
  await db.exec(
    `insert into audit_log (event_type, actor_user_id, actor_role, detail, event_description, threat_level, workstation_id, risk_tier, confidence_score)
     values ('login','a@x.ph','student','{}','Login','low','PC-LAB@08','low',0.9)`,
  );
  await rejects(db, "insert into audit_log (event_type, actor_user_id, actor_role, detail, threat_level) values ('x','a','student','d','severe')", /check/i);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
