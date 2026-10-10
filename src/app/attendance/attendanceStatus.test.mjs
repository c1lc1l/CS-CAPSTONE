/**
 * Tests for the class attendance logic.
 *
 *   node --no-warnings src/app/attendance/attendanceStatus.test.mjs
 *
 * Imports the TypeScript source directly via node's type stripping (Node >= 22.18), so the module
 * must stay free of enums and imports. All times are lab local time (Asia/Manila, UTC+8): the
 * helpers build them from UTC so the results do not depend on the machine running the tests.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  computeMeetingStatus,
  summarizeMeeting,
  findActiveClass,
  effectiveTimeOut,
  meetingWindowsOn,
  windowAt,
  minutesLeft,
  relevantWindow,
  manilaParts,
  manilaDayStart,
  STALE_SESSION_MS,
} from "./attendanceStatus.ts";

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

/** Lab local time on 2026-10-14 (a Wednesday) as epoch ms. */
const at = (h, m = 0, day = 14) => Date.UTC(2026, 9, day, h - 8, m);
const schedule = { days: [3], startTime: "09:00", endTime: "12:00", lateGraceMin: 15 };

const roster = [
  { studentEmail: "a@x.ph", fullName: "A" },
  { studentEmail: "b@x.ph", fullName: "B" },
  { studentEmail: "c@x.ph", fullName: "C" },
  { studentEmail: "d@x.ph", fullName: "D" },
];

const statusOf = (rows, email) => rows.find((r) => r.studentEmail === email)?.status;

console.log("attendanceStatus");

// ---------------------------------------------------------------------------
// The contract shared with the Lambda
// ---------------------------------------------------------------------------

const fixture = JSON.parse(readFileSync(new URL("./schedule_cases.json", import.meta.url), "utf8"));

function parseLocal(text) {
  const [date, time] = text.split("T");
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return Date.UTC(y, mo - 1, d, h - 8, mi);
}

test("every shared schedule case gives the same answer as the cloud's rules", () => {
  assert.ok(fixture.cases.length >= 20);
  for (const c of fixture.cases) {
    const sched = {
      days: c.class.days,
      startTime: c.class.start,
      endTime: c.class.end,
      lateGraceMin: 15,
      termStart: c.class.termStart ?? null,
      termEnd: c.class.termEnd ?? null,
      exceptions: (c.exceptions ?? []).map((e) => ({ date: e.date, kind: e.kind, startTime: e.start, endTime: e.end })),
    };
    assert.equal(minutesLeft(sched, parseLocal(c.at)), c.minutesLeft, c.name);
    assert.equal(windowAt(sched, parseLocal(c.at)) !== null, c.minutesLeft !== null, `${c.name}: windowAt agrees`);
  }
});

test("the early-open window in the fixture matches the code", () => {
  assert.equal(fixture.earlyOpenMinutes, 15);
  assert.equal(meetingWindowsOn(schedule, "2026-10-14")[0].start - meetingWindowsOn(schedule, "2026-10-14")[0].opens, 15 * 60_000);
});

// ---------------------------------------------------------------------------
// Time handling
// ---------------------------------------------------------------------------

test("lab time is fixed UTC+8, whatever the machine's timezone", () => {
  // 16:30 UTC on the 13th is 00:30 on the 14th in Manila.
  assert.deepEqual(manilaParts(Date.UTC(2026, 9, 13, 16, 30)), { date: "2026-10-14", dow: 3, minutes: 30 });
  assert.deepEqual(manilaParts(Date.UTC(2026, 9, 14, 15, 59)), { date: "2026-10-14", dow: 3, minutes: 23 * 60 + 59 });
  assert.equal(manilaDayStart("2026-10-14"), Date.UTC(2026, 9, 13, 16, 0));
  assert.equal(manilaParts(manilaDayStart("2026-12-31")).date, "2026-12-31", "round trip");
  assert.equal(manilaParts(Date.UTC(2026, 11, 31, 16, 0)).date, "2027-01-01", "year rollover");
});

