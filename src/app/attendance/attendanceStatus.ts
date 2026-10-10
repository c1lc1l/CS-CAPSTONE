/**
 * attendanceStatus.ts
 *
 * Pure attendance logic for class meetings. No imports and no enums so node can run
 * attendanceStatus.test.mjs directly.
 *
 * Time. Class schedules are written in lab local time (Asia/Manila, UTC+8, no daylight saving).
 * Everything here converts through that fixed offset, so the answer does not depend on what
 * timezone a PC's clock happens to be set to. The same rules run in the cloud
 * (aws/lambda/runa_policy_handler.py); schedule_cases.json is the contract both are tested against.
 *
 * A "meeting" is one class on one calendar day. A class normally meets on its weekdays within its
 * term, minus cancelled dates, plus any make-up ("extra") meetings, which stand on their own.
 */

export type AttendanceStatus =
  | "present"
  | "late"
  | "absent"
  | "excused"
  | "left_early"
  | "walk_in"
  | "pending";

export type CorrectedStatus = "present" | "late" | "absent" | "excused";

export interface ClassException {
  id?: number;
  /** YYYY-MM-DD, lab local */
  date: string;
  kind: "cancelled" | "extra";
  /** "HH:MM", extra meetings only */
  startTime?: string;
  endTime?: string;
  note?: string;
}

export interface ClassSchedule {
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  /** "HH:MM" */
  startTime: string;
  endTime: string;
  lateGraceMin: number;
  /** YYYY-MM-DD; empty or absent means no bound */
  termStart?: string | null;
  termEnd?: string | null;
  exceptions?: ClassException[];
}

export interface RosterEntry {
  studentEmail: string;
  studentNo?: string;
  fullName?: string;
}

export interface AttendanceSession {
  studentEmail: string;
  /** epoch ms */
  timeIn: number;
  timeOut: number | null;
  /** epoch ms of the last heartbeat from the student's machine, when known */
  lastSeenAt?: number | null;
}

/** A professor's correction for one student at one meeting. */
export interface AttendanceOverride {
  studentEmail: string;
  status: CorrectedStatus;
  reason: string;
  setBy?: string;
}

export interface StudentMeetingStatus {
  studentEmail: string;
  fullName: string;
  studentNo: string;
  /** Final status: the professor's correction if there is one, otherwise what the check-ins say. */
  status: AttendanceStatus;
  /** What the check-ins alone say, before any correction. */
  autoStatus: AttendanceStatus;
  override?: { status: CorrectedStatus; reason: string; setBy?: string };
  timeIn: number | null;
  timeOut: number | null;
  onRoster: boolean;
}

