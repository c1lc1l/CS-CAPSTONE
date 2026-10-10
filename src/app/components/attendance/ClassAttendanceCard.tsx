import { useState } from "react";
import type { AttendanceStatus, CorrectedStatus, MeetingSummary, StudentMeetingStatus } from "../../attendance/attendanceStatus";
import type { SessionRisk, ThreatBand } from "../../hooks/useLivePresence";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";
import { POLICY_BASIS, behaviorForFeatures, describePolicyBasis } from "../../constants/policyMapping";
import { usePolicyAdoption } from "../../hooks/usePolicyAdoption";

const MONO = ADMIN_FONT_MONO;

export const STATUS_STYLE: Record<AttendanceStatus, { label: string; color: string }> = {
  present: { label: "PRESENT", color: "#4ac77e" },
  late: { label: "LATE", color: "#e8a83a" },
  excused: { label: "EXCUSED", color: "#7eb5f5" },
  absent: { label: "ABSENT", color: "#e05c6a" },
  left_early: { label: "LEFT EARLY", color: "#e8821a" },
  walk_in: { label: "WALK-IN", color: "#7eb5f5" },
  pending: { label: "NOT YET IN", color: "#4a6080" },
};

/** Session-facing names for the model bands. */
const RISK_LABEL: Record<ThreatBand, { label: string; color: string }> = {
  benign: { label: "NORMAL", color: "#4ac77e" },
  suspicious: { label: "WATCH", color: "#e8a83a" },
  malicious: { label: "ANOMALOUS", color: "#e05c6a" },
};

const CORRECTIONS: Array<{ value: CorrectedStatus; label: string }> = [
  { value: "excused", label: "Excused" },
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
];

function fmtTime(ms: number | null): string {
  if (ms === null) return "—";
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" });
}

function SummaryTile({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex-1 min-w-[84px] rounded-md border px-3 py-2" style={{ background: "#0f1828", borderColor: "#1e2e48" }}>
      <div className="tabular-nums" style={{ fontSize: "20px", color, fontFamily: MONO }}>
        {value}
      </div>
      <div className="uppercase tracking-widest text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>
        {label}
      </div>
    </div>
  );
}

export function ClassAttendanceSummary({ summary }: { summary: MeetingSummary }) {
  return (
    <div className="flex flex-wrap gap-2">
      <SummaryTile label="Present" value={summary.present} color={STATUS_STYLE.present.color} />
      <SummaryTile label="Late" value={summary.late} color={STATUS_STYLE.late.color} />
      <SummaryTile label="Excused" value={summary.excused} color={STATUS_STYLE.excused.color} />
      <SummaryTile label="Not yet in" value={summary.pending} color={STATUS_STYLE.pending.color} />
      <SummaryTile label="Absent" value={summary.absent} color={STATUS_STYLE.absent.color} />
      <SummaryTile label="Left early" value={summary.leftEarly} color={STATUS_STYLE.left_early.color} />
      <SummaryTile label="Walk-ins" value={summary.walkIn} color={STATUS_STYLE.walk_in.color} />
    </div>
  );
}

