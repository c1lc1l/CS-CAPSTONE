/**
 * Admin attendance export: filter, order and flatten meetings from many classes into CSV rows.
 * Must stay free of runtime imports (tests load it through node's type stripping).
 */
import type { AttendanceStatus, MeetingSummary, StudentMeetingStatus } from "./attendanceStatus";

export interface ExportMeeting {
  professor: string;
  courseCode: string;
  section: string;
  subject: string;
  /** YYYY-MM-DD, lab local */
  date: string;
  makeUp: boolean;
  summary: MeetingSummary;
  rows: StudentMeetingStatus[];
}

export interface ExportOptions {
  /** YYYY-MM-DD inclusive; empty = open-ended */
  from: string;
  to: string;
  /** Detail only; empty = every status */
  statuses: AttendanceStatus[];
  layout: "detail" | "summary";
  groupBy: "professor" | "class" | "date";
}

const LEAD = ["professor", "course", "section", "subject", "date", "make_up"];
const DETAIL_HEADER = [...LEAD, "name", "student_no", "email", "status", "auto_status_before_correction", "correction_reason", "time_in", "time_out"];
const SUMMARY_HEADER = [...LEAD, "present", "late", "excused", "absent", "left_early", "walk_ins", "roster"];

/** HH:MM in lab time, blank when there is no time. */
export function hm(ms: number | null): string {
  return ms === null ? "" : new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" });
}

const cmp = (a: string, b: string) => a.localeCompare(b);
const classKey = (m: ExportMeeting) => `${m.courseCode} ${m.section}`;

function compareMeetings(groupBy: ExportOptions["groupBy"]) {
  return (a: ExportMeeting, b: ExportMeeting): number => {
    if (groupBy === "professor") return cmp(a.professor, b.professor) || cmp(classKey(a), classKey(b)) || cmp(a.date, b.date);
    if (groupBy === "class") return cmp(classKey(a), classKey(b)) || cmp(a.date, b.date);
    return cmp(a.date, b.date) || cmp(a.professor, b.professor) || cmp(classKey(a), classKey(b));
  };
}

/** Header row first, then one row per student per meeting (detail) or per meeting (summary). */
export function buildAttendanceExport(meetings: ExportMeeting[], opts: ExportOptions): string[][] {
  const picked = meetings
    .filter((m) => (!opts.from || m.date >= opts.from) && (!opts.to || m.date <= opts.to))
    .sort(compareMeetings(opts.groupBy));
  const lead = (m: ExportMeeting) => [m.professor, m.courseCode, m.section, m.subject, m.date, m.makeUp ? "yes" : ""];

  if (opts.layout === "summary") {
    return [
      SUMMARY_HEADER,
      ...picked.map((m) => {
        const s = m.summary;
        return [...lead(m), ...[s.present, s.late, s.excused, s.absent, s.leftEarly, s.walkIn, s.rosterSize].map(String)];
      }),
    ];
  }

  const out = [DETAIL_HEADER];
  for (const m of picked) {
    const rows = m.rows
      .filter((r) => opts.statuses.length === 0 || opts.statuses.includes(r.status))
      .sort((a, b) => cmp(a.fullName, b.fullName));
    for (const r of rows) {
      out.push([
        ...lead(m),
        r.fullName,
        r.studentNo,
        r.studentEmail,
        r.status,
        r.override ? r.autoStatus : "",
        r.override?.reason ?? "",
        hm(r.timeIn),
        hm(r.timeOut),
      ]);
    }
  }
  return out;
}
