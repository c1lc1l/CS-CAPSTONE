import { useCallback, useEffect, useState } from "react";
import { Lock, Unlock } from "lucide-react";
import { useElectron } from "../../ipc/useElectron";
import { useNotificationContext } from "../../providers/NotificationProvider";
import { getComlab } from "../../data/comlabs";
import type { ElectronExamReport, ElectronExamState } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";
import { isPageHidden } from "../../lib/visibility";

const MONO = ADMIN_FONT_MONO;
const DURATIONS = [30, 60, 90, 120, 180, 240];

function isActive(s: ElectronExamState | null, now: number): boolean {
  return !!s && s.enabled && now < s.endsAt;
}

function remaining(endsAt: number, now: number): string {
  const mins = Math.max(0, Math.ceil((endsAt - now) / 60_000));
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

/**
 * Exam mode switch for one comlab. While on, student PCs in that lab keep
 * their clipboard empty (no copy-paste in any app). Alt-tab is not affected.
 */
export function ExamModeControl({ comlabId, classId }: { comlabId: string; classId?: number | null }) {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [state, setState] = useState<ElectronExamState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [duration, setDuration] = useState(120);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ElectronExamReport | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api.exam.get(comlabId));
    } catch {
      /* keep the last known state; the next poll retries */
    }
    setNow(Date.now());
  }, [api, comlabId]);

  useEffect(() => {
    setState(null);
    setConfirming(false);
    void load();
    const t = setInterval(() => { if (!isPageHidden()) void load(); }, 15_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const set = async (enabled: boolean) => {
    setBusy(true);
    try {
      const next = await api.exam.set({ comlabId, enabled, durationMin: duration, classId: classId ?? null });
      setState(next);
      setNow(Date.now());
      setConfirming(false);
      pushToast(
        enabled
          ? `Exam mode ON for ${getComlab(comlabId).label}. Student PCs apply it within about 15 seconds.`
          : `Exam mode OFF for ${getComlab(comlabId).label}.`,
        enabled ? "warn" : "info",
      );
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not change exam mode.", "error");
    } finally {
      setBusy(false);
    }
  };

  const on = isActive(state, now);

  // The last exam that has finished: how often each student tried to copy or paste, counts only.
  const lastExam = state && state.startedAt > 0 && !on ? state : null;
  const showReport = async () => {
    if (!lastExam) return;
    setReportError(null);
    try {
      setReport(
        await api.exam.report({
          comlabId,
          classId: lastExam.classId ?? undefined,
          since: new Date(lastExam.startedAt).toISOString(),
          until: new Date(Math.min(lastExam.endsAt, Date.now())).toISOString(),
        }),
      );
    } catch (e) {
      setReportError(e instanceof Error ? e.message : "Could not load the summary.");
    }
  };
  const color = on ? "#e8821a" : "#4a6080";

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4`} style={{ ...ADMIN_PANEL_STYLE, borderColor: on ? "#e8821a66" : ADMIN_PANEL_STYLE.borderColor }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {on ? <Lock size={18} style={{ color }} /> : <Unlock size={18} style={{ color }} />}
          <div>
            <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>
              Exam mode · {getComlab(comlabId).label}
            </p>
            <p style={{ fontFamily: MONO, fontSize: "10px", color }}>
              {on ? `ON — copy-paste disabled · ${remaining(state?.endsAt ?? now, now)} left` : "OFF — copy-paste allowed"}
            </p>
          </div>
        </div>

        {on ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void set(false)}
            className="rounded-sm border px-4 py-2 uppercase tracking-widest disabled:opacity-50"
            style={{ borderColor: "#e8821a", color: "#e8821a", fontFamily: MONO, fontSize: "10px" }}
          >
            {busy ? "Working…" : "End exam mode"}
          </button>
        ) : confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="rounded-sm border px-2 py-2 text-[#c5d5ea]"
              style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "11px" }}
              aria-label="Exam duration"
            >
              {DURATIONS.map((m) => (
                <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void set(true)}
              className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
              style={{ background: "#e8821a", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
            >
              {busy ? "Working…" : "Confirm: start"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-sm border px-3 py-2 uppercase tracking-widest text-[#8fa6c4]"
              style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#e8821a]"
            style={{ borderColor: "#e8821a66", fontFamily: MONO, fontSize: "10px" }}
          >
            Start exam mode
          </button>
        )}
      </div>
      {lastExam && (
        <div className="mt-3 border-t pt-3" style={{ borderColor: "#1a2640" }}>
          <button
            type="button"
            onClick={() => void showReport()}
            className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
            style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
          >
            Last exam summary
          </button>
          {reportError && <p className="mt-2 text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "10px" }}>{reportError}</p>}
          {report && (
            <div className="mt-2" style={{ fontFamily: MONO, fontSize: "11px" }}>
              <p className="text-[#c5d5ea]">
                {report.totalAttempts} blocked copy/paste attempt{report.totalAttempts === 1 ? "" : "s"} across {report.students} student{report.students === 1 ? "" : "s"}.
              </p>
              {report.rows.length > 0 && (
                <table className="mt-2 w-full text-left">
                  <thead>
                    <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
                      <th className="py-1 font-normal">Student</th>
                      <th className="py-1 font-normal">Attempts</th>
                      <th className="py-1 font-normal">First</th>
                      <th className="py-1 font-normal">Last</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.userId} className="border-t text-[#8fa6c4]" style={{ borderColor: "#1a2640" }}>
                        <td className="py-1">{r.userId}</td>
                        <td className="py-1">{r.attempts}</td>
                        <td className="py-1">{new Date(r.firstAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                        <td className="py-1">{new Date(r.lastAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-[#4a6080]" style={{ fontSize: "9px" }}>
                Counts only. Clipboard contents are never recorded. An attempt is evidence to talk to the student, not proof of cheating.
              </p>
            </div>
          )}
        </div>
      )}
      {confirming && !on && (
        <p className="mt-3 text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          This clears the clipboard on every student PC in {getComlab(comlabId).label} until the timer ends or you end it.
          Switching windows (alt-tab) is not blocked. Clipboard contents are never recorded.
        </p>
      )}
    </div>
  );
}

/** Small badge for lab headers while exam mode is on. */
export function ExamModeBadge({ comlabId }: { comlabId: string }) {
  const api = useElectron();
  const [on, setOn] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const s = await api.exam.get(comlabId);
        if (alive) setOn(isActive(s, Date.now()));
      } catch {
        /* leave as is */
      }
    };
    setOn(false);
    void load();
    const t = setInterval(() => { if (!isPageHidden()) void load(); }, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api, comlabId]);

  if (!on) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 tracking-widest"
      style={{ fontFamily: MONO, fontSize: "9px", color: "#e8821a", border: "1px solid #e8821a66", background: "#e8821a14" }}
    >
      <Lock size={10} /> EXAM MODE
    </span>
  );
}