test("a few seconds past the end still count as the same minute, like the cloud", () => {
  assert.notEqual(windowAt(schedule, at(12, 0) + 30_000), null);
  assert.equal(windowAt(schedule, at(12, 1)), null);
});

// ---------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------

test("on time before grace ends is present", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: "a@x.ph", timeIn: at(9, 10), timeOut: null }], at(10));
  assert.equal(statusOf(rows, "a@x.ph"), "present");
});

test("early check-in inside the 15 min window is present", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: "a@x.ph", timeIn: at(8, 50), timeOut: null }], at(10));
  assert.equal(statusOf(rows, "a@x.ph"), "present");
});

test("after grace is late", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: "b@x.ph", timeIn: at(9, 16), timeOut: null }], at(10));
  assert.equal(statusOf(rows, "b@x.ph"), "late");
});

test("not checked in while class running is pending; after the end it is absent", () => {
  assert.equal(statusOf(computeMeetingStatus(schedule, roster, [], at(10)), "c@x.ph"), "pending");
  assert.equal(statusOf(computeMeetingStatus(schedule, roster, [], at(12, 30)), "c@x.ph"), "absent");
});

test("leaving more than 15 min early is left_early; within 15 min of the end stays present", () => {
  const left = (out) => statusOf(computeMeetingStatus(schedule, roster, [{ studentEmail: "d@x.ph", timeIn: at(9), timeOut: out }], at(12, 30)), "d@x.ph");
  assert.equal(left(at(10, 30)), "left_early");
  assert.equal(left(at(11, 50)), "present");
});

test("a checked-in student who is not on the roster is a walk_in", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: "z@x.ph", timeIn: at(9, 5), timeOut: null }], at(10));
  const z = rows.find((r) => r.studentEmail === "z@x.ph");
  assert.equal(z.status, "walk_in");
  assert.equal(z.onRoster, false);
});

test("email matching ignores case and whitespace", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: " A@X.PH ", timeIn: at(9), timeOut: null }], at(10));
  assert.equal(statusOf(rows, "a@x.ph"), "present");
  assert.equal(rows.some((r) => r.status === "walk_in"), false);
});

test("sessions from outside the window are ignored", () => {
  const rows = computeMeetingStatus(schedule, roster, [{ studentEmail: "a@x.ph", timeIn: at(7), timeOut: at(8) }], at(12, 30));
  assert.equal(statusOf(rows, "a@x.ph"), "absent");
});

test("re-login keeps the first time_in and the last time_out", () => {
  const rows = computeMeetingStatus(
    schedule,
    roster,
    [
      { studentEmail: "a@x.ph", timeIn: at(9, 2), timeOut: at(9, 40) },
      { studentEmail: "a@x.ph", timeIn: at(9, 45), timeOut: null },
    ],
    at(10),
  );
  const a = rows.find((r) => r.studentEmail === "a@x.ph");
  assert.equal(a.status, "present");
  assert.equal(a.timeIn, at(9, 2));
  assert.equal(a.timeOut, null);
});

test("no meeting on a day the class does not meet returns nothing", () => {
  assert.deepEqual(computeMeetingStatus(schedule, roster, [], at(10, 0, 12)), []);
});

test("an open session whose machine went quiet counts as ended at its last heartbeat", () => {
  const rows = computeMeetingStatus(
    schedule,
    roster,
    [{ studentEmail: "d@x.ph", timeIn: at(9), timeOut: null, lastSeenAt: at(9, 30) }],
    at(11),
  );
  const d = rows.find((r) => r.studentEmail === "d@x.ph");
  assert.equal(d.timeOut, at(9, 30));
  assert.equal(d.status, "left_early");
});

test("an open session that is still reporting is not treated as ended", () => {
  const rows = computeMeetingStatus(
    schedule,
    roster,
    [{ studentEmail: "d@x.ph", timeIn: at(9), timeOut: null, lastSeenAt: at(10, 55) }],
    at(11),
  );
  const d = rows.find((r) => r.studentEmail === "d@x.ph");
  assert.equal(d.timeOut, null);
  assert.equal(d.status, "present");
});

