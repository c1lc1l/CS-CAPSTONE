import { errorText } from "../../lib/ipcError";
import { useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import { COMLAB_DEFINITIONS } from "../../data/comlabs";
import type { ElectronClassRow } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const inputStyle = {
  background: "#0f1a2a",
  borderColor: "#1e2e48",
  color: "#c5d5ea",
  fontFamily: MONO,
  fontSize: "12px",
} as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block uppercase tracking-widest text-[#4a6fa5] mb-1" style={{ fontSize: "8px", fontFamily: MONO }}>
        {label}
      </span>
      {children}
    </label>
  );
}

/**
 * Create or edit a class section. Professors edit their own classes
 * (professorEmail is fixed); admins can assign any professor.
 */
export function ClassEditor({
  initial,
  professorEmail,
  professorName,
  lockProfessor,
  onSaved,
  onCancel,
}: {
  initial?: ElectronClassRow | null;
  professorEmail: string;
  professorName: string;
  lockProfessor: boolean;
  onSaved: (saved: ElectronClassRow) => void;
  onCancel?: () => void;
}) {
  const api = useElectron();
  const [courseCode, setCourseCode] = useState(initial?.courseCode ?? "");
  const [section, setSection] = useState(initial?.section ?? "");
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [profEmail, setProfEmail] = useState(initial?.professorEmail ?? professorEmail);
  const [profName, setProfName] = useState(initial?.professorName ?? professorName);
  const [comlabId, setComlabId] = useState(initial?.comlabId ?? COMLAB_DEFINITIONS[0].id);
  const [days, setDays] = useState<number[]>(initial?.days ?? []);
  const [startTime, setStartTime] = useState(initial?.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(initial?.endTime ?? "12:00");
  const [grace, setGrace] = useState(initial?.lateGraceMin ?? 15);
  const [term, setTerm] = useState(initial?.term ?? "");
  const [termStart, setTermStart] = useState(initial?.termStart ?? "");
  const [termEnd, setTermEnd] = useState(initial?.termEnd ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (d: number) =>
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));

  const save = async () => {
    setError(null);
    if (!courseCode.trim()) return setError("Course code is required.");
    if (!profEmail.trim().includes("@")) return setError("A valid professor email is required.");
    if (days.length === 0) return setError("Pick at least one meeting day.");
    if (endTime <= startTime) return setError("End time must be after the start time.");
    if (termStart && termEnd && termEnd < termStart) return setError("The term cannot end before it starts.");
    setBusy(true);
    try {
      const saved = await api.classes.upsert({
        id: initial?.id,
        courseCode: courseCode.trim(),
        section: section.trim(),
        subject: subject.trim(),
        professorEmail: profEmail.trim().toLowerCase(),
        professorName: profName.trim(),
        comlabId,
        days,
        startTime,
        endTime,
        lateGraceMin: grace,
        term: term.trim(),
        termStart,
        termEnd,
      });
      onSaved(saved);
    } catch (e) {
      setError(errorText(e, "Could not save the class."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-5 space-y-4`} style={ADMIN_PANEL_STYLE}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="Course code">
          <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={courseCode} onChange={(e) => setCourseCode(e.target.value)} placeholder="CS 401" />
        </Field>
        <Field label="Section">
          <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={section} onChange={(e) => setSection(e.target.value)} placeholder="CS4A" />
        </Field>
        <Field label="Term">
          <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="1st Sem 2026-27" />
        </Field>
      </div>
      <Field label="Subject">
        <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Cybersecurity" />
      </Field>
      {!lockProfessor && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Professor email">
            <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={profEmail} onChange={(e) => setProfEmail(e.target.value)} />
          </Field>
          <Field label="Professor name">
            <input className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={profName} onChange={(e) => setProfName(e.target.value)} />
          </Field>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Comlab">
          <select className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={comlabId} onChange={(e) => setComlabId(e.target.value as typeof comlabId)}>
            {COMLAB_DEFINITIONS.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Start">
          <input type="time" className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
        </Field>
        <Field label="End">
          <input type="time" className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={endTime} onChange={(e) => setEndTime(e.target.value)} />
        </Field>
        <Field label="Late after (min)">
          <input type="number" min={0} max={120} className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={grace} onChange={(e) => setGrace(Math.max(0, Number(e.target.value) || 0))} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Term starts (optional)">
          <input type="date" className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={termStart} onChange={(e) => setTermStart(e.target.value)} />
        </Field>
        <Field label="Term ends (optional)">
          <input type="date" className="w-full rounded-sm border px-3 py-2" style={inputStyle} value={termEnd} onChange={(e) => setTermEnd(e.target.value)} />
        </Field>
      </div>
      <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
        Meetings are only counted inside the term, so a finished class stops showing absences.
      </p>
      <div>
        <span className="block uppercase tracking-widest text-[#4a6fa5] mb-1" style={{ fontSize: "8px", fontFamily: MONO }}>
          Meeting days
        </span>
        <div className="flex flex-wrap gap-2">
          {DAY_LABELS.map((label, d) => {
            const on = days.includes(d);
            return (
              <button
                key={label}
                type="button"
                onClick={() => toggleDay(d)}
                className="rounded-sm border px-3 py-1.5 transition-colors"
                style={{
                  fontFamily: MONO,
                  fontSize: "10px",
                  background: on ? "#162a50" : "#0f1a2a",
                  borderColor: on ? "#3a6fff" : "#1e2e48",
                  color: on ? "#7eb5f5" : "#4a6080",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
          style={{ background: "#4ac77e", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
        >
          {busy ? "Saving…" : initial ? "Save changes" : "Create class"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#8fa6c4]"
            style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
