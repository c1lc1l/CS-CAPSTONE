import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import { getComlab } from "../data/comlabs";
import type { ElectronClassRow } from "../../types/electron";
import { ClassEditor } from "./attendance/ClassEditor";
import { RosterImporter } from "./attendance/RosterImporter";
import { ClassRecords } from "./attendance/ClassRecords";
import { ClassCodes } from "./attendance/ClassCodes";
import { AttendanceExport } from "./attendance/AttendanceExport";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Mode = { kind: "list" } | { kind: "export" } | { kind: "edit"; cls: ElectronClassRow | null } | { kind: "roster"; cls: ElectronClassRow } | { kind: "records"; cls: ElectronClassRow } | { kind: "codes"; cls: ElectronClassRow };

/**
 * Admin view of every class: create sections for any professor, import
 * rosters, and review past attendance. Professors manage their own from
 * the faculty dashboard; this is the IT/registrar path.
 */
export function AdminClassesPanel() {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [classes, setClasses] = useState<ElectronClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [rosterCount, setRosterCount] = useState(0);

  const load = useCallback(async () => {
    try {
      setClasses(await api.classes.list());
    } catch {
      pushToast("Could not load classes.", "error");
    } finally {
      setLoading(false);
    }
  }, [api, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (mode.kind !== "roster") return;
    let alive = true;
    api.roster.list(mode.cls.id).then((r) => alive && setRosterCount(r.length)).catch(() => alive && setRosterCount(0));
    return () => {
      alive = false;
    };
  }, [api, mode]);

  const [professors, setProfessors] = useState<Array<{ email: string; displayName: string }>>([]);
  useEffect(() => {
    void api.accounts
      .list()
      .then((rows) => setProfessors(rows.filter((a) => a.role === "professor" && a.active !== false).map((a) => ({ email: a.email, displayName: a.displayName || a.email }))))
      .catch(() => setProfessors([]));
  }, [api]);
  const back = (
    <button
      type="button"
      onClick={() => setMode({ kind: "list" })}
      className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
      style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
    >
      ← All classes
    </button>
  );

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5" style={{ background: "#0d1320", fontFamily: ADMIN_FONT_SANS }}>
      <div className="flex items-center justify-between">
        <h2 className="text-[#c5d5ea]" style={{ fontSize: "24px", fontFamily: MONO }}>Classes</h2>
        {mode.kind === "list" ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={classes.length === 0}
              onClick={() => setMode({ kind: "export" })}
              className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-40"
              style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}
            >
              Export attendance
            </button>
            <button
              type="button"
              onClick={() => setMode({ kind: "edit", cls: null })}
              className="rounded-sm px-4 py-2 uppercase tracking-widest"
              style={{ background: "#e8821a", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
            >
              New class
            </button>
          </div>
        ) : (
          back
        )}
      </div>

      {mode.kind === "edit" && (
        <ClassEditor
          initial={mode.cls}
          professorEmail={mode.cls?.professorEmail ?? professors[0]?.email ?? ""}
          professorName={mode.cls?.professorName ?? professors[0]?.displayName ?? ""}
          lockProfessor={false}
          onCancel={() => setMode({ kind: "list" })}
          onSaved={(saved) => {
            pushToast(`Saved ${saved.courseCode} ${saved.section}.`, "info");
            setMode({ kind: "roster", cls: saved });
            void load();
          }}
        />
      )}

      {mode.kind === "roster" && (
        <RosterImporter
          cls={mode.cls}
          currentCount={rosterCount}
          onImported={() => {
            void api.roster.list(mode.cls.id).then((r) => setRosterCount(r.length));
          }}
        />
      )}

      {mode.kind === "codes" && (
        <div className="space-y-3">
          <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "11px" }}>
            Give the professor the <strong>faculty code</strong> privately. The professor shows the <strong>student code</strong> to the class.
          </p>
          <ClassCodes cls={mode.cls} onChanged={() => void load()} />
        </div>
      )}

      {mode.kind === "records" && <ClassRecords cls={mode.cls} />}

      {mode.kind === "export" && <AttendanceExport classes={classes} />}

      {mode.kind === "list" && (
        <div className="space-y-2">
          {loading && <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>Loading…</p>}
          {!loading && classes.length === 0 && (
            <div className={`${ADMIN_PANEL_CLASS} px-6 py-10 text-center text-[#4a6080]`} style={{ ...ADMIN_PANEL_STYLE, fontFamily: MONO, fontSize: "12px" }}>
              No classes yet. Create one, then import its roster.
            </div>
          )}
          {classes.map((c) => (
            <div key={c.id} className={`${ADMIN_PANEL_CLASS} flex flex-wrap items-center justify-between gap-3 px-4 py-3`} style={ADMIN_PANEL_STYLE}>
              <div>
                <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>
                  {c.courseCode} {c.section} — {c.subject || "Untitled"}
                </p>
                <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
                  {c.professorName || c.professorEmail} · {getComlab(c.comlabId).label} ·{" "}
                  {c.days.map((d) => DAY_NAMES[d]).join("/")} {c.startTime}–{c.endTime}
                </p>
              </div>
              <div className="flex gap-2">
                {([
                  ["Edit", () => setMode({ kind: "edit", cls: c })],
                  ["Codes", () => setMode({ kind: "codes", cls: c })],
                  ["Roster", () => setMode({ kind: "roster", cls: c })],
                  ["Records", () => setMode({ kind: "records", cls: c })],
                ] as const).map(([label, fn]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={fn}
                    className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
                    style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