test("effectiveTimeOut: closed wins, unknown heartbeat stays open, stale closes at last seen", () => {
  const now = at(12);
  assert.equal(effectiveTimeOut({ studentEmail: "a", timeIn: 1, timeOut: 5, lastSeenAt: 1 }, now), 5);
  assert.equal(effectiveTimeOut({ studentEmail: "a", timeIn: 1, timeOut: null }, now), null);
  assert.equal(effectiveTimeOut({ studentEmail: "a", timeIn: 1, timeOut: null, lastSeenAt: null }, now), null);
  assert.equal(effectiveTimeOut({ studentEmail: "a", timeIn: 1, timeOut: null, lastSeenAt: now - STALE_SESSION_MS }, now), null);
  assert.equal(effectiveTimeOut({ studentEmail: "a", timeIn: 1, timeOut: null, lastSeenAt: now - STALE_SESSION_MS - 1 }, now), now - STALE_SESSION_MS - 1);
});

// ---------------------------------------------------------------------------
// Professor corrections
// ---------------------------------------------------------------------------

test("a correction replaces the status but keeps what the check-ins said", () => {
  const rows = computeMeetingStatus(schedule, roster, [], at(12, 30), {
    overrides: [{ studentEmail: "C@x.ph", status: "excused", reason: "Medical certificate", setBy: "p@x.ph" }],
  });
  const c = rows.find((r) => r.studentEmail === "c@x.ph");
  assert.equal(c.status, "excused");
  assert.equal(c.autoStatus, "absent");
  assert.deepEqual(c.override, { status: "excused", reason: "Medical certificate", setBy: "p@x.ph" });
  assert.equal(statusOf(rows, "a@x.ph"), "absent", "other students are untouched");
});

test("a correction can also upgrade a late student to present, or downgrade a present one", () => {
  const sessions = [
    { studentEmail: "a@x.ph", timeIn: at(9, 30), timeOut: null },
    { studentEmail: "b@x.ph", timeIn: at(9), timeOut: null },
  ];
  const rows = computeMeetingStatus(schedule, roster, sessions, at(10), {
    overrides: [
      { studentEmail: "a@x.ph", status: "present", reason: "Network outage at login" },
      { studentEmail: "b@x.ph", status: "absent", reason: "Left immediately" },
    ],
  });
  assert.equal(statusOf(rows, "a@x.ph"), "present");
  assert.equal(rows.find((r) => r.studentEmail === "a@x.ph").autoStatus, "late");
  assert.equal(statusOf(rows, "b@x.ph"), "absent");
});

test("a correction for someone not on the roster is ignored", () => {
  const rows = computeMeetingStatus(schedule, roster, [], at(10), {
    overrides: [{ studentEmail: "ghost@x.ph", status: "present", reason: "n/a" }],
  });
  assert.equal(rows.some((r) => r.studentEmail === "ghost@x.ph"), false);
});

test("the summary counts excused separately and uses final statuses", () => {
  const rows = computeMeetingStatus(
    schedule,
    roster,
    [
      { studentEmail: "a@x.ph", timeIn: at(9, 5), timeOut: null },
      { studentEmail: "b@x.ph", timeIn: at(9, 30), timeOut: null },
      { studentEmail: "d@x.ph", timeIn: at(9), timeOut: at(10) },
      { studentEmail: "z@x.ph", timeIn: at(9, 5), timeOut: null },
    ],
    at(12, 30),
    { overrides: [{ studentEmail: "c@x.ph", status: "excused", reason: "Excused by dean" }] },
  );
  assert.deepEqual(summarizeMeeting(rows), { present: 1, late: 1, excused: 1, absent: 0, leftEarly: 1, walkIn: 1, pending: 0, rosterSize: 4 });
});

// ---------------------------------------------------------------------------
// Calendar: terms, cancellations, make-up meetings
// ---------------------------------------------------------------------------

