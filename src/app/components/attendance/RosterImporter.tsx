import { errorText } from "../../lib/ipcError";
import { useRef, useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import { parseRosterCsv, type RosterImportResult } from "../../attendance/rosterImport";
import { buildCsv, triggerCsvDownload } from "../../lib/csv";
import type { ElectronClassRow } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

/**
 * Registrar-CSV roster import: choose a file, preview the parsed rows and
 * any skipped lines, then confirm to replace the class roster.
 */
export function RosterImporter({
  cls,
  currentCount,
  onImported,
}: {
  cls: ElectronClassRow;
  currentCount: number;
  onImported: () => void;
}) {
  const api = useElectron();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<RosterImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    setMessage(null);
    if (!file) return;
    setFileName(file.name);
    setResult(parseRosterCsv(await file.text()));
  };

  const confirm = async () => {
    if (!result || result.fatal) return;
    setBusy(true);
    setMessage(null);
    try {
      const { count } = await api.roster.replace(cls.id, result.valid);
      setMessage(`Roster saved: ${count} students.`);
      setResult(null);
      setFileName(null);
      if (fileRef.current) fileRef.current.value = "";
      onImported();
    } catch (e) {
      setMessage(errorText(e, "Could not save the roster."));
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () =>
    triggerCsvDownload(
      "runa_roster_template.csv",
      buildCsv([
        ["student_email", "student_no", "full_name"],
        ["juan.delacruz@runa.edu.ph", "2021100001", "Dela Cruz, Juan"],
      ]),
    );

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-5 space-y-4`} style={ADMIN_PANEL_STYLE}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>
            {cls.courseCode} {cls.section} — roster
          </p>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            {currentCount} students currently enrolled. Importing replaces the whole roster.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadTemplate}
          className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
          style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
        >
          CSV template
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => void onFile(e.target.files?.[0])}
        className="block w-full text-[#8fa6c4]"
        style={{ fontFamily: MONO, fontSize: "11px" }}
      />

      {result?.fatal && <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>{result.fatal}</p>}

      {result && !result.fatal && (
        <div className="space-y-3">
          <p className="text-[#4ac77e]" style={{ fontFamily: MONO, fontSize: "11px" }}>
            {fileName}: {result.valid.length} valid students
            {result.issues.length > 0 ? `, ${result.issues.length} skipped` : ""}.
          </p>
          {result.issues.length > 0 && (
            <ul className="text-[#e8a83a] space-y-0.5 max-h-28 overflow-y-auto" style={{ fontFamily: MONO, fontSize: "10px" }}>
              {result.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
          <div className="max-h-48 overflow-y-auto rounded-sm border" style={{ borderColor: "#1a2640" }}>
            <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "10px" }}>
              <tbody>
                {result.valid.slice(0, 50).map((r) => (
                  <tr key={r.studentEmail} className="border-b" style={{ borderColor: "#1a2640" }}>
                    <td className="px-3 py-1.5 text-[#c5d5ea]">{r.fullName || "—"}</td>
                    <td className="px-3 py-1.5 text-[#8fa6c4]">{r.studentNo || "—"}</td>
                    <td className="px-3 py-1.5 text-[#4a6080]">{r.studentEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.valid.length > 50 && (
            <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "9px" }}>
              Showing the first 50 of {result.valid.length}.
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
            style={{ background: "#4ac77e", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
          >
            {busy ? "Saving…" : `Replace roster (${result.valid.length})`}
          </button>
        </div>
      )}

      {message && <p className="text-[#7eb5f5]" style={{ fontFamily: MONO, fontSize: "11px" }}>{message}</p>}
    </div>
  );
}
