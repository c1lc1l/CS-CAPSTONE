import { useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { buildCsv, triggerCsvDownload } from "../lib/csv";
import {
  buildFieldSessions,
  fieldSessionsToRows,
  newExportSalt,
  type FieldAttendanceRow,
  type FieldAuditRow,
  type FieldScore,
} from "../lib/fieldData";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

interface ScoreResponse {
  ok?: boolean;
  anomalyProbability?: number;
  band?: FieldScore["band"];
  topFeatures?: FieldScore["topFeatures"];
}

/**
 * Exports one row per real lab session for the Chapter 4 field evaluation:
 * the features, the model's verdict, the policy basis, and a blank
 * ground_truth column for a reviewer to fill in.
 */
export function FieldDataExport() {
  const api = useElectron();
  const [includeEmail, setIncludeEmail] = useState(false);
  const [days, setDays] = useState(1);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setStatus("Reading audit and attendance records…");
    try {
      const [exported, attendance] = await Promise.all([
        api.audit.export(days),
        Promise.all(["08", "09", "10", "11", "12"].map((id) => api.attendance.list(id, 1000))),
      ]);
      const attendanceRows: FieldAttendanceRow[] = attendance
        .flat()
        .filter((r) => r.studentEmail && r.timeIn)
        .map((r) => ({
          studentEmail: r.studentEmail as string,
          comlabId: r.comlabId ?? "",
          workstationLabel: r.workstationLabel ?? "",
          classId: r.classId ?? null,
          timeIn: Date.parse(r.timeIn as string),
          timeOut: r.timeOut ? Date.parse(r.timeOut) : null,
        }))
        .filter((r) => !Number.isNaN(r.timeIn));

      const audit = exported.rows as FieldAuditRow[];
      const sessions = buildFieldSessions(audit, attendanceRows);
      if (sessions.length === 0) {
        setStatus("No student sessions found in the available audit window.");
        return;
      }

      const scores = new Map<string, FieldScore>();
      for (let i = 0; i < sessions.length; i++) {
        const s = sessions[i];
        setStatus(`Scoring session ${i + 1} of ${sessions.length}…`);
        const res = await api.python.call<ScoreResponse>("/score-session", s.record, {
          method: "POST",
          timeoutMs: 10_000,
        });
        const d = res.data;
        if (res.ok && d?.ok && typeof d.anomalyProbability === "number" && d.band) {
          scores.set(`${s.userId}|${s.startedAt}`, {
            probability: d.anomalyProbability,
            band: d.band,
            topFeatures: Array.isArray(d.topFeatures) ? d.topFeatures : [],
          });
        }
      }

      const rows = await fieldSessionsToRows(sessions, scores, { includeEmail, salt: newExportSalt() });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      triggerCsvDownload(`runa_field_data_${stamp}.csv`, buildCsv(rows));
      setStatus(
        `Exported ${sessions.length} session(s) from ${audit.length} audit rows; ${scores.size} scored.` +
          (exported.complete ? "" : " The period was too large to read in full; choose a shorter one.") +
          " Fill in the ground_truth column after reviewing each session.",
      );
    } catch (e) {
      setStatus(e instanceof Error ? `Export failed: ${e.message}` : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
      <div>
        <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Field data export</p>
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          One row per real student session in the chosen period: features, model verdict, policy basis, and a blank
          ground_truth column to fill in. Students are pseudonymised (salted hash; the salt is not saved).
        </p>
      </div>
      <label className="flex items-center gap-2 text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
        <input type="checkbox" checked={includeEmail} onChange={(e) => setIncludeEmail(e.target.checked)} className="accent-[#e8821a]" />
        Include student email (only if the study's consent covers it)
      </label>
      <label className="flex items-center gap-2 text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
        Period
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="rounded-sm border px-2 py-1 text-[#c5d5ea]"
          style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "10px" }}
        >
          {[1, 3, 7, 14, 30].map((d) => (
            <option key={d} value={d}>{d === 1 ? "Last 24 hours" : `Last ${d} days`}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void run()}
          className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
          style={{ background: "#e8821a", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
        >
          {busy ? "Working…" : "Export field data"}
        </button>
        {status && <span className="text-[#7eb5f5]" style={{ fontFamily: MONO, fontSize: "10px" }}>{status}</span>}
      </div>
    </div>
  );
}