test("a cancelled day has no meeting, so nobody is marked absent", () => {
  const s = { ...schedule, exceptions: [{ date: "2026-10-14", kind: "cancelled" }] };
  assert.deepEqual(computeMeetingStatus(s, roster, [], at(12, 30)), []);
  assert.equal(relevantWindow(s, at(10)), null);
});

test("outside the term there is no meeting", () => {
  assert.deepEqual(computeMeetingStatus({ ...schedule, termEnd: "2026-10-07" }, roster, [], at(12, 30)), []);
  assert.deepEqual(computeMeetingStatus({ ...schedule, termStart: "2026-10-21" }, roster, [], at(10)), []);
});

test("a make-up meeting on a non-class day takes attendance on its own times", () => {
  const s = { ...schedule, exceptions: [{ date: "2026-10-13", kind: "extra", startTime: "13:00", endTime: "15:00" }] };
  const sessions = [
    { studentEmail: "a@x.ph", timeIn: at(13, 5, 13), timeOut: null },
    { studentEmail: "b@x.ph", timeIn: at(13, 40, 13), timeOut: null },
  ];
  const rows = computeMeetingStatus(s, roster, sessions, at(15, 30, 13));
  assert.equal(statusOf(rows, "a@x.ph"), "present");
  assert.equal(statusOf(rows, "b@x.ph"), "late");
  assert.equal(statusOf(rows, "c@x.ph"), "absent");
});

test("two meetings on one day are separate: a check-in counts only toward the one it falls in", () => {
  const s = { ...schedule, exceptions: [{ date: "2026-10-14", kind: "extra", startTime: "14:00", endTime: "16:00" }] };
  const sessions = [{ studentEmail: "a@x.ph", timeIn: at(9, 5), timeOut: at(11, 55) }];
  const [regular, extra] = meetingWindowsOn(s, "2026-10-14");
  assert.equal(statusOf(computeMeetingStatus(s, roster, sessions, at(17), { window: regular }), "a@x.ph"), "present");
  assert.equal(statusOf(computeMeetingStatus(s, roster, sessions, at(17), { window: extra }), "a@x.ph"), "absent");
});

test("relevantWindow: the one in session, else the last finished today, else the next", () => {
  const s = { ...schedule, exceptions: [{ date: "2026-10-14", kind: "extra", startTime: "14:00", endTime: "16:00" }] };
  assert.equal(relevantWindow(s, at(10)).extra, false);
  assert.equal(relevantWindow(s, at(14, 30)).extra, true);
  assert.equal(relevantWindow(s, at(12, 30)).extra, false, "between them: the one that just finished");
  assert.equal(relevantWindow(s, at(17)).extra, true, "after both: the last one");
  assert.equal(relevantWindow(s, at(7)).extra, false, "before both: the first upcoming one");
});

// ---------------------------------------------------------------------------
// Finding the class for a check-in
// ---------------------------------------------------------------------------

test("findActiveClass matches lab and time, including the early window and make-up meetings", () => {
  const classes = [
    { id: "c1", comlabId: "08", ...schedule },
    { id: "c2", comlabId: "09", ...schedule },
    { id: "c3", comlabId: "08", days: [], startTime: "13:00", endTime: "14:00", lateGraceMin: 10, exceptions: [{ date: "2026-10-14", kind: "extra", startTime: "13:00", endTime: "14:00" }] },
  ];
  assert.equal(findActiveClass(classes, "08", at(8, 50))?.id, "c1");
  assert.equal(findActiveClass(classes, "08", at(8, 30)), null);
  assert.equal(findActiveClass(classes, "09", at(10))?.id, "c2");
  assert.equal(findActiveClass(classes, "10", at(10)), null);
  assert.equal(findActiveClass(classes, "08", at(12, 1)), null);
  assert.equal(findActiveClass(classes, "08", at(13, 30))?.id, "c3", "a make-up meeting is found");
});

test("a cancelled class is not found, so a student is recorded as a walk-in rather than against it", () => {
  const classes = [{ id: "c1", comlabId: "08", ...schedule, exceptions: [{ date: "2026-10-14", kind: "cancelled" }] }];
  assert.equal(findActiveClass(classes, "08", at(10)), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
