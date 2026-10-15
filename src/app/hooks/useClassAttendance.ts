import { useCallback, useEffect, useMemo, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import type { ElectronClassRow, ElectronOverride, ElectronRosterRow } from "../../types/electron";
import {
  computeMeetingStatus,
  manilaDayStart,
  relevantWindow,
  summarizeMeeting,
  type AttendanceSession,
  type ClassSchedule,
  type CorrectedStatus,
  type MeetingSummary,
  type MeetingWindow,
  type StudentMeetingStatus,
} from "../attendance/attendanceStatus";
import { isPageHidden } from "../lib/visibility";

/** A class row as the pure attendance logic needs it. */
export function scheduleOf(cls: ElectronClassRow): ClassSchedule {
  return {
    days: cls.days,
    startTime: cls.startTime,
    endTime: cls.endTime,
    lateGraceMin: cls.lateGraceMin,
    termStart: cls.termStart || null,
    termEnd: cls.termEnd || null,
    exceptions: (cls.exceptions ?? []).map((e) => ({
      id: e.id,
      date: e.date,
      kind: e.kind,
      startTime: e.startTime || undefined,
      endTime: e.endTime || undefined,
      note: e.note,
    })),
  };
}

export interface ClassAttendance {
  roster: ElectronRosterRow[];
  rows: StudentMeetingStatus[];
  summary: MeetingSummary;
  /** The meeting being shown: the one in session, else the latest finished today, else the next. */
  window: MeetingWindow | null;
  /** True when the class has a meeting today (otherwise rows is empty). */
  meetsToday: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Professor corrections for the meeting being shown. */
  correct: (studentEmail: string, status: CorrectedStatus, reason: string) => Promise<void>;
  clearCorrection: (studentEmail: string) => Promise<void>;
}

const POLL_MS = 15_000;

/**
 * Roster-based attendance for the meeting of a class that is relevant now: loads the roster, the
 * class-linked check-ins and the professor's corrections, and re-derives each student's status
 * every 15 s.
 */
export function useClassAttendance(cls: ElectronClassRow | null): ClassAttendance {
  const api = useElectron();
  const [roster, setRoster] = useState<ElectronRosterRow[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [overrides, setOverrides] = useState<ElectronOverride[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const classId = cls?.id ?? null;
  const comlabId = cls?.comlabId ?? null;
  const schedule = useMemo(() => (cls ? scheduleOf(cls) : null), [cls]);
  const win = useMemo(() => (schedule ? relevantWindow(schedule, now) : null), [schedule, now]);
  const date = win?.date ?? null;

  const refresh = useCallback(async () => {
    if (classId === null || comlabId === null) return;
    try {
      const since = date ? new Date(manilaDayStart(date)).toISOString() : new Date(Date.now() - 24 * 3_600_000).toISOString();
      const [rosterRows, sessionRows, overrideRows] = await Promise.all([
        api.roster.list(classId),
        api.attendance.list(comlabId, 500, { classId, since }),
        api.overrides.list(classId, date ?? undefined).catch(() => [] as ElectronOverride[]),
      ]);
      setRoster(rosterRows);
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
      setOverrides(overrideRows);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load attendance.");
    } finally {
      setLoading(false);
    }
  }, [api, classId, comlabId, date]);

  useEffect(() => {
    setRoster([]);
    setSessions([]);
    setOverrides([]);
    if (classId === null) return;
    setLoading(true);
    void refresh();
    const t = setInterval(() => { if (!isPageHidden()) void refresh(); }, POLL_MS);
    return () => clearInterval(t);
  }, [classId, refresh]);

  const rows = useMemo(() => {
    if (!schedule || !win) return [];
    const forThisMeeting = overrides
      .filter((o) => o.date === win.date)
      .map((o) => ({ studentEmail: o.studentEmail, status: o.status, reason: o.reason, setBy: o.setBy }));
    return computeMeetingStatus(schedule, roster, sessions, now, { window: win, overrides: forThisMeeting });
  }, [schedule, win, roster, sessions, overrides, now]);

  const summary = useMemo(() => summarizeMeeting(rows), [rows]);

  const correct = useCallback(
    async (studentEmail: string, status: CorrectedStatus, reason: string) => {
      if (classId === null || !win) throw new Error("There is no meeting to correct.");
      await api.overrides.set({ classId, date: win.date, studentEmail, status, reason });
      await refresh();
    },
    [api, classId, win, refresh],
  );

  const clearCorrection = useCallback(
    async (studentEmail: string) => {
      if (classId === null || !win) return;
      await api.overrides.clear({ classId, date: win.date, studentEmail });
      await refresh();
    },
    [api, classId, win, refresh],
  );

  return { roster, rows, summary, window: win, meetsToday: win !== null, loading, error, refresh, correct, clearCorrection };
}