export function ClassAttendanceCard({
  rows,
  risk,
  liveIds,
  showRisk = true,
  onCorrect,
  onClearCorrection,
}: {
  rows: StudentMeetingStatus[];
  /** Behavioural risk by student email (as used for presence ids). */
  risk?: Record<string, SessionRisk>;
  liveIds?: string[];
  showRisk?: boolean;
  /** When given, each rostered student gets a "Correct" action. Needs a reason. */
  onCorrect?: (studentEmail: string, status: CorrectedStatus, reason: string) => Promise<void>;
  onClearCorrection?: (studentEmail: string) => Promise<void>;
}) {
  const adoption = usePolicyAdoption();
  const live = new Set((liveIds ?? []).map((e) => e.toLowerCase()));
  const [editing, setEditing] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<CorrectedStatus>("excused");
  const [draftReason, setDraftReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const riskFor = (email: string): SessionRisk | undefined => {
    if (!risk) return undefined;
    const key = Object.keys(risk).find((k) => k.toLowerCase() === email.toLowerCase());
    return key ? risk[key] : undefined;
  };

  const startEditing = (r: StudentMeetingStatus) => {
    setEditing(r.studentEmail);
    setDraftStatus(r.override?.status ?? (r.status === "absent" ? "excused" : "present"));
    setDraftReason(r.override?.reason ?? "");
    setProblem(null);
  };

  const save = async (email: string) => {
    if (!onCorrect) return;
    if (draftReason.trim().length < 3) {
      setProblem("Enter a reason (at least 3 characters). It is kept with the record.");
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await onCorrect(email, draftStatus, draftReason.trim());
      setEditing(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not save the correction.");
    } finally {
      setSaving(false);
    }
  };

  const columns = 5 + (showRisk ? 1 : 0) + (onCorrect ? 1 : 0);

  return (
    <div className={ADMIN_PANEL_CLASS} style={ADMIN_PANEL_STYLE}>
      <div className="overflow-x-auto">
        <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "11px" }}>
          <thead>
            <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
              <th className="px-4 py-3 font-normal">Student</th>
              <th className="px-4 py-3 font-normal">Student no.</th>
              <th className="px-4 py-3 font-normal">Time in</th>
              <th className="px-4 py-3 font-normal">Time out</th>
              <th className="px-4 py-3 font-normal">Status</th>
              {showRisk && <th className="px-4 py-3 font-normal">Session</th>}
              {onCorrect && <th className="px-4 py-3 font-normal" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-4 py-6 text-center text-[#4a6080]">
                  No attendance to show yet.
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const st = STATUS_STYLE[r.status];
              const rk = showRisk && live.has(r.studentEmail.toLowerCase()) ? riskFor(r.studentEmail) : undefined;
              const rl = rk ? RISK_LABEL[rk.band] : undefined;
              // Only flagged sessions get a policy line; a NORMAL session needs no justification.
              const behavior = rk && rk.band !== "benign" ? behaviorForFeatures(rk.topFeatures) : null;
              const isEditing = editing === r.studentEmail;
              return (
                <tr key={r.studentEmail} className="border-t align-top" style={{ borderColor: "#1a2640" }}>
                  <td className="px-4 py-2.5">
                    <div className="text-[#c5d5ea]">{r.fullName || r.studentEmail}</div>
                    {r.fullName && <div className="text-[#4a6080]" style={{ fontSize: "9px" }}>{r.studentEmail}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-[#8fa6c4]">{r.studentNo || "—"}</td>
                  <td className="px-4 py-2.5 tabular-nums text-[#8fa6c4]">{fmtTime(r.timeIn)}</td>
                  <td className="px-4 py-2.5 tabular-nums text-[#8fa6c4]">{fmtTime(r.timeOut)}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className="inline-block rounded-sm px-2 py-0.5 tracking-widest"
                      style={{ fontSize: "9px", color: st.color, border: `1px solid ${st.color}55`, background: `${st.color}14` }}
                      title={r.override ? `Corrected from ${STATUS_STYLE[r.autoStatus].label}: ${r.override.reason}` : undefined}
                    >
                      {st.label}
                    </span>
                    {r.override && (
                      <div className="mt-1 text-[#4a6fa5]" style={{ fontSize: "9px" }}>
                        corrected · was {STATUS_STYLE[r.autoStatus].label.toLowerCase()}
                      </div>
                    )}
                  </td>
                  {showRisk && (
                    <td className="px-4 py-2.5">
                      {rl ? (
                        <>
                          <span
                            className="inline-block rounded-sm px-2 py-0.5 tracking-widest"
                            style={{ fontSize: "9px", color: rl.color, border: `1px solid ${rl.color}55`, background: `${rl.color}14` }}
                            title={`Behavioural model: ${rl.label} (${Math.round((rk?.probability ?? 0) * 100)}%). Prototype trained on a synthetic reference dataset.${behavior ? `\n${describePolicyBasis(behavior, adoption.statusOf(behavior))}` : ""}`}
                          >
                            {rl.label}
                          </span>
                          {behavior && (
                            <div className="mt-1 text-[#4a6fa5]" style={{ fontSize: "9px" }}>
                              {POLICY_BASIS[behavior].label}
                            </div>
                          )}
                        </>
                      ) : live.has(r.studentEmail.toLowerCase()) ? (
                        <span className="text-[#4a6080]">scoring…</span>
                      ) : (
                        <span className="text-[#2a3a55]">—</span>
                      )}
                    </td>
                  )}
                  {onCorrect && (
                    <td className="px-4 py-2.5" style={{ minWidth: isEditing ? 280 : undefined }}>
                      {!r.onRoster ? null : isEditing ? (
                        <div className="space-y-1.5">
                          <select
                            value={draftStatus}
                            onChange={(e) => setDraftStatus(e.target.value as CorrectedStatus)}
                            className="w-full rounded-sm border px-2 py-1 text-[#c5d5ea]"
                            style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "10px" }}
                          >
                            {CORRECTIONS.map((c) => (
                              <option key={c.value} value={c.value}>{c.label}</option>
                            ))}
                          </select>
                          <input
                            value={draftReason}
                            onChange={(e) => setDraftReason(e.target.value)}
                            placeholder="Reason (kept with the record)"
                            className="w-full rounded-sm border px-2 py-1 text-[#c5d5ea]"
                            style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "10px" }}
                          />
                          {problem && <div className="text-[#e05c6a]" style={{ fontSize: "9px" }}>{problem}</div>}
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void save(r.studentEmail)}
                              className="rounded-sm px-2.5 py-1 uppercase tracking-widest disabled:opacity-50"
                              style={{ background: "#4ac77e", color: "#0d1320", fontSize: "9px" }}
                            >
                              {saving ? "…" : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditing(null)}
                              className="rounded-sm border px-2.5 py-1 uppercase tracking-widest text-[#8fa6c4]"
                              style={{ borderColor: "#2a3a55", fontSize: "9px" }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditing(r)}
                            className="rounded-sm border px-2.5 py-1 uppercase tracking-widest text-[#8fa6c4] hover:text-[#c5d5ea]"
                            style={{ borderColor: "#2a3a55", fontSize: "9px" }}
                          >
                            Correct
                          </button>
                          {r.override && onClearCorrection && (
                            <button
                              type="button"
                              onClick={() => void onClearCorrection(r.studentEmail)}
                              className="rounded-sm border px-2.5 py-1 uppercase tracking-widest text-[#e8a83a]"
                              style={{ borderColor: "#e8a83a55", fontSize: "9px" }}
                              title="Remove the correction and go back to what the check-ins say"
                            >
                              Undo
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
