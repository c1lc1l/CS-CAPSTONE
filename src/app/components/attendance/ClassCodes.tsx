import { useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import { useNotificationContext } from "../../providers/NotificationProvider";
import type { ElectronClassRow } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

/**
 * The two codes that sign people in to a class.
 *
 * Student code: read out or write on the board. Works only on a PC in this class's lab, while the class
 * is in session. Faculty code: for the professor only; do not show it to the class.
 */
export function ClassCodes({
  cls,
  big = false,
  onChanged,
}: {
  cls: ElectronClassRow;
  /** Show the student code large, for the room. */
  big?: boolean;
  onChanged?: (which: "join" | "faculty", code: string) => void;
}) {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [join, setJoin] = useState(cls.joinCode);
  const [faculty, setFaculty] = useState(cls.facultyCode);
  const [showFaculty, setShowFaculty] = useState(false);
  const [busy, setBusy] = useState(false);

  // A different class (or a refreshed list) brings its own codes.
  const [lastId, setLastId] = useState(cls.id);
  if (cls.id !== lastId) {
    setLastId(cls.id);
    setJoin(cls.joinCode);
    setFaculty(cls.facultyCode);
    setShowFaculty(false);
  }

  const rotate = async (which: "join" | "faculty") => {
    const label = which === "join" ? "student code" : "faculty code";
    if (!window.confirm(`Replace the ${label} for ${cls.courseCode} ${cls.section}? The old code stops working immediately.`)) return;
    setBusy(true);
    try {
      const code = await api.classes.rotateCode({ classId: cls.id, which });
      if (which === "join") setJoin(code);
      else setFaculty(code);
      onChanged?.(which, code);
      pushToast(`New ${label}: ${code}`, "info");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not replace the code.", "error");
    } finally {
      setBusy(false);
    }
  };

  const copy = (code: string) => {
    void navigator.clipboard?.writeText(code).then(
      () => pushToast("Copied.", "info"),
      () => undefined,
    );
  };

  const btn = "rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-40";
  const btnStyle = { borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" } as const;

  if (!join && !faculty) {
    return (
      <div className={`${ADMIN_PANEL_CLASS} p-4`} style={ADMIN_PANEL_STYLE}>
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>
          No sign-in codes yet. If the database was set up before codes existed, apply migration 011 (see the SETUP tab).
        </p>
      </div>
    );
  }

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[#4a6fa5] uppercase tracking-widest" style={{ fontFamily: MONO, fontSize: "9px" }}>
            Student code — {cls.courseCode} {cls.section}
          </p>
          <p
            className="text-[#c5d5ea] tracking-[0.35em]"
            style={{ fontFamily: MONO, fontSize: big ? "44px" : "22px", lineHeight: 1.15 }}
            aria-label="Student class code"
          >
            {join || "——————"}
          </p>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Works only in this class&apos;s lab while the class is in session.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={btn} style={btnStyle} onClick={() => copy(join)} disabled={!join}>Copy</button>
          <button type="button" className={btn} style={btnStyle} onClick={() => void rotate("join")} disabled={busy}>New code</button>
        </div>
      </div>

      <div className="border-t pt-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "#1a2640" }}>
        <div>
          <p className="text-[#4a6fa5] uppercase tracking-widest" style={{ fontFamily: MONO, fontSize: "9px" }}>
            Faculty code (professor only — do not share with the class)
          </p>
          <p className="text-[#c5d5ea] tracking-[0.35em]" style={{ fontFamily: MONO, fontSize: "16px" }}>
            {showFaculty ? faculty || "——————" : "••••••"}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={btn} style={btnStyle} onClick={() => setShowFaculty((v) => !v)}>
            {showFaculty ? "Hide" : "Show"}
          </button>
          <button type="button" className={btn} style={btnStyle} onClick={() => copy(faculty)} disabled={!faculty}>Copy</button>
          <button type="button" className={btn} style={btnStyle} onClick={() => void rotate("faculty")} disabled={busy}>New code</button>
        </div>
      </div>
    </div>
  );
}