export interface MeetingSummary {
  present: number;
  late: number;
  excused: number;
  absent: number;
  leftEarly: number;
  walkIn: number;
  pending: number;
  rosterSize: number;
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export const MANILA_OFFSET_MS = 8 * 60 * 60_000;
const MIN = 60_000;

/** Early check-in window before the scheduled start. */
export const EARLY_CHECKIN_MIN = 15;
/** Leaving more than this long before the end counts as left_early. */
export const LEFT_EARLY_MIN = 15;
/** An open session whose machine has been silent this long is treated as ended (heartbeats run every 5-10 min). */
export const STALE_SESSION_MS = 20 * 60_000;

export interface ManilaParts {
  /** YYYY-MM-DD */
  date: string;
  /** 0 = Sunday */
  dow: number;
  /** minutes since local midnight */
  minutes: number;
}

export function manilaParts(ms: number): ManilaParts {
  const d = new Date(ms + MANILA_OFFSET_MS);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return { date: `${y}-${mo}-${da}`, dow: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Epoch ms of 00:00 lab-local time on a YYYY-MM-DD date. */
export function manilaDayStart(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) - MANILA_OFFSET_MS;
}

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
function dowOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function hm(v: string): number {
  const [h, m] = v.split(":");
  return Number(h) * 60 + Number(m ?? 0);
}

export interface MeetingWindow {
  /** YYYY-MM-DD */
  date: string;
  start: number;
  end: number;
  /** Earliest check-in that still belongs to this meeting. */
  opens: number;
  /** True for a make-up meeting */
  extra: boolean;
}

function makeWindow(date: string, startMin: number, endMin: number, extra: boolean): MeetingWindow {
  const day = manilaDayStart(date);
  return {
    date,
    start: day + startMin * MIN,
    end: day + endMin * MIN,
    // The early-open window never reaches back before local midnight.
    opens: day + Math.max(0, startMin - EARLY_CHECKIN_MIN) * MIN,
    extra,
  };
}

/** Every meeting of this class on one lab-local date. */
export function meetingWindowsOn(schedule: ClassSchedule, date: string): MeetingWindow[] {
  const exceptions = schedule.exceptions ?? [];
  const inTerm = (!schedule.termStart || date >= schedule.termStart) && (!schedule.termEnd || date <= schedule.termEnd);
  const cancelled = exceptions.some((e) => e.date === date && e.kind === "cancelled");
  const out: MeetingWindow[] = [];
  if (schedule.days.includes(dowOf(date)) && inTerm && !cancelled) {
    out.push(makeWindow(date, hm(schedule.startTime), hm(schedule.endTime), false));
  }
  for (const e of exceptions) {
    if (e.date === date && e.kind === "extra" && e.startTime && e.endTime) {
      out.push(makeWindow(date, hm(e.startTime), hm(e.endTime), true));
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The meeting in session at `now` (including its early-open window), if any. */
export function windowAt(schedule: ClassSchedule, now: number): MeetingWindow | null {
  // Whole-minute comparison, matching the cloud, so a few seconds past the end do not disagree.
  const minute = Math.floor(now / MIN) * MIN;
  const { date } = manilaParts(minute);
  const hits = meetingWindowsOn(schedule, date).filter((w) => minute >= w.opens && minute <= w.end);
  return hits.length ? hits.reduce((a, b) => (b.end > a.end ? b : a)) : null;
}

/** Minutes until the current meeting ends, or null if none is in session. */
export function minutesLeft(schedule: ClassSchedule, now: number): number | null {
  const w = windowAt(schedule, now);
  if (!w) return null;
  return Math.floor((w.end - Math.floor(now / MIN) * MIN) / MIN);
}

/**
 * The meeting a roster view should show right now: the one in session, else the most recent one that
 * has finished today, else the next one today. Null when the class does not meet today.
 */
export function relevantWindow(schedule: ClassSchedule, now: number): MeetingWindow | null {
  const active = windowAt(schedule, now);
  if (active) return active;
  const { date } = manilaParts(now);
  const today = meetingWindowsOn(schedule, date);
  const past = today.filter((w) => w.end < now);
  if (past.length) return past[past.length - 1];
  return today[0] ?? null;
}

/** True if a check-in at `at` falls inside the meeting window. */
export function sessionBelongsToMeeting(win: MeetingWindow, at: number): boolean {
  return at >= win.opens && at <= win.end;
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

function normEmail(e: string): string {
  return e.trim().toLowerCase();
}

/**
 * When the student actually left. A closed session uses its time_out. An open one whose machine
 * went quiet (lid shut, power cut, crash) ended when it was last seen, not never.
 */
export function effectiveTimeOut(s: AttendanceSession, now: number): number | null {
  if (s.timeOut !== null) return s.timeOut;
  if (s.lastSeenAt != null && now - s.lastSeenAt > STALE_SESSION_MS) return s.lastSeenAt;
  return null;
}

export interface MeetingOptions {
  /** Which meeting to compute. Defaults to the one relevant at `now`. */
  window?: MeetingWindow | null;
  /** The professor's corrections for THIS meeting's date. */
  overrides?: AttendanceOverride[];
}

export function computeMeetingStatus(
  schedule: ClassSchedule,
  roster: RosterEntry[],
  sessions: AttendanceSession[],
  now: number,
  opts: MeetingOptions = {},
): StudentMeetingStatus[] {
  const win = opts.window === undefined ? relevantWindow(schedule, now) : opts.window;
  if (!win) return [];

  // First in-window check-in per student; the last one decides time_out.
  const byStudent = new Map<string, AttendanceSession[]>();
  for (const s of sessions) {
    if (!sessionBelongsToMeeting(win, s.timeIn)) continue;
    const key = normEmail(s.studentEmail);
    byStudent.set(key, [...(byStudent.get(key) ?? []), s]);
  }

  const lateAfter = win.start + schedule.lateGraceMin * MIN;
  const leftBefore = win.end - LEFT_EARLY_MIN * MIN;
  const meetingOver = now > win.end;
  const overrides = new Map((opts.overrides ?? []).map((o) => [normEmail(o.studentEmail), o]));

  const arrival = (list: AttendanceSession[] | undefined) => {
    if (!list || list.length === 0) return { arrived: false, timeIn: null as number | null, timeOut: null as number | null };
    const sorted = [...list].sort((a, b) => a.timeIn - b.timeIn);
    const last = sorted[sorted.length - 1];
    return { arrived: true, timeIn: sorted[0].timeIn, timeOut: effectiveTimeOut(last, now) };
  };

  const auto = (a: ReturnType<typeof arrival>): AttendanceStatus => {
    if (!a.arrived) return meetingOver ? "absent" : "pending";
    if (a.timeOut !== null && a.timeOut < leftBefore) return "left_early";
    if ((a.timeIn as number) > lateAfter) return "late";
    return "present";
  };

  const out: StudentMeetingStatus[] = [];
  const seen = new Set<string>();

  for (const r of roster) {
    const key = normEmail(r.studentEmail);
    if (seen.has(key)) continue;
    seen.add(key);
    const a = arrival(byStudent.get(key));
    const autoStatus = auto(a);
    const o = overrides.get(key);
    out.push({
      studentEmail: r.studentEmail,
      fullName: r.fullName ?? "",
      studentNo: r.studentNo ?? "",
      status: o ? o.status : autoStatus,
      autoStatus,
      override: o ? { status: o.status, reason: o.reason, setBy: o.setBy } : undefined,
      timeIn: a.timeIn,
      timeOut: a.timeOut,
      onRoster: true,
    });
  }

  // Anyone who checked in during the meeting but is not on the roster.
  for (const [key, list] of byStudent) {
    if (seen.has(key)) continue;
    const a = arrival(list);
    out.push({
      studentEmail: list[0].studentEmail,
      fullName: "",
      studentNo: "",
      status: "walk_in",
      autoStatus: "walk_in",
      timeIn: a.timeIn,
      timeOut: a.timeOut,
      onRoster: false,
    });
  }

  return out;
}

export function summarizeMeeting(rows: StudentMeetingStatus[]): MeetingSummary {
  const s: MeetingSummary = {
    present: 0,
    late: 0,
    excused: 0,
    absent: 0,
    leftEarly: 0,
    walkIn: 0,
    pending: 0,
    rosterSize: rows.filter((r) => r.onRoster).length,
  };
  for (const r of rows) {
    if (r.status === "present") s.present += 1;
    else if (r.status === "late") s.late += 1;
    else if (r.status === "excused") s.excused += 1;
    else if (r.status === "absent") s.absent += 1;
    else if (r.status === "left_early") s.leftEarly += 1;
    else if (r.status === "walk_in") s.walkIn += 1;
    else s.pending += 1;
  }
  return s;
}

/** Class (if any) in session in `comlabId` at `now`, including the early check-in window and make-up meetings. */
export function findActiveClass<T extends { comlabId: string } & ClassSchedule>(
  classes: T[],
  comlabId: string,
  now: number,
): T | null {
  for (const c of classes) {
    if (c.comlabId !== comlabId) continue;
    if (windowAt(c, now)) return c;
  }
  return null;
}
