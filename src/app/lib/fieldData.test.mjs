/**
 *   node --no-warnings src/app/lib/fieldData.test.mjs
 */

import assert from "node:assert/strict";
import { buildFieldSessions, fieldSessionsToRows, FIELD_CSV_HEADERS, newExportSalt, pseudonym } from "./fieldData.ts";

let passed = 0;
let failed = 0;
const pending = [];

function test(name, fn) {
  pending.push(
    Promise.resolve()
      .then(fn)
      .then(
        () => {
          console.log(`  PASS  ${name}`);
          passed += 1;
        },
        (err) => {
          console.log(`  FAIL  ${name}`);
          console.log(`        ${err.message}`);
          failed += 1;
        },
      ),
  );
}

const T0 = 1_760_000_000_000;
const min = (n) => T0 + n * 60_000;
const row = (n, eventType, user = "a@x.ph", extra = {}) => ({
  createdAt: min(n),
  eventType,
  actorUserId: user,
  actorRole: "student",
  workstationId: "PC-05@08",
  ...extra,
});

console.log("fieldData");

test("splits one student's rows into sessions at each login", () => {
  const audit = [
    row(0, "login"),
    row(5, "presence_heartbeat"),
    row(60, "login"),
    row(65, "presence_heartbeat"),
    row(70, "presence_heartbeat"),
  ];
  const s = buildFieldSessions(audit, []);
  assert.equal(s.length, 2);
  assert.equal(s[0].startedAt, min(0));
  assert.equal(s[0].endedAt, min(5));
  assert.equal(s[1].startedAt, min(60));
  assert.equal(s[0].partial, false);
});

test("rows before any login form a partial session", () => {
  const s = buildFieldSessions([row(0, "presence_heartbeat"), row(5, "presence_heartbeat")], []);
  assert.equal(s.length, 1);
  assert.equal(s[0].partial, true);
});

test("ignores non-student actors, single-row sessions, and keeps students apart", () => {
  const audit = [
    row(0, "login", "a@x.ph"),
    row(5, "presence_heartbeat", "a@x.ph"),
    row(1, "login", "admin@x.ph", { actorRole: "admin" }),
    row(2, "presence_heartbeat", "admin@x.ph", { actorRole: "admin" }),
    row(3, "login", "lonely@x.ph"),
    row(4, "login", "b@x.ph"),
    row(9, "presence_heartbeat", "b@x.ph"),
  ];
  const s = buildFieldSessions(audit, []);
  assert.deepEqual(s.map((x) => x.userId).sort(), ["a@x.ph", "b@x.ph"]);
});

test("duration is measured to the session's last row, not to the export time", () => {
  const s = buildFieldSessions([row(0, "login"), row(30, "presence_heartbeat")], []);
  assert.equal(Math.round(s[0].record.session_duration_min), 30);
});

test("joins the matching check-in for comlab, workstation and class", () => {
  const audit = [row(0, "login"), row(5, "presence_heartbeat")];
  const att = [
    { studentEmail: "A@X.PH", comlabId: "08", workstationLabel: "PC-05", classId: 7, timeIn: min(-2), timeOut: null },
    { studentEmail: "a@x.ph", comlabId: "09", workstationLabel: "PC-01", classId: 9, timeIn: min(500), timeOut: null },
  ];
  const [s] = buildFieldSessions(audit, att);
  assert.equal(s.comlabId, "08");
  assert.equal(s.workstation, "PC-05");
  assert.equal(s.classId, 7);
});

test("pseudonyms are stable within a salt, differ across salts, and hide the email", async () => {
  const a1 = await pseudonym("salt1", "a@x.ph", "U");
  const a2 = await pseudonym("salt1", "A@X.PH", "U");
  const b = await pseudonym("salt2", "a@x.ph", "U");
  assert.equal(a1, a2);
  assert.notEqual(a1, b);
  assert.doesNotMatch(a1, /a@x\.ph/);
  assert.match(a1, /^U-[0-9a-f]{10}$/);
  assert.notEqual(newExportSalt(), newExportSalt());
});

test("csv rows: header first, email blank by default, ground_truth blank, flagged rows carry policy", async () => {
  const audit = [row(0, "login"), row(5, "presence_heartbeat", "a@x.ph", { eventType: "url_blocked" })];
  const sessions = buildFieldSessions(audit, []);
  const scores = new Map([
    [
      `a@x.ph|${sessions[0].startedAt}`,
      {
        probability: 0.91234,
        band: "malicious",
        topFeatures: [{ feature: "blocked_url_count", importance: 0.4, value: 1 }],
      },
    ],
  ]);
  const rows = await fieldSessionsToRows(sessions, scores, { includeEmail: false, salt: "s" });
  assert.deepEqual(rows[0], FIELD_CSV_HEADERS);
  const rec = Object.fromEntries(FIELD_CSV_HEADERS.map((h, i) => [h, rows[1][i]]));
  assert.equal(rec.student_email, "");
  assert.equal(rec.ground_truth, "");
  assert.equal(rec.model_band, "malicious");
  assert.equal(rec.model_probability, "0.912");
  assert.equal(rec.behavior, "risky_url");
  assert.match(rec.policy_basis, /ISO\/IEC 27001:2022 A\.8\.23/);
  assert.equal(rows[1].length, FIELD_CSV_HEADERS.length);

  const withEmail = await fieldSessionsToRows(sessions, scores, { includeEmail: true, salt: "s" });
  assert.equal(withEmail[1][FIELD_CSV_HEADERS.indexOf("student_email")], "a@x.ph");
});

test("unscored sessions leave model columns blank; benign sessions carry no policy", async () => {
  const sessions = buildFieldSessions([row(0, "login"), row(5, "presence_heartbeat")], []);
  const unscored = await fieldSessionsToRows(sessions, new Map(), { includeEmail: false, salt: "s" });
  const u = Object.fromEntries(FIELD_CSV_HEADERS.map((h, i) => [h, unscored[1][i]]));
  assert.equal(u.model_band, "");
  assert.equal(u.behavior, "");

  const benign = await fieldSessionsToRows(
    sessions,
    new Map([[`a@x.ph|${sessions[0].startedAt}`, { probability: 0.05, band: "benign", topFeatures: [{ feature: "usb_insert_count", importance: 1, value: 0 }] }]]),
    { includeEmail: false, salt: "s" },
  );
  const b = Object.fromEntries(FIELD_CSV_HEADERS.map((h, i) => [h, benign[1][i]]));
  assert.equal(b.behavior, "");
  assert.equal(b.policy_basis, "");
});

test("longest idle stretch comes from heartbeat idle seconds and is exported as an informational column", async () => {
  const hb = (m, idleSec) => row(m, "presence_heartbeat", "a@x.ph", { detail: JSON.stringify({ idleSec }) });
  const sessions = buildFieldSessions([row(0, "login", "a@x.ph"), hb(5, 30), hb(10, 1800), hb(15, 60)], []);
  assert.equal(sessions[0].maxIdleMin, 30);
  const rows = await fieldSessionsToRows(sessions, new Map(), { includeEmail: false, salt: "s" });
  const col = FIELD_CSV_HEADERS.indexOf("max_idle_min");
  assert.ok(col > 0);
  assert.equal(rows[1][col], "30");
  assert.ok(!FIELD_CSV_HEADERS.slice(col + 1).includes("max_idle_min"));
});

test("no idle reading means a blank, not zero", () => {
  const s = buildFieldSessions([row(0, "login"), row(5, "presence_heartbeat")], []);
  assert.equal(s[0].maxIdleMin, null);
});

await Promise.all(pending);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
