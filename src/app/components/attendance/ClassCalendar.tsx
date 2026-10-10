import { useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import type { ElectronClassRow } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const inputStyle = { background: "#0f1a2a", borderColor: "#1e2e48", color: "#c5d5ea", fontFamily: MONO, fontSize: "11px" } as const;

/**
 * Holidays, suspended classes and make-up meetings for one class. A cancelled day is not counted as an
 * absence; a make-up meeting is checked in against the roster like a normal meeting.
 */
export function ClassCalendar({ cls, onChanged }: { cls: ElectronClassRow; onChanged: () => void }) {
  const api = useElectron();
  const [kind, setKind] = useState<"cancelled" | "extra">("cancelled");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("12:00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setError(null);
    if (!date) return setError("Pick a date.");
    if (kind === "extra" && end <= start) return setError("End time must be after the start time.");
    setBusy(true);
    try {
      await api.classes.addException({
        classId: cls.id,
        date,
        kind,
        startTime: kind === "extra" ? start : undefined,
        endTime: kind === "extra" ? end : undefined,
        note: note.trim() || undefined,
      });
      setDate("");
      setNote("");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await api.classes.removeException(id);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove.");
    }
  };

  const sorted = [...(cls.exceptions ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
      <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>
        Calendar changes — {cls.courseCode} {cls.section}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value as "cancelled" | "extra")} className="rounded-sm border px-2 py-2" style={inputStyle}>
          <option value="cancelled">No class (holiday / suspended)</option>
          <option value="extra">Make-up meeting</option>
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-sm border px-2 py-2" style={inputStyle} />
        {kind === "extra" && (
          <>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="rounded-sm border px-2 py-2" style={inputStyle} />
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="rounded-sm border px-2 py-2" style={inputStyle} />
          </>
        )}
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="flex-1 min-w-[140px] rounded-sm border px-2 py-2" style={inputStyle} />
        <button type="button" disabled={busy} onClick={() => void add()} className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50" style={{ background: "#4ac77e", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}>
          Add
        </button>
      </div>
      {error && <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>{error}</p>}
      {sorted.length === 0 ? (
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>No upcoming changes.</p>
      ) : (
        <ul className="space-y-1">
          {sorted.map((e) => (
            <li key={e.id} className="flex items-center justify-between rounded-sm border px-3 py-1.5" style={{ borderColor: "#1a2640", fontFamily: MONO, fontSize: "11px" }}>
              <span className="text-[#8fa6c4]">
                {e.date} · {e.kind === "cancelled" ? "No class" : `Make-up ${e.startTime}–${e.endTime}`}
                {e.note ? ` · ${e.note}` : ""}
              </span>
              <button type="button" onClick={() => void remove(e.id)} className="text-[#e05c6a] uppercase tracking-widest" style={{ fontSize: "9px" }}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
