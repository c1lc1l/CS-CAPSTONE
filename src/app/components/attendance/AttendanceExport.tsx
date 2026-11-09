import { useMemo, useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import type { ElectronAPI, ElectronClassRow } from "../../../types/electron";
import { summarizeMeeting, type AttendanceStatus } from "../../attendance/attendanceStatus";
import { buildAttendanceExport, type ExportMeeting, type ExportOptions } from "../../attendance/attendanceExport";
import { buildCsv, triggerCsvDownload, triggerDownload } from "../../lib/csv";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";
import { loadClassMeetings } from "./ClassRecords";
import { STATUS_STYLE } from "./ClassAttendanceCard";
import { inputStyle } from "./ClassEditor";

const MONO = ADMIN_FONT_MONO;
const STATUSES: AttendanceStatus[] = ["present", "late", "excused", "absent", "left_early", "walk_in"];
const LABEL = "block uppercase tracking-widest text-[#4a6080] mb-1";
const INPUT = "rounded-sm border px-3 py-2";
/** The theme sizes every label at 16px; choices here match the panel's 11px. */
const CHOICE = { fontSize: "11px" };

const profOf = (c: ElectronClassRow) => c.professorName || c.professorEmail;
const when = (ms: number) => new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
const BUTTON = "rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-40";

/** Loads the chosen classes and builds the CSV rows; `truncated` names classes whose listing hit the cap. */
export async function exportAttendance(
  api: ElectronAPI,
  classes: ElectronClassRow[],
  opts: ExportOptions,
): Promise<{ rows: string[][]; truncated: string[] }> {
  const loaded = await Promise.all(classes.map(async (c) => ({ cls: c, ...(await loadClassMeetings(api, c, opts.from || undefined)) })));
  const meetings: ExportMeeting[] = loaded.flatMap(({ cls, meetings: ms }) =>
    ms.map((m) => ({
      professor: profOf(cls),
      courseCode: cls.courseCode,
      section: cls.section,
      subject: cls.subject,
      date: m.date,
      makeUp: m.window.extra,
      summary: summarizeMeeting(m.rows),
      rows: m.rows,
    })),
  );
  return {
    rows: buildAttendanceExport(meetings, opts),
    truncated: loaded.filter((l) => l.truncated).map((l) => `${l.cls.courseCode} ${l.cls.section}`),
  };
}

/** Admin export of attendance across classes, filtered and grouped, as one CSV. */
export function AttendanceExport({ classes }: { classes: ElectronClassRow[] }) {
  const api = useElectron();
  const [professor, setProfessor] = useState("");
  const [picked, setPicked] = useState<Set<number>>(() => new Set(classes.map((c) => c.id)));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [statuses, setStatuses] = useState<AttendanceStatus[]>([]);
  const [layout, setLayout] = useState<ExportOptions["layout"]>("detail");
  const [groupBy, setGroupBy] = useState<ExportOptions["groupBy"]>("professor");
  const [busy, setBusy] = useState<"" | "csv" | "pdf" | "verify">("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const professors = useMemo(() => [...new Set(classes.map(profOf))].sort(), [classes]);
  const visible = useMemo(() => classes.filter((c) => !professor || profOf(c) === professor), [classes, professor]);
  const selected = visible.filter((c) => picked.has(c.id));

  const toggle = <T,>(set: T[], v: T) => (set.includes(v) ? set.filter((x) => x !== v) : [...set, v]);
  const toggleClass = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const allVisiblePicked = visible.length > 0 && visible.every((c) => picked.has(c.id));
  const toggleAll = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const c of visible) allVisiblePicked ? next.delete(c.id) : next.add(c.id);
      return next;
    });

  /** The filters in words, printed at the top of the PDF. */
  const describe = (): string[] => [
    `Rows: ${layout === "detail" ? "each student" : "each meeting (totals)"}, grouped by ${groupBy === "date" ? "day" : groupBy}`,
    `Dates: ${from || "start"} to ${to || "today"}`,
    `Professor: ${professor || "all"}`,
    ...(layout === "detail" ? [`Statuses: ${statuses.length ? statuses.map((s) => s.replace("_", " ")).join(", ") : "all"}`] : []),
    `Classes (${selected.length}): ${selected.map((c) => `${c.courseCode} ${c.section}`).join(", ")}`,
  ];

  const run = async (format: "csv" | "pdf") => {
    setBusy(format);
    setMessage(null);
    try {
      const { rows, truncated } = await exportAttendance(api, selected, { from, to, statuses, layout, groupBy });
      const warn = truncated.length ? ` Older records may be missing for ${truncated.join(", ")}; narrow the date range.` : "";
      if (rows.length <= 1) {
        setMessage({ text: `No attendance matches these filters.${warn}`, error: true });
        return;
      }
      const name = `runa_attendance_${layout}_by_${groupBy}_${from || "start"}_${to || "today"}`;
      const count = `${rows.length - 1} row${rows.length === 2 ? "" : "s"}`;
      if (format === "csv") {
        triggerCsvDownload(`${name}.csv`, buildCsv(rows));
        setMessage({ text: `Exported ${count}.${warn}`, error: truncated.length > 0 });
      } else {
        const out = await api.attendance.exportPdf({ filters: describe(), groupBy, rows });
        triggerDownload(`${name}.pdf`, new Blob([new Uint8Array(out.pdf)], { type: "application/pdf" }));
        setMessage({ text: `Exported ${count} as a read-only PDF, export ID ${out.exportId}.${warn}`, error: truncated.length > 0 });
      }
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Could not load attendance.", error: true });
    } finally {
      setBusy("");
    }
  };

  const verify = async (file: File | undefined) => {
    if (!file) return;
    setBusy("verify");
    setMessage(null);
    try {
      const r = await api.attendance.verifyPdf(new Uint8Array(await file.arrayBuffer()));
      if (r.ok) {
        setMessage({ text: `Verified: ${file.name} is RUNA export ${r.exportId}, made by ${r.exportedBy} on ${when(r.exportedAt)}, and has not been changed.` });
      } else if (r.reason === "not_runa") {
        setMessage({ text: `Not verified: ${file.name} is not a RUNA attendance PDF.`, error: true });
      } else if (r.reason === "offline") {
        setMessage({ text: `Could not check ${file.name}: the audit log is unreachable. Try again when this PC is online.`, error: true });
      } else {
        setMessage({ text: `Not verified: ${file.name} was changed after export ${r.exportId}, or that export is not in the audit log.`, error: true });
      }
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Could not check the file.", error: true });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={`${ADMIN_PANEL_CLASS} space-y-4 p-5`} style={{ ...ADMIN_PANEL_STYLE, fontFamily: MONO, fontSize: "11px", colorScheme: "dark", accentColor: "#e8821a" }}>
      <div className="flex flex-wrap gap-4">
        <label>
          <span className={LABEL} style={{ fontSize: "8px" }}>Professor</span>
          <select value={professor} onChange={(e) => setProfessor(e.target.value)} className={INPUT} style={inputStyle}>
            <option value="">All professors</option>
            {professors.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={LABEL} style={{ fontSize: "8px" }}>From</span>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={INPUT} style={inputStyle} />
        </label>
        <label>
          <span className={LABEL} style={{ fontSize: "8px" }}>To</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={INPUT} style={inputStyle} />
        </label>
        <label>
          <span className={LABEL} style={{ fontSize: "8px" }}>Group by</span>
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as ExportOptions["groupBy"])} className={INPUT} style={inputStyle}>
            <option value="professor">Professor</option>
            <option value="class">Class</option>
            <option value="date">Day</option>
          </select>
        </label>
        <fieldset>
          <legend className={LABEL} style={{ fontSize: "8px" }}>Rows</legend>
          {(["detail", "summary"] as const).map((l) => (
            <label key={l} className="mr-3 text-[#c5d5ea]" style={CHOICE}>
              <input type="radio" name="layout" checked={layout === l} onChange={() => setLayout(l)} className="mr-1" />
              {l === "detail" ? "Each student" : "Each meeting (totals)"}
            </label>
          ))}
        </fieldset>
      </div>

      {layout === "detail" && (
        <fieldset>
          <legend className={LABEL} style={{ fontSize: "8px" }}>Statuses (none checked = all)</legend>
          {STATUSES.map((s) => (
            <label key={s} className="mr-3" style={{ ...CHOICE, color: STATUS_STYLE[s].color }}>
              <input type="checkbox" checked={statuses.includes(s)} onChange={() => setStatuses((p) => toggle(p, s))} className="mr-1" />
              {STATUS_STYLE[s].label}
            </label>
          ))}
        </fieldset>
      )}

      <fieldset>
        <legend className={LABEL} style={{ fontSize: "8px" }}>
          Classes ({selected.length} of {visible.length})
        </legend>
        <label className="block text-[#8fa6c4] mb-1" style={CHOICE}>
          <input type="checkbox" checked={allVisiblePicked} onChange={toggleAll} className="mr-1" />
          Select all
        </label>
        <div className="grid gap-1 sm:grid-cols-2">
          {visible.map((c) => (
            <label key={c.id} className="text-[#c5d5ea]" style={CHOICE}>
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggleClass(c.id)} className="mr-1" />
              {c.courseCode} {c.section} — {c.subject || "Untitled"} <span className="text-[#4a6080]">· {profOf(c)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!!busy || selected.length === 0}
          onClick={() => void run("csv")}
          className={BUTTON}
          style={{ background: "#e8821a", color: "#0d1320", fontSize: "10px" }}
        >
          {busy === "csv" ? "Exporting…" : "Export CSV (editable)"}
        </button>
        <button
          type="button"
          disabled={!!busy || selected.length === 0}
          onClick={() => void run("pdf")}
          className={`${BUTTON} border`}
          style={{ borderColor: "#e8821a", color: "#e8821a", fontSize: "10px" }}
        >
          {busy === "pdf" ? "Exporting…" : "Export PDF (read-only)"}
        </button>
        <label className={`${BUTTON} border cursor-pointer text-[#8fa6c4]`} style={{ borderColor: "#2a3a55", fontSize: "10px" }}>
          {busy === "verify" ? "Checking…" : "Verify a PDF"}
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            disabled={!!busy}
            onChange={(e) => {
              void verify(e.currentTarget.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
        </label>
        {message && (
          <p role="status" className={message.error ? "text-[#e8a83a]" : "text-[#4ac77e]"} style={CHOICE}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
