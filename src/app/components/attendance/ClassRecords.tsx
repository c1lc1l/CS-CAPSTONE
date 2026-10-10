import { useEffect, useMemo, useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import type { ElectronClassRow, ElectronOverride, ElectronRosterRow } from "../../../types/electron";
import {
  computeMeetingStatus,
  manilaParts,
  meetingWindowsOn,
  summarizeMeeting,
  type AttendanceSession,
  type MeetingWindow,
  type StudentMeetingStatus,
} from "../../attendance/attendanceStatus";
import { scheduleOf } from "../../hooks/useClassAttendance";
import { buildCsv, triggerCsvDownload } from "../../lib/csv";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

interface Meeting {
  /** Lab-local calendar day, YYYY-MM-DD */
  date: string;
  window: MeetingWindow;
  rows: StudentMeetingStatus[];
}

function hm(ms: number | null): string {
  return ms === null ? "" : new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" });
}

/**
 * Past meetings for a class. Only days with at least one check-in are
 * listed, so a day the class never met is not reported as everyone absent.
 */
export function ClassRecords({ cls }: { cls: ElectronClassRow }) {
  const api = useElectron();
  const [roster, setRoster] = useState<ElectronRosterRow[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [overrides, setOverrides] = useState<ElectronOverride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const [rosterRows, sessionRows, overrideRows] = await Promise.all([
          api.roster.list(cls.id),
          api.attendance.list(cls.comlabId, 1000, { classId: cls.id }),
          api.overrides.list(cls.id).catch(() => [] as ElectronOverride[]),
        ]);
        if (!alive) return;
        setRoster(rosterRows);
        setOverrides(overrideRows);
        setSessions(
          sessionRows
            .filter((r) => r.studentEmail && r.timeIn)
            .map((r) => ({
              studentEmail: r.studentEmail as string,
              timeIn: Date.parse(r.timeIn as string),
              timeOut: r.timeOut ? Date.parse(r.timeOut) : null,
              lastSeenAt: r.lastSeenAt ? Date.parse(r.lastSeenAt) : null,
            }))
            .filter((s) => !Number.isNaN(s.timeIn)),
        );
        setError(null);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Could not load records.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, cls.id, cls.comlabId]);

  const schedule = useMemo(() => scheduleOf(cls), [cls]);

  const meetings: Meeting[] = useMemo(() => {
    // A day is a meeting once someone checked in or the professor corrected a record on it, so a
    // day the class never met is not reported as everyone absent.
    const dates = new Set<string>();
    for (const s of sessions) dates.add(manilaParts(s.timeIn).date);
    for (const o of overrides) dates.add(o.date);
    const out: Meeting[] = [];
    for (const date of dates) {
      for (const window of meetingWindowsOn(schedule, date)) {
        const forThis = overrides
          .filter((o) => o.date === date)
          .map((o) => ({ studentEmail: o.studentEmail, status: o.status, reason: o.reason, setBy: o.setBy }));
        // Evaluate just after the meeting ended so no-shows count as absent, not pending.
        const rows = computeMeetingStatus(schedule, roster, sessions, window.end + 60_000, { window, overrides: forThis });
        if (rows.length > 0) out.push({ date, window, rows });
      }
    }
    return out.sort((a, b) => b.window.start - a.window.start);
  }, [schedule, roster, sessions, overrides]);

  const exportCsv = () => {
    const rows: string[][] = [];
    for (const m of meetings) {
      for (const r of m.rows) {
        rows.push([
          m.date,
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
    triggerCsvDownload(
      `runa_attendance_${cls.courseCode.replace(/\s+/g, "")}_${cls.section || "all"}.csv`,
      buildCsv([["date", "name", "student_no", "email", "status", "auto_status_before_correction", "correction_reason", "time_in", "time_out"], ...rows]),
    );
  };

  if (loading) return <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>Loading records…</p>;
  if (error) return <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>{error}</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          {meetings.length} meeting{meetings.length === 1 ? "" : "s"} with check-ins. Days with no check-ins are not listed.
        </p>
        <button
          type="button"
          disabled={meetings.length === 0}
          onClick={exportCsv}
          className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-40"
          style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
        >
          Export CSV
        </button>
      </div>
      <div className={ADMIN_PANEL_CLASS} style={ADMIN_PANEL_STYLE}>
        <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "11px" }}>
          <thead>
            <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
              {["Date", "Present", "Late", "Excused", "Absent", "Left early", "Walk-ins", "Roster"].map((h) => (
                <th key={h} className="px-4 py-3 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {meetings.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-[#4a6080]">
                  No meetings recorded for this class yet.
                </td>
              </tr>
            )}
            {meetings.map((m) => {
              const s = summarizeMeeting(m.rows);
              return (
                <tr key={`${m.date}-${m.window.start}`} className="border-t" style={{ borderColor: "#1a2640" }}>
                  <td className="px-4 py-2.5 text-[#c5d5ea]">{m.date}{m.window.extra ? " · make-up" : ""}</td>
                  <td className="px-4 py-2.5 text-[#4ac77e]">{s.present}</td>
                  <td className="px-4 py-2.5 text-[#e8a83a]">{s.late}</td>
                  <td className="px-4 py-2.5 text-[#7eb5f5]">{s.excused}</td>
                  <td className="px-4 py-2.5 text-[#e05c6a]">{s.absent}</td>
                  <td className="px-4 py-2.5 text-[#e8821a]">{s.leftEarly}</td>
                  <td className="px-4 py-2.5 text-[#7eb5f5]">{s.walkIn}</td>
                  <td className="px-4 py-2.5 text-[#8fa6c4]">{s.rosterSize}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
